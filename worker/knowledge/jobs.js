// 작업 진행기(백그라운드 작업): 탭을 닫아도 서버에서 이어서 만들고 돌려 보고 고쳐서 파일로 남긴다.
// 손은 Oracle 의 job 도구(oracle/tools/tools/job.js: 작업 폴더·샌드박스 실행), 두뇌는 여기(/jobs/think: 모델 호출·한도). 쓰는 모델은 Metis 나 Fledge(Granite) 뿐이다.
//  - 사람 → Worker(로그인): POST /connections/jobstart · joblist · jobget · jobfiles · jobstop · joback
//  - Oracle → Worker(Bearer 열쇠 + 작업표): POST /jobs/think(모델 한 번 부르기), POST /jobs/done(끝났다고 알림함에 한 줄)
// 작업표(ticket)는 시작할 때 Worker 가 서명해 Oracle 에 맡기고, Oracle 이 되돌려 줄 때 서명과 유효기간을 다시 본다(누구 몫인지 Oracle 말을 믿지 않는다).
// JOBS=off 로 끈다. 알림은 taloric_notifications(kind 'follow', 제목이 「작업 …」)으로 남아 웹 푸시가 그대로 보낸다.
import { registerRoute } from './connections.js';
import { toolFetch, toolsOn } from './oracletool.js';

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const JOB_LIMITS = { goalMin: 4, goalMax: 600, ticketMs: 3 * 3600 * 1000, promptMax: 36000, maxTokens: 1800, thinkPerDay: 400, ms: 50000 };
const off = (env) => String((env && env.JOBS) || '').toLowerCase() === 'off';

async function hmac(env, label, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(String(env.ORACLE_TOKEN || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(label + '|' + text)));
}
function same(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
// Oracle 이 보내는 Bearer 값: oracle/tools/tools/job.js 의 workerToken 과 같은 HMAC(ORACLE_TOKEN, 'taloric-jobs-v1')
async function bearer(env) {
  const k = await crypto.subtle.importKey('raw', enc.encode(String(env.ORACLE_TOKEN || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode('taloric-jobs-v1')));
}
const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => decodeURIComponent(escape(atob(String(s).replace(/-/g, '+').replace(/_/g, '/'))));
export async function makeTicket(env, uid, now) {
  const p = b64u(JSON.stringify({ u: uid, e: (now || Date.now()) + JOB_LIMITS.ticketMs }));
  return p + '.' + await hmac(env, 'taloric-jobs-ticket-v1', p);
}
export async function readTicket(env, ticket, now) {
  const [p, sig] = String(ticket || '').split('.');
  if (!p || !sig || !same(sig, await hmac(env, 'taloric-jobs-ticket-v1', p))) return null;
  let o; try { o = JSON.parse(unb64u(p)); } catch (e) { return null; }
  if (!o || !UUID.test(String(o.u)) || !(o.e > (now || Date.now()))) return null;
  return o.u;
}

const day = new Map();   // uid → { d, n }: 이 Worker 가 사람마다 하루 모델 호출을 센다(Oracle 쪽 단계 한도와 별개의 안전망)
function spend(uid, now) {
  const d = new Date(now).toISOString().slice(0, 10), x = day.get(uid);
  if (!x || x.d !== d) { day.set(uid, { d, n: 1 }); if (day.size > 3000) day.clear(); return true; }
  if (x.n >= JOB_LIMITS.thinkPerDay) return false;
  x.n++; return true;
}
export function cleanMessages(m) {
  if (!Array.isArray(m) || m.length < 1 || m.length > 60) return null;
  let total = 0; const out = [];
  for (const x of m) {
    if (!x || (x.role !== 'system' && x.role !== 'user' && x.role !== 'assistant') || typeof x.content !== 'string') return null;
    total += x.content.length; if (total > JOB_LIMITS.promptMax) return null;
    out.push({ role: x.role, content: x.content });
  }
  return out;
}

// Oracle → Worker. deps: { reply, rest, aiText, runLlama, CHAT_BASE, fledgeModel, withTimeout }
export async function jobsApi(req, env, parts, d) {
  const { reply } = d;
  if (off(env) || !env.ORACLE_TOKEN) return reply(req, { error: 'off' }, 503);
  if (req.method !== 'POST' || parts.length !== 2) return reply(req, { error: 'method' }, 405);
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!same(got, await bearer(env))) return reply(req, { error: 'auth' }, 401);
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  const uid = await readTicket(env, b && b.ticket);
  if (!uid) return reply(req, { error: 'ticket' }, 403);
  const now = Date.now();
  if (parts[1] === 'think') {
    const messages = cleanMessages(b.messages);
    if (!messages) return reply(req, { error: 'bad' }, 400);
    if (!env.AI) return reply(req, { error: 'off' }, 503);
    if (!spend(uid, now)) return reply(req, { error: 'limit' }, 429);
    const input = { messages, max_tokens: JOB_LIMITS.maxTokens, temperature: 0.2 };
    try {
      const out = b.model === 'fledge' ? await d.withTimeout(Promise.resolve(env.AI.run(d.fledgeModel(env), input)), JOB_LIMITS.ms) : await d.runLlama(env, d.CHAT_BASE, input, JOB_LIMITS.ms);
      return reply(req, { text: String(d.aiText(out) || '').slice(0, 12000) });
    } catch (e) { return reply(req, { error: 'fail' }, 502); }
  }
  if (parts[1] === 'done') {
    const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, n);
    const ok = b.status === 'done', fail = b.status === 'fail';
    if (!ok && !fail) return reply(req, { ok: true });   // 사람이 멈춘 작업은 알림을 만들지 않는다
    const files = Array.isArray(b.files) ? b.files.slice(0, 6).map((f) => s(f, 60)).filter(Boolean) : [];
    const body = s(b.summary, 200) + (files.length ? ' (' + files.join(', ') + ')' : '');
    try {
      await d.rest(env, 'taloric_notifications', { method: 'POST', headers: { prefer: 'return=minimal' }, body: { user_id: uid, follow_id: null, kind: 'follow', title: (ok ? '작업 끝: ' : '작업 못 끝냄: ') + s(b.goal, 60), body: body.slice(0, 300) } });
    } catch (e) { return reply(req, { error: 'fail' }, 502); }
    return reply(req, { ok: true });
  }
  return reply(req, { error: 'none' }, 404);
}

