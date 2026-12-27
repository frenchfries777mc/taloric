// Notepia 메모 고치기·휴지통 (/connections/notepiaplan, notepiarun). 메모 읽기는 notepiaconn.js, 이 파일은 쓰는 일만 한다.
// 할 수 있는 일: 메모 끝에 덧붙이기(append), 글 한 곳 바꾸기(edit: 「이 글」을 「저 글」로), 제목 바꾸기(rename), 휴지통에 넣기(trash).
// 완전히 지우는 길은 없다: 휴지통에 넣은 메모는 Notepia 의 휴지통에서 되살릴 수 있다. 주인만 휴지통에 넣을 수 있고, 읽기만 되는 메모·잠긴 메모는 DB 가 막는다.
// 모든 쓰기는 확인 카드(계획 + 지문)를 눌러야 하고, 카드가 만들어질 때와 달라진 메모(그 사이에 누가 고침)는 건드리지 않는다.
// 메모(Yjs)와 마크다운을 바꾸는 일은 Notepia 의 커넥터 API(notepia.js, notepia 저장소의 server/)를 이 Worker 안에서 그대로 불러 쓴다: 사진·파일·표 너비·같이 쓰는 사람의 자리가 그대로 남는다.
// 그 API 가 요구하는 토큰은 SQL notepia_taloric_token 이 이 사람 몫으로 10분짜리를 만들어 준다(앱 「taloric」). SQL: supabase/migrations/20261228000000_notepia_taloric.sql
// 확인 못 한 것: 실제 Notepia 메모로 시험(가짜 DB 응답으로만 시험했다).
import { registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';
import { limiter } from './oaref.js';

export const NOTEPIA_WRITE = { day: 30, text: 6000, title: 200, edit: 4000, planMin: 20 };
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = limiter(NOTEPIA_WRITE.planMin);
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

// 메모 API 를 이 Worker 안에서 부른다(바깥 주소로 나가지 않는다). 돌려주는 값: { s, j }
async function api(env, token, method, id, body) {
  const { notepiaApi } = await import('./notepia.js');
  const req = new Request('https://taloric.internal/notepia/notes/' + id, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const r = await notepiaApi(req, env, ['notepia', 'notes', id]);
  let j = null; try { j = await r.json(); } catch (e) { j = null; }
  return { s: r.status, j };
}
const failOf = (r) => (r.s === 404 ? 'nofound' : r.s === 403 ? 'readonly' : r.s === 409 ? 'changed' : r.s === 413 ? 'big' : r.s === 429 ? 'limit' : r.s === 400 ? 'bad' : 'upstream');
async function mint(env, d, uid) {
  try { const t = await d.rest(env, 'rpc/notepia_taloric_token', { method: 'POST', body: { p_user: uid } }); return typeof t === 'string' && /^nta_[0-9a-f]{64}$/.test(t) ? t : ''; } catch (e) { return ''; }
}
// 내가 주인인 메모와 내가 볼 수 있는 메모에서 제목으로 하나 고른다(잠긴 메모는 빼고). 번호를 줬으면 번호로
async function findNote(env, d, uid, b) {
  const own = await d.rest(env, 'notepia_notes?select=id,title,owner_id&owner_id=eq.' + uid + '&trashed_at=is.null&order=updated_at.desc&limit=100');
  const mem = await d.rest(env, 'notepia_members?select=note_id&user_id=eq.' + uid + '&limit=50');
  const shared = (await Promise.all((Array.isArray(mem) ? mem : []).filter((m) => ID_RE.test(String(m.note_id))).map(async (m) => { const r = await d.rest(env, 'notepia_notes?select=id,title,owner_id&id=eq.' + m.note_id + '&trashed_at=is.null&limit=1'); return Array.isArray(r) ? r[0] : null; }))).filter(Boolean);
  const all = [...(Array.isArray(own) ? own : []), ...shared];
  if (ID_RE.test(String(b.id))) return all.find((n) => n.id === b.id) || null;
  const w = norm(b.note); if (!w) return null;
  const hits = all.filter((n) => norm(n.title) === w); if (hits.length === 1) return hits[0];
  const part = all.filter((n) => norm(n.title).includes(w)); return part.length === 1 ? part[0] : hits[0] || part[0] || null;
}
const count = (s, sub) => (sub ? s.split(sub).length - 1 : 0);

async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'notepia');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  if ((await countToday(env, d, uid, 'notepia', 'write')) >= NOTEPIA_WRITE.day) return { s: 429, body: { error: 'limit' } };
  const kind = str(b.kind, 10);
  if (!['append', 'edit', 'rename', 'trash'].includes(kind)) return { s: 400, body: { error: 'kind' } };
  let n; try { n = await findNote(env, d, uid, b); } catch (e) { return { body: { error: 'upstream' } }; }
  if (!n) return { body: { status: 'nofound', q: str(b.note, 100) } };
  const title = str(n.title, 200).trim() || '(제목 없음)';
  const payload = { kind, id: n.id, title, rev: c.rev };
  if (kind === 'trash') {
    if (n.owner_id !== uid) return { body: { status: 'blocked', why: '내가 만든 메모만 휴지통에 넣을 수 있어요. 공유받은 메모는 Notepia 에서 나가기를 눌러 주세요.' } };
  } else if (kind === 'rename') {
    const t = str(b.newTitle, NOTEPIA_WRITE.title).replace(/\s+/g, ' ').trim();
    if (!t) return { body: { status: 'blocked', why: '새 제목을 「」 안에 적어 주세요.' } };
    payload.newTitle = t;
  } else if (kind === 'append') {
    const t = str(b.text, NOTEPIA_WRITE.text).trim();
    if (!t) return { body: { status: 'blocked', why: '덧붙일 내용을 「」 안에 적어 주세요.' } };
    payload.text = t;
  }
  let before = '', after = '';
  if (kind !== 'trash') {
    const tok = await mint(env, d, uid); if (!tok) return { body: { error: 'upstream' } };
    const r = await api(env, tok, 'GET', n.id);
    if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
    if (!r.j.can_edit) return { body: { status: 'blocked', why: '읽기만 되는 메모라서 고칠 수 없어요.' } };
    payload.version = r.j.version;
    if (kind === 'edit') {
      const oldT = str(b.old, NOTEPIA_WRITE.edit), newT = str(b.new, NOTEPIA_WRITE.edit), md = String(r.j.markdown || '');
      if (!oldT.trim()) return { body: { status: 'blocked', why: '바꿀 글을 「」 안에 적어 주세요. (예: 「우유 2개」를 「우유 3개」로 고쳐 줘)' } };
      const k = count(md, oldT);
      if (k === 0) return { body: { status: 'blocked', why: '메모에서 「' + oldT.slice(0, 40) + '」 글을 찾지 못했어요.' } };
      if (k > 1) return { body: { status: 'blocked', why: '「' + oldT.slice(0, 40) + '」 글이 ' + k + '곳에 있어요. 앞뒤 글을 더 넣어서 한 곳만 가리켜 주세요.' } };
      payload.old = oldT; payload.new = newT; before = oldT; after = newT;
    }
  }
  const pl = await createPlan(env, d, uid, { service: 'notepia', kind, payload });
  return { body: { status: 'plan', kind, plan_id: pl.id, hash: pl.hash, note: title, newTitle: payload.newTitle || '', text: payload.text || '', before, after, red: kind === 'trash' } };
}

