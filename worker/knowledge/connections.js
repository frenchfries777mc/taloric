// Taloric 「연결」 (/connections/*). Cloudflare, Supabase 같은 서비스에 사용자가 붙여넣은 토큰을 암호문으로 두고, 확인 카드의 계획과 한 일 기록의 바탕을 준다.
// 설계: /taloric-connectors/design.md (0.1 연결 화면, 0.2 저장, 0.3 확인 카드). GitHub(github.js)와 같은 틀이다.
// 원칙: ① 토큰은 이 파일 안에서만 쓰고(AES-GCM 암호문으로 DB 에 저장) 브라우저·로그·AI 에 보내지 않는다. 연결 목록에는 이름과 시각뿐이다.
//       ② 어떤 서비스를 연결할 수 있는지는 PROVIDERS 에 등록된 것뿐이다(서비스마다 토큰을 확인하는 함수 check 가 있다). 등록은 각 서비스 파일이 한다.
//       ③ 쓰는 일은 계획(taloric_plans)을 먼저 만들고 사용자가 확인 카드를 누르면 그 계획 그대로만 실행한다(createPlan, takePlan). 계획은 30분 뒤 못 쓴다.
//       ④ Claude·GPT·Gemini 키는 브라우저에만 있다. 여기 /connections/delegate 는 GPT·Gemini 를 부르는 중계일 뿐이고 키를 저장하지도 기록하지도 않는다.
// 의존(worker.js 가 넘겨 준다): d = { rest, authUser, reply }
import { b64u, unb64u, sha256Hex } from './github.js';

const UUIDRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LIMITS = { token: 400, body: 80000, promptChars: 24000, maxTokens: 8000, delegateMin: 10, timeoutMs: 90000, plan: 30 * 60 * 1000 };
const te = new TextEncoder(), td = new TextDecoder();

// 서비스 등록 자리. 예: PROVIDERS.supabase = { name: 'Supabase', check: async (token, env) => ({ label: '내 프로젝트', meta: {} }), revoke: async (token, env) => {} }
// minLen(선택): 붙여넣는 글의 최소 길이(기본 16). 계정 이름처럼 짧은 값을 받는 서비스가 낮춘다.
// check 는 토큰이 맞는지 서비스에 물어보고 { label, meta } 를 돌려주거나 던진다(던진 글은 사용자에게 가지 않는다). meta 에는 비밀이 없어야 한다.
export const PROVIDERS = {};
export function registerProvider(service, def) {
  if (!/^[a-z][a-z0-9_]{1,19}$/.test(service) || !def || typeof def.check !== 'function') throw new Error('provider');
  PROVIDERS[service] = def;
}

// ---------------- 암호 ----------------
async function keyBytes(env, label) { return new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode('taloric-conn-v1|' + label + '|' + String(env.SUPABASE_SERVICE_KEY || '')))); }
export async function encrypt(env, plain) {
  const key = await crypto.subtle.importKey('raw', await keyBytes(env, 'aes'), 'AES-GCM', false, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(String(plain))));
  return 'v1.' + b64u(iv) + '.' + b64u(ct);
}
export async function decrypt(env, s) {
  const p = String(s).split('.');
  if (p.length !== 3 || p[0] !== 'v1') throw new Error('enc');
  const key = await crypto.subtle.importKey('raw', await keyBytes(env, 'aes'), 'AES-GCM', false, ['decrypt']);
  return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(p[1]) }, key, unb64u(p[2])));
}

