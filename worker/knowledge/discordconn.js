// Discord 연결 (/connections/discordplan, discordrun). 사용자가 붙여넣은 웹훅 주소(채널 하나)로 글 한 개를 보낸다. 보내기는 확인 카드를 눌러야만 한다.
// 웹훅 주소는 비밀번호나 같다: 암호문으로만 두고 화면·AI·기록에 내보내지 않는다. 카드에는 채널 이름 같은 표시 이름만 보인다.
// 할 수 있는 일: 글 보내기(2000자까지). 멘션(@everyone, @사람)은 알림이 가지 않게 막는다(allowed_mentions). 읽기·지우기·고치기는 없다. 하루 20번까지.
// 확인 못 한 것: 실제 웹훅 시험(경로는 공식 문서의 Execute Webhook, Get Webhook 을 따랐다), 디스코드 쪽 요청 한도.
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';

export const DC_LIMITS = { textMax: 2000, writeDay: 20, timeoutMs: 15000 };
const HOOK_RE = /^https:\/\/(?:discord|discordapp)\.com\/api\/(?:v\d+\/)?webhooks\/(\d{15,22})\/([A-Za-z0-9_-]{30,120})$/;
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

async function call(url, init) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), DC_LIMITS.timeoutMs);
  try { const r = await fetch(url, { ...init, signal: ctl.signal, redirect: 'manual' }); const j = await r.json().catch(() => null); return { s: r.status, j }; }
  catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
const failOf = (r) => (r.s === 401 || r.s === 403 || r.s === 404 ? 'denied' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');

registerProvider('discord', {
  name: 'Discord',
  async check(token) {
    if (!HOOK_RE.test(token)) throw new Error('shape');
    const r = await call(token, { method: 'GET' });
    if (r.s !== 200 || !r.j || !r.j.id) throw new Error('rejected');
    const name = str(r.j.name, 80) || '웹훅';   // 웹훅 이름. 주소의 비밀 부분(token)은 응답에 있어도 저장하지 않는다
    return { label: name, meta: { name } };
  }
});

async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'discord');
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'discord', 'write')) >= DC_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const text = str(b.text, DC_LIMITS.textMax + 1).replace(/\r\n/g, '\n').trim();
  if (!text) return { body: { status: 'blocked', why: '보낼 글이 비어 있어요.' } };
  if (text.length > DC_LIMITS.textMax) return { body: { status: 'blocked', why: 'Discord 는 한 번에 2000자까지만 보낼 수 있어요.' } };
  const payload = { text, rev: c.rev };
  const pl = await createPlan(env, d, uid, { service: 'discord', kind: 'send', payload });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, to: c.label || '웹훅', text } };
}
async function run(env, d, uid, b) {
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'discord', kind: 'send', hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'discord');
  if (!c || c.rev !== p.rev || !HOOK_RE.test(c.token)) return fail('changed');
  const r = await call(c.token + '?wait=true', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: p.text, allowed_mentions: { parse: [] } }) });
  if (r.s < 200 || r.s >= 300) return fail(failOf(r));
  await logAct(env, d, uid, 'discord', 'write', 'send ' + (c.label || '').slice(0, 60)).catch(() => null);
  await finishPlan(env, d, t.id, true, { to: c.label || '' }).catch(() => null);
  return { body: { ok: true, to: c.label || '웹훅' } };
}
registerRoute('discordplan', plan);
registerRoute('discordrun', run);