// 사람 → Worker → Oracle
async function ask(env, uid, path, init) {
  if (off(env) || !toolsOn(env)) return { body: { error: 'off' }, s: 503 };
  const x = await toolFetch(env, 'job', path, init, uid);
  if (!x.ok) return { body: { error: x.err === 'off' ? 'off' : 'net' }, s: 503 };
  let j = null; try { j = await x.r.json(); } catch (e) { /* 본문 없음 */ }
  if (x.r.status === 200 && j) return { body: j };
  const e = j && j.error ? String(j.error).slice(0, 20) : 'fail';
  return { body: { error: e }, s: x.r.status === 429 || x.r.status === 404 || x.r.status === 400 ? x.r.status : 502 };
}
const jsonInit = (o) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
const idOf = (b) => (b && /^[0-9a-f]{12,40}$/.test(String(b.id || '')) ? String(b.id) : '');

registerRoute('jobstart', async (env, d, uid, b) => {
  const goal = String((b && b.goal) || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim();
  if (goal.length < JOB_LIMITS.goalMin || goal.length > JOB_LIMITS.goalMax) return { body: { error: 'bad' }, s: 400 };
  if (off(env) || !toolsOn(env)) return { body: { error: 'off' }, s: 503 };
  const ticket = await makeTicket(env, uid);
  const proj = b.project && UUID.test(String(b.project)) ? String(b.project) : '';
  return ask(env, uid, '/start', jsonInit({ goal, model: b.model === 'fledge' ? 'fledge' : 'metis', conv: String(b.conv || '').slice(0, 64).replace(/[^\w-]/g, ''), project: proj, ticket }));
});
registerRoute('joblist', async (env, d, uid) => ask(env, uid, '/list', { method: 'GET' }));
registerRoute('jobget', async (env, d, uid, b) => { const id = idOf(b); return id ? ask(env, uid, '/get?id=' + id, { method: 'GET' }) : { body: { error: 'bad' }, s: 400 }; });
registerRoute('jobfiles', async (env, d, uid, b) => { const id = idOf(b); return id ? ask(env, uid, '/files?id=' + id, { method: 'GET', timeoutMs: 15000 }) : { body: { error: 'bad' }, s: 400 }; });
registerRoute('jobstop', async (env, d, uid, b) => { const id = idOf(b); return id ? ask(env, uid, '/stop', jsonInit({ id })) : { body: { error: 'bad' }, s: 400 }; });
registerRoute('joback', async (env, d, uid, b) => { const id = idOf(b); return id ? ask(env, uid, '/ack', jsonInit({ id })) : { body: { error: 'bad' }, s: 400 }; });