// ---------------- 다른 서비스 파일이 쓰는 도우미 ----------------
// 연결된 토큰(풀어서). 연결이 없거나 못 풀면 null. 호출한 쪽은 이 값을 화면·로그·AI 에 절대 넘기지 않는다.
export async function loadToken(env, d, uid, service) {
  const rows = await d.rest(env, 'taloric_connections?select=tok_enc,label,meta,rev&user_id=eq.' + uid + '&service=eq.' + encodeURIComponent(service) + '&limit=1');
  const r = Array.isArray(rows) ? rows[0] : null;
  if (!r) return null;
  try { return { token: await decrypt(env, r.tok_enc), label: r.label || '', meta: r.meta || {}, rev: r.rev || 0 }; } catch (e) { return null; }
}
const canon = (v) => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v));
export const planHash = (payload) => sha256Hex(canon(payload));
// 확인 카드가 보여 줄 계획을 서버가 들고 있는다. 돌려주는 값: { id, hash }
export async function createPlan(env, d, uid, spec) {
  const hash = await planHash(spec.payload);
  const rows = await d.rest(env, 'taloric_plans', { method: 'POST', headers: { prefer: 'return=representation' }, body: { user_id: uid, service: spec.service, kind: spec.kind, hash, payload: spec.payload } });
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || !UUIDRE.test(String(row.id))) throw new Error('plan');
  return { id: row.id, hash };
}
// 사용자가 카드를 눌렀을 때: 내 계획이고, 아직 안 썼고, 30분 안이고, 내용이 카드가 만들어질 때와 같을 때만 { payload } 를 주고 '실행 중'으로 바꾼다(두 번 눌러도 한 번만). 아니면 { error }.
export async function takePlan(env, d, uid, id, expect) {
  if (!UUIDRE.test(String(id || ''))) return { error: 'bad' };
  const rows = await d.rest(env, 'taloric_plans?select=*&id=eq.' + id + '&user_id=eq.' + uid + '&limit=1');
  const p = Array.isArray(rows) ? rows[0] : null;
  if (!p || p.service !== expect.service || p.kind !== expect.kind) return { error: 'gone' };
  if (p.status !== 'new') return { error: 'used' };
  if (Date.parse(p.expires_at) < Date.now()) return { error: 'expired' };
  if ((await planHash(p.payload)) !== p.hash) return { error: 'changed' };
  if (expect.hash && expect.hash !== p.hash) return { error: 'changed' };   // 카드가 보여 준 지문과 서버가 들고 있는 계획이 같아야 한다
  if (typeof expect.verify === 'function') { const why = expect.verify(p.payload); if (why) return { error: why }; }   // 서비스별 확인(예: 빨강 카드의 이름 입력). 실행 중으로 바꾸기 전에 본다
  const got = await d.rest(env, 'taloric_plans?id=eq.' + id + '&status=eq.new', { method: 'PATCH', headers: { prefer: 'return=representation' }, body: { status: 'running' } });
  if (!Array.isArray(got) || !got.length) return { error: 'used' };
  return { payload: p.payload, hash: p.hash, id: p.id };
}
// 끝난 내 계획 하나(되돌리기가 이전 코드를 꺼낼 때)
export async function loadPlan(env, d, uid, id, expect) {
  if (!UUIDRE.test(String(id || ''))) return null;
  const rows = await d.rest(env, 'taloric_plans?select=*&id=eq.' + id + '&user_id=eq.' + uid + '&limit=1');
  const p = Array.isArray(rows) ? rows[0] : null;
  return p && p.service === expect.service && p.kind === expect.kind ? p : null;
}
export const finishPlan = (env, d, id, ok, result) => d.rest(env, 'taloric_plans?id=eq.' + id, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: { status: ok ? 'done' : 'failed', result: result || null } });
// 한 일 기록과 오늘 한 횟수(하루 한도 세기). 대상 이름만 남기고 내용은 남기지 않는다.
export const logAct = (env, d, uid, service, kind, ref) => d.rest(env, 'taloric_conn_log', { method: 'POST', headers: { prefer: 'return=minimal' }, body: { user_id: uid, service, kind, ref: String(ref || '').slice(0, 120) } });
export async function countToday(env, d, uid, service, kind) {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const rows = await d.rest(env, 'taloric_conn_log?select=id&user_id=eq.' + uid + '&service=eq.' + encodeURIComponent(service) + (kind ? '&kind=eq.' + encodeURIComponent(kind) : '') + '&created_at=gte.' + encodeURIComponent(since) + '&limit=200');
  return Array.isArray(rows) ? rows.length : 0;
}

// ---------------- /connections/* ----------------
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
async function readJsonBody(req) {
  if (parseInt(req.headers.get('content-length') || '0', 10) > LIMITS.body) return { err: 413 };
  try { const b = await req.json(); return b && typeof b === 'object' ? { b } : { err: 400 }; } catch (e) { return { err: 400 }; }
}
const publicRow = (r) => ({ service: r.service, label: r.label || '', linked_at: r.linked_at, meta: r.meta || {} });