async function run(env, d, uid, b) {
  const kind = str(b.kind, 10);
  if (!['append', 'edit', 'rename', 'trash'].includes(kind)) return { s: 400, body: { error: 'kind' } };
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'notepia', kind, hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'notepia');
  if (!c || c.rev !== p.rev || !ID_RE.test(String(p.id))) return fail('changed');
  const tok = await mint(env, d, uid); if (!tok) return fail('upstream');
  let r;
  if (kind === 'trash') {
    try { const x = await fetch(String(env.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/rpc/notepia_api_trash', { method: 'POST', headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ p_token: tok, p_note: p.id }) });
      if (!x.ok) { const m = await x.text().catch(() => ''); return fail(/notepia_forbidden/.test(m) ? 'readonly' : /not_found|locked/.test(m) ? 'nofound' : 'upstream'); } } catch (e) { return fail('upstream'); }
  } else if (kind === 'rename') {
    r = await api(env, tok, 'PATCH', p.id, { title: p.newTitle }); if (r.s !== 200) return fail(failOf(r));
  } else if (kind === 'append') {
    r = await api(env, tok, 'PATCH', p.id, { append: p.text }); if (r.s !== 200) return fail(failOf(r));
  } else {
    const g = await api(env, tok, 'GET', p.id); if (g.s !== 200 || !g.j) return fail(failOf(g));
    const md = String(g.j.markdown || '');
    if (g.j.version !== p.version || count(md, p.old) !== 1) return fail('changed');   // 카드를 만든 뒤에 누가 고쳤다: 옛 글로 덮지 않는다
    const i = md.indexOf(p.old);
    r = await api(env, tok, 'PATCH', p.id, { version: g.j.version, markdown: md.slice(0, i) + p.new + md.slice(i + p.old.length) }); if (r.s !== 200) return fail(failOf(r));
  }
  await logAct(env, d, uid, 'notepia', 'write', kind + ' ' + p.title).catch(() => null);
  await finishPlan(env, d, t.id, true, { note: p.title }).catch(() => null);
  return { body: { ok: true, kind, note: p.title, newTitle: p.newTitle || '' } };
}
registerRoute('notepiaplan', plan);
registerRoute('notepiarun', run);
