// Todoist 연결 (/connections/todoistread, todoistplan, todoistrun). 할 일을 보고(읽기), 새 할 일을 넣는다(확인 카드의 「추가」를 눌러야만). 완료 처리·지우기·고치기는 없다.
// 로그인+허용(권한 data:read_write)으로 받은 토큰을 그대로 저장한다(만료 없음). API 는 https://api.todoist.com/api/v1.
// 읽기 필터는 Todoist 필터 문법(today, overdue, tomorrow, 7 days, p1 …)이고 영문·숫자·공백과 몇몇 기호만 받는다. 하루 쓰기 30번까지.
// 확인 못 한 것: 실제 계정 시험(경로는 공식 v1 문서의 /projects, /tasks, /tasks/filter 를 따랐다).
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';
import { http, failOf, str, limiter } from './oaref.js';

export const TD_LIMITS = { list: 30, contentMax: 300, writeDay: 30, readMin: 20 };
const API = 'https://api.todoist.com/api/v1';
const ok = limiter(TD_LIMITS.readMin);
const TOKEN_RE = /^[A-Za-z0-9_.-]{20,200}$/;
const get = (t, p) => http(API + p, { headers: { authorization: 'Bearer ' + t } });
const rowsOf = (j) => (Array.isArray(j) ? j : j && Array.isArray(j.results) ? j.results : null);

registerProvider('todoist', {
  name: 'Todoist',
  async check(token) {
    if (!TOKEN_RE.test(token)) throw new Error('shape');
    const r = await get(token, '/projects?limit=1'); if (r.s !== 200 || !rowsOf(r.j)) throw new Error('rejected');
    const u = await get(token, '/user');   // 이름은 읽히면 쓰고 안 읽혀도 연결은 된다
    return { label: u.s === 200 && u.j ? str(u.j.full_name, 80) || 'Todoist' : 'Todoist', meta: {} };
  }
});

const FILTER_RE = /^[A-Za-z0-9 |&!()@#:,./-]{1,100}$/;
async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'todoist');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const f = str(b.filter, 100).trim() || 'today | overdue';
  if (!FILTER_RE.test(f)) return { s: 400, body: { error: 'bad' } };
  const [t, p] = await Promise.all([get(c.token, '/tasks/filter?query=' + encodeURIComponent(f) + '&limit=' + TD_LIMITS.list), get(c.token, '/projects?limit=100')]);
  const rows = t.s === 200 ? rowsOf(t.j) : null;
  if (!rows) return { body: { error: failOf(t) } };
  const names = {}; (p.s === 200 && rowsOf(p.j) || []).forEach((x) => { if (x && x.id) names[x.id] = str(x.name, 60); });
  return { body: { filter: f, items: rows.slice(0, TD_LIMITS.list).map((x) => ({ content: str(x.content, 300), due: str(x.due && (x.due.string || x.due.date), 40), priority: [4, 3, 2, 1].includes(x.priority) ? 5 - x.priority : 4, project: names[x.project_id] || '' })).filter((x) => x.content) } };
}
// 새 할 일: 내용, 기한(Todoist 가 읽는 말: "내일 오후 3시", "tomorrow 3pm"), 중요도(1 가장 높음 ~ 4)
async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'todoist');
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'todoist', 'write')) >= TD_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const content = str(b.content, TD_LIMITS.contentMax + 1).replace(/[\u0000-\u001f]/g, ' ').trim(), due = str(b.due, 60).replace(/[\u0000-\u001f]/g, ' ').trim(), pr = parseInt(b.priority, 10);
  if (!content) return { body: { status: 'blocked', why: '추가할 할 일 내용이 비어 있어요.' } };
  if (content.length > TD_LIMITS.contentMax) return { body: { status: 'blocked', why: '할 일은 300자까지만 넣어요.' } };
  const priority = pr >= 1 && pr <= 4 ? pr : 4;
  const pl = await createPlan(env, d, uid, { service: 'todoist', kind: 'add', payload: { content, due, priority, rev: c.rev } });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, content, due, priority } };
}
async function run(env, d, uid, b) {
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'todoist', kind: 'add', hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'todoist');
  if (!c || c.rev !== p.rev) return fail('changed');
  const r = await http(API + '/tasks', { method: 'POST', headers: { authorization: 'Bearer ' + c.token, 'content-type': 'application/json' }, body: JSON.stringify({ content: p.content, priority: 5 - p.priority, ...(p.due ? { due_string: p.due } : {}) }) });
  if (r.s < 200 || r.s >= 300 || !r.j) return fail(failOf(r));
  await logAct(env, d, uid, 'todoist', 'write', 'add').catch(() => null);
  await finishPlan(env, d, t.id, true, { id: str(r.j.id, 40) }).catch(() => null);
  return { body: { ok: true, due: str(r.j.due && (r.j.due.string || r.j.due.date), 40) } };
}
registerRoute('todoistread', read);
registerRoute('todoistplan', plan);
registerRoute('todoistrun', run);