// 로그인+허용(OAuth)으로 연결하는 서비스는 oauthconn.js 가 이 자리에 상태를 알려 준다: oauthState(env, d) → { 서비스: 'ready'(바로 연결) | 'setup'(Taloric 앱 정보를 관리자가 한 번 넣어야 함) }
let oauthState = null;
export function setOAuthState(fn) { oauthState = fn; }
async function list(env, d, uid) {
  const rows = await d.rest(env, 'taloric_connections?select=service,label,meta,linked_at&user_id=eq.' + uid + '&order=linked_at.asc&limit=20');
  let oa = {}, admin = false;
  if (oauthState) { try { oa = await oauthState(env, d); } catch (e) { oa = {}; } try { admin = !!(await d.isAdmin(env, uid)); } catch (e) { admin = false; } }
  return { body: { items: (Array.isArray(rows) ? rows : []).map(publicRow), admin, available: Object.keys(PROVIDERS).map((s) => (oa[s] ? { service: s, name: PROVIDERS[s].name || s, oauth: oa[s] } : { service: s, name: PROVIDERS[s].name || s })) } };
}
// 토큰을 암호문으로 저장한다(붙여넣기와 로그인+허용이 같이 쓴다). 돌려주는 값: 새 rev
export async function saveConnection(env, d, uid, service, token, label, meta) {
  const prev = await loadToken(env, d, uid, service);
  await d.rest(env, 'taloric_connections?on_conflict=user_id,service', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: { user_id: uid, service, tok_enc: await encrypt(env, token), label, meta, rev: (prev ? prev.rev : 0) + 1, linked_at: new Date().toISOString() } });
}
// kaggle.json 내용을 그대로 붙여넣어도 「사용자이름:키」 한 줄로 바꾼다.
export function normalizeToken(service, raw) {
  const t = String(raw || '').trim();
  if (service !== 'kaggle' || t[0] !== '{') return t;
  try { const j = JSON.parse(t); return j && typeof j.username === 'string' && typeof j.key === 'string' ? j.username.trim() + ':' + j.key.trim() : t; } catch (e) { return t; }
}
async function put(env, d, uid, b) {
  const service = str(b.service, 20), token = normalizeToken(service, str(b.token, LIMITS.token + 1));
  if (!Object.prototype.hasOwnProperty.call(PROVIDERS, service)) return { s: 400, body: { error: 'service' } };
  if (token.length < (PROVIDERS[service].minLen || 16) || token.length > LIMITS.token || !/^[\w.\-=:+/@]+$/.test(token)) return { s: 400, body: { error: 'token' } };
  let info;
  try { info = await PROVIDERS[service].check(token, env); } catch (e) { return { s: 400, body: { error: 'rejected' } }; }
  if (!info || typeof info !== 'object') return { s: 400, body: { error: 'rejected' } };
  if (info.tooWide && b.force !== true) return { s: 200, body: { ok: false, error: 'wide', label: str(info.label, 80), meta: info.meta || {} } };   // 권한이 너무 넓다: 저장하지 않고 알려 준다(사용자가 「그래도 연결」을 누르면 force)
  const label = str(info.label, 80), meta = info.meta && typeof info.meta === 'object' ? info.meta : {};
  await saveConnection(env, d, uid, service, token, label, meta);
  return { body: { ok: true, service, label, meta } };
}
async function remove(env, d, uid, b) {
  const service = str(b.service, 20);
  if (!/^[a-z][a-z0-9_]{1,19}$/.test(service)) return { s: 400, body: { error: 'service' } };
  const cur = await loadToken(env, d, uid, service);
  await d.rest(env, 'taloric_connections?user_id=eq.' + uid + '&service=eq.' + encodeURIComponent(service), { method: 'DELETE' });
  if (cur && PROVIDERS[service] && typeof PROVIDERS[service].revoke === 'function') { try { await PROVIDERS[service].revoke(cur.token, env); } catch (e) { /* 서비스가 취소를 못 받아도 우리 쪽 연결은 지웠다 */ } }
  return { body: { ok: true } };
}

// ---------------- 프롬프트 대행 중계 (GPT, Gemini) ----------------
// 브라우저가 직접 부를 수 없는 AI 용 중계. 키는 요청에만 실려 오고 저장도 기록도 하지 않는다. 부를 곳은 아래 두 주소로 고정이다.
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$/, KEY_RE = /^[\w.\-]{16,300}$/;
const recent = new Map();   // 사용자 → 최근 호출 시각(분당 한도)
export function buildDelegate(provider, key, model, prompt, maxTokens) {
  if (provider === 'openai') return { url: 'https://api.openai.com/v1/chat/completions', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: { model, messages: [{ role: 'user', content: prompt }], max_completion_tokens: maxTokens } };
  if (provider === 'gemini') return { url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: { contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens } } };
  return null;
}
export function readDelegate(provider, j) {
  try {
    if (provider === 'openai') { const m = j.choices && j.choices[0] && j.choices[0].message; return { text: typeof (m && m.content) === 'string' ? m.content : '', usage: { in: Number(j.usage && j.usage.prompt_tokens) || 0, out: Number(j.usage && j.usage.completion_tokens) || 0 }, cut: !!(j.choices && j.choices[0] && j.choices[0].finish_reason === 'length') }; }
    const c = j.candidates && j.candidates[0], parts = c && c.content && c.content.parts;
    return { text: Array.isArray(parts) ? parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('') : '', usage: { in: Number(j.usageMetadata && j.usageMetadata.promptTokenCount) || 0, out: Number(j.usageMetadata && j.usageMetadata.candidatesTokenCount) || 0 }, cut: !!(c && c.finishReason === 'MAX_TOKENS') };
  } catch (e) { return { text: '', usage: { in: 0, out: 0 }, cut: false }; }
}
async function delegate(env, d, uid, b) {
  const provider = str(b.provider, 10), key = str(b.key, 301), model = str(b.model, 81), prompt = str(b.prompt, LIMITS.promptChars + 1);
  const maxTokens = Math.min(Math.max(parseInt(b.max_tokens, 10) || 1024, 16), LIMITS.maxTokens);
  if (provider !== 'openai' && provider !== 'gemini') return { s: 400, body: { error: 'provider' } };
  if (!KEY_RE.test(key) || !MODEL_RE.test(model) || !prompt.trim() || prompt.length > LIMITS.promptChars) return { s: 400, body: { error: 'bad' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= LIMITS.delegateMin) return { s: 429, body: { error: 'rate' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const spec = buildDelegate(provider, key, model, prompt, maxTokens);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), LIMITS.timeoutMs);
  let r;
  try { r = await fetch(spec.url, { method: 'POST', headers: spec.headers, body: JSON.stringify(spec.body), signal: ctl.signal, redirect: 'manual' }); }
  catch (e) { return { s: 502, body: { error: 'upstream' } }; } finally { clearTimeout(timer); }
  if (r.status === 401 || r.status === 403) return { s: 200, body: { ok: false, error: 'key' } };
  if (r.status === 404 || r.status === 400) return { s: 200, body: { ok: false, error: 'model' } };
  if (r.status === 429) return { s: 200, body: { ok: false, error: 'limit' } };
  if (!r.ok) return { s: 200, body: { ok: false, error: 'upstream' } };
  const j = await r.json().catch(() => null);
  const out = j ? readDelegate(provider, j) : null;
  if (!out || !out.text) return { s: 200, body: { ok: false, error: 'empty' } };
  return { body: { ok: true, text: out.text.slice(0, 60000), usage: out.usage, cut: out.cut } };
}

const ROUTES = { list, put, remove, delegate };
// 서비스 파일이 자기 길을 더한다: registerRoute('sqlplan', async (env, d, uid, body) => ({ body, s? })). 이름은 영문 소문자만.
export function registerRoute(name, fn) {
  if (!/^[a-z]{3,20}$/.test(name) || typeof fn !== 'function' || Object.prototype.hasOwnProperty.call(ROUTES, name)) throw new Error('route');
  ROUTES[name] = fn;
}
export async function connectionsApi(req, env, parts, d) {
  if (parts.length !== 2 || req.method !== 'POST' || !Object.prototype.hasOwnProperty.call(ROUTES, parts[1])) return d.reply(req, { error: 'method' }, 405);
  const uid = await d.authUser(req, env);
  if (!uid) return d.reply(req, { error: 'auth' }, 401);
  const rb = parts[1] === 'list' ? { b: {} } : await readJsonBody(req);
  if (rb.err) return d.reply(req, { error: 'bad' }, rb.err);
  const out = await ROUTES[parts[1]](env, d, uid, rb.b, req);
  return d.reply(req, out.body, out.s || 200);
}
