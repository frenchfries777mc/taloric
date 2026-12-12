// Cloudflare 연결 (/connections/cfworkers, cfplan, cfrun). 사용자가 붙여넣은 API 토큰으로 Cloudflare API 를 부른다. OAuth 는 아직 없다(설계 §7).
// 토큰은 「계정ID:토큰」 모양으로도 받는다(Worker 하나로 좁힌 토큰은 계정 목록을 못 볼 수 있어서).
// 할 수 있는 일(지우기는 없다):
//  ① 이미 있는 Worker 의 코드 읽기 ② 이미 있는 Worker 에 새 코드 올리기(지금 올라간 코드와 줄 비교 카드 → 올리기, 올린 뒤 이전 코드 보관 → 되돌리기도 같은 카드) ③ 하위 도메인 DNS 레코드 만들기(A·AAAA·CNAME, 이미 있는 이름은 안 건드린다)
// 올릴 때 환경 변수·비밀값·연결(바인딩)은 keep_bindings 로 그대로 둔다. 올린 뒤 바인딩 이름이 줄었으면 알려 준다.
import { registerProvider, registerRoute, loadToken, loadPlan, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';
import { sha256Hex } from './github.js';

export const CF_LIMITS = { codeChars: 40000, bodyChars: 600000, diffLines: 80, ctx: 2, dpCells: 4000000, writeDay: 30, timeoutMs: 25000 };
const API = 'https://api.cloudflare.com/client/v4';
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/i, ACC_RE = /^[0-9a-f]{32}$/i;
const KEEP = ['plain_text', 'secret_text', 'json', 'kv_namespace', 'r2_bucket', 'd1', 'durable_object_namespace', 'service', 'queue', 'analytics_engine', 'ai', 'vectorize', 'hyperdrive', 'browser', 'assets', 'send_email', 'version_metadata', 'mtls_certificate', 'wasm_module', 'text_blob', 'data_blob', 'dispatch_namespace', 'secrets_store_secret', 'pipelines', 'images', 'workflow', 'ratelimit', 'inherit'];

export function parseCred(raw) {
  const s = String(raw || '').trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '');
  const m = /^([0-9a-f]{32}):([\w.\-=+/]{16,})$/i.exec(s);
  return m ? { account: m[1].toLowerCase(), token: m[2] } : { account: '', token: s };
}
async function cf(token, method, path, o) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), CF_LIMITS.timeoutMs);
  try {
    const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + token, ...(o && o.json ? { 'content-type': 'application/json' } : {}) }, body: o && o.json ? JSON.stringify(o.json) : o && o.form ? o.form : undefined, signal: ctl.signal, redirect: 'manual' });
    const t = (await r.text()).slice(0, CF_LIMITS.bodyChars * 2);
    let j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
    return { s: r.status, t, j, type: r.headers.get('content-type') || '' };
  } catch (e) { return { s: 0, t: '', j: null, type: '' }; } finally { clearTimeout(timer); }
}
const okJ = (r) => r.s >= 200 && r.s < 300 && r.j && r.j.success !== false;
const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const errMsg = (r) => { const e = r && r.j && Array.isArray(r.j.errors) && r.j.errors[0]; return e && typeof e.message === 'string' ? e.message.slice(0, 160) : ''; };

registerProvider('cloudflare', {
  name: 'Cloudflare',
  async check(raw) {
    const cr = parseCred(raw);
    const active = (v) => okJ(v) && v.j.result && v.j.result.status === 'active';
    let v = await cf(cr.token, 'GET', '/user/tokens/verify');
    if (!active(v) && cr.account) v = await cf(cr.token, 'GET', '/accounts/' + cr.account + '/tokens/verify');
    const a = await cf(cr.token, 'GET', '/accounts?per_page=5');
    const list = okJ(a) && Array.isArray(a.j.result) ? a.j.result.filter((x) => x && ACC_RE.test(String(x.id))) : [];
    // 계정 소유 토큰(cfat_…)은 /user/tokens/verify 가 늘 실패한다. 계정 ID 를 안 붙였으면 보이는 계정마다 계정 쪽 확인을 해 본다.
    if (!active(v) && !cr.account) for (const x of list) { v = await cf(cr.token, 'GET', '/accounts/' + x.id + '/tokens/verify'); if (active(v)) { cr.account = x.id.toLowerCase(); break; } }
    if (!active(v)) throw new Error('rejected');
    if (cr.account) { const hit = list.find((x) => x.id.toLowerCase() === cr.account); return { label: hit && hit.name ? String(hit.name).slice(0, 60) : 'Cloudflare 계정', meta: { account: cr.account } }; }
    if (!list.length) throw new Error('noaccount');
    return { label: list.length === 1 ? String(list[0].name || 'Cloudflare 계정').slice(0, 60) : '계정 ' + list.length + '개', tooWide: list.length > 1, meta: { account: list[0].id.toLowerCase() } };
  }
});

// ---------------- 코드 가져오기 ----------------
// multipart 응답을 나눈다(모듈 Worker 는 파일마다 한 조각). 돌려주는 값: [{ name, filename, type, body }]
export function parseMultipart(text, contentType) {
  const m = /boundary=("?)([^";]+)\1/i.exec(String(contentType || '')); if (!m) return [];
  const parts = String(text).split('--' + m[2]).slice(1), out = [];
  for (const p of parts) {
    if (/^--/.test(p)) break;
    const body = p.replace(/^\r?\n/, ''), i = body.search(/\r?\n\r?\n/); if (i < 0) continue;
    const head = body.slice(0, i), val = body.slice(i).replace(/^\r?\n\r?\n/, '').replace(/\r?\n$/, '');
    const cd = /content-disposition:[^\n]*/i.exec(head), ct = /content-type:\s*([^\r\n;]+)/i.exec(head);
    out.push({ name: (/name="([^"]*)"/i.exec(cd ? cd[0] : '') || [])[1] || '', filename: (/filename="([^"]*)"/i.exec(cd ? cd[0] : '') || [])[1] || '', type: ct ? ct[1].trim() : '', body: val });
  }
  return out;
}
// 지금 올라간 코드. { code } | { error:'nofound'|'multi'|'big'|'denied'… }
export async function fetchCode(S, name) {
  const r = await cf(S.token, 'GET', '/accounts/' + S.account + '/workers/scripts/' + name);
  if (r.s === 404) return { error: 'nofound' };
  if (r.s < 200 || r.s >= 300) return { error: failOf(r) };
  let code = r.t;
  if (/multipart/i.test(r.type)) {
    const files = parseMultipart(r.t, r.type).filter((p) => p.filename && !/\.map$/i.test(p.filename));
    if (files.length !== 1) return { error: files.length ? 'multi' : 'upstream' };
    code = files[0].body;
  }
  if (code.length > CF_LIMITS.codeChars) return { error: 'big' };
  return { code, format: /\bexport\s+(?:default|\{)|\bexport\s+(?:async\s+)?(?:function|class|const)\b/.test(code) ? 'module' : 'service' };
}
async function fetchSettings(S, name) {
  const r = await cf(S.token, 'GET', '/accounts/' + S.account + '/workers/scripts/' + name + '/settings');
  return okJ(r) && r.j.result && typeof r.j.result === 'object' ? r.j.result : null;
}
const bindingNames = (set) => (set && Array.isArray(set.bindings) ? set.bindings.map((b) => String(b && b.name || '')).filter(Boolean) : []);

// ---------------- 줄 비교 ----------------
export function diffText(oldS, newS) {
  const a = String(oldS).split('\n'), b = String(newS).split('\n');
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let sa = a.length, sb = b.length; while (sa > p && sb > p && a[sa - 1] === b[sb - 1]) { sa--; sb--; }
  const ma = a.slice(p, sa), mb = b.slice(p, sb), ops = [];
  for (let i = 0; i < p; i++) ops.push(['c', a[i]]);
  if (ma.length * mb.length <= CF_LIMITS.dpCells) {
    const n = ma.length, m = mb.length, W = m + 1, dp = new Uint32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * W + j] = ma[i] === mb[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) { if (ma[i] === mb[j]) { ops.push(['c', ma[i]]); i++; j++; } else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { ops.push(['d', ma[i]]); i++; } else { ops.push(['a', mb[j]]); j++; } }
    while (i < n) ops.push(['d', ma[i++]]); while (j < m) ops.push(['a', mb[j++]]);
  } else { ma.forEach((l) => ops.push(['d', l])); mb.forEach((l) => ops.push(['a', l])); }
  for (let i = sa; i < a.length; i++) ops.push(['c', a[i]]);
  let add = 0, del = 0; ops.forEach((o) => { if (o[0] === 'a') add++; else if (o[0] === 'd') del++; });
  // 바뀐 줄 둘레 ctx 줄만 보인다
  const show = new Array(ops.length).fill(false);
  ops.forEach((o, i) => { if (o[0] !== 'c') for (let k = Math.max(0, i - CF_LIMITS.ctx); k <= Math.min(ops.length - 1, i + CF_LIMITS.ctx); k++) show[k] = true; });
  const lines = []; let more = 0, gap = false;
  ops.forEach((o, i) => {
    if (!show[i]) { gap = true; return; }
    const row = []; if (gap && lines.length) row.push({ t: 'c', s: '…' }); gap = false;
    row.push({ t: o[0], s: (o[0] === 'a' ? '+ ' : o[0] === 'd' ? '- ' : '  ') + o[1].slice(0, 200) });
    row.forEach((r) => { if (lines.length < CF_LIMITS.diffLines) lines.push(r); else more++; });
  });
  return { lines, more, add, del };
}

// ---------------- 길 ----------------
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
async function session(env, d, uid) {
  const c = await loadToken(env, d, uid, 'cloudflare');
  if (!c) return { err: { body: { error: 'unlinked' } } };
  const cr = parseCred(c.token), account = cr.account || String(c.meta.account || '');
  if (!ACC_RE.test(account)) return { err: { body: { error: 'unlinked' } } };
  return { S: { token: cr.token, account }, c };
}
async function workers(env, d, uid) {
  const s = await session(env, d, uid); if (s.err) return s.err;
  const r = await cf(s.S.token, 'GET', '/accounts/' + s.S.account + '/workers/scripts');
  const names = okJ(r) && Array.isArray(r.j.result) ? r.j.result.map((x) => String(x && x.id || '')).filter((x) => NAME_RE.test(x)).slice(0, 50) : [];
  return { body: { account: s.c.label, workers: names, listed: okJ(r) } };
}
const overLimit = async (env, d, uid) => (await countToday(env, d, uid, 'cloudflare', 'write')) >= CF_LIMITS.writeDay;

const HOST_RE = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z]{2,63}$/i;
const V4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/, V6_RE = /^[0-9a-f:.]{2,45}$/i;
export function checkDns(x) {
  const type = String(x && x.type || '').toUpperCase(), zone = String(x && x.zone || '').toLowerCase().replace(/\.$/, ''), content = String(x && x.content || '').trim().toLowerCase().replace(/\.$/, '');
  let name = String(x && x.name || '').trim().toLowerCase().replace(/\.$/, '');
  if (!['A', 'AAAA', 'CNAME'].includes(type)) return { why: 'A, AAAA, CNAME 레코드만 만들 수 있어요.' };
  if (!HOST_RE.test(zone)) return { why: '도메인 이름이 맞지 않아요.' };
  if (name && name !== zone && !name.endsWith('.' + zone)) name = name + '.' + zone;
  if (!name.endsWith('.' + zone) || !/^[a-z0-9_]([a-z0-9_.-]*[a-z0-9_])?$/.test(name.slice(0, -zone.length - 1)) || name.split('.').some((l) => l.length > 63)) return { why: '하위 도메인 이름이 맞지 않아요. (도메인 자체는 바꿀 수 없어요.)' };
  if (type === 'A' && !V4_RE.test(content)) return { why: 'A 레코드는 IPv4 주소가 필요해요.' };
  if (type === 'AAAA' && !(content.includes(':') && V6_RE.test(content))) return { why: 'AAAA 레코드는 IPv6 주소가 필요해요.' };
  if (type === 'CNAME' && (!HOST_RE.test(content) || content === name)) return { why: 'CNAME 은 다른 도메인 이름을 가리켜야 해요.' };
  return { ok: true, type, zone, name, content, proxied: x.proxied === true };
}
async function plan(env, d, uid, b) {
  const s = await session(env, d, uid); if (s.err) return s.err;
  const { S, c } = s, kind = str(b.kind, 10);
  if (kind === 'dns') {
    const v = checkDns(b.dns || {}); if (!v.ok) return { body: { status: 'blocked', why: v.why } };
    if (await overLimit(env, d, uid)) return { s: 429, body: { error: 'limit' } };
    const z = await cf(S.token, 'GET', '/zones?name=' + encodeURIComponent(v.zone) + '&account.id=' + S.account + '&per_page=1');
    if (!okJ(z)) return { body: { error: failOf(z) } };
    const zone = Array.isArray(z.j.result) ? z.j.result[0] : null;
    if (!zone || !/^[0-9a-f]{32}$/i.test(String(zone.id))) return { body: { status: 'blocked', why: v.zone + ' 도메인을 이 토큰으로 찾지 못했어요.' } };
    const ex = await cf(S.token, 'GET', '/zones/' + zone.id + '/dns_records?name=' + encodeURIComponent(v.name) + '&per_page=5');
    if (!okJ(ex)) return { body: { error: failOf(ex) } };
    if (Array.isArray(ex.j.result) && ex.j.result.length) return { body: { status: 'exists', name: v.name, type: String(ex.j.result[0].type || ''), content: String(ex.j.result[0].content || '').slice(0, 120) } };
    const payload = { account: S.account, zone_id: zone.id, zone: v.zone, name: v.name, type: v.type, content: v.content, proxied: v.proxied, rev: c.rev };
    const pl = await createPlan(env, d, uid, { service: 'cloudflare', kind: 'dns', payload });
    return { body: { status: 'plan', kind: 'dns', plan_id: pl.id, hash: pl.hash, account: c.label, zone: v.zone, name: v.name, type: v.type, content: v.content, proxied: v.proxied } };
  }
  const worker = str(b.worker, 70);
  if (!NAME_RE.test(worker)) return { body: { status: 'blocked', why: 'Worker 이름이 맞지 않아요.' } };
  const cur = await fetchCode(S, worker);
  if (cur.error) return { body: { status: cur.error === 'nofound' || cur.error === 'multi' || cur.error === 'big' ? cur.error : 'error', error: cur.error } };
  if (kind === 'read') {
    await logAct(env, d, uid, 'cloudflare', 'read', worker).catch(() => null);
    return { body: { status: 'code', worker, code: cur.code, size: cur.code.length } };
  }
  if (kind !== 'deploy') return { body: { error: 'kind' } };
  let code = str(b.code, CF_LIMITS.codeChars + 1), rollback = false;
  if (b.from) {
    const old = await loadPlan(env, d, uid, str(b.from, 60), { service: 'cloudflare', kind: 'deploy' });
    if (!old || old.status !== 'done' || old.payload.worker !== worker || !old.result || typeof old.result.prev !== 'string') return { body: { status: 'blocked', why: '되돌릴 이전 코드를 찾지 못했어요.' } };
    code = old.result.prev; rollback = true;
  }
  if (!code.trim()) return { body: { status: 'blocked', why: '올릴 코드가 비어 있어요.' } };
  if (code.length > CF_LIMITS.codeChars) return { body: { status: 'blocked', why: '코드가 ' + CF_LIMITS.codeChars + '자보다 길어서 올릴 수 없어요.' } };
  if (code === cur.code) return { body: { status: 'same' } };
  if (await overLimit(env, d, uid)) return { s: 429, body: { error: 'limit' } };
  const set = await fetchSettings(S, worker);
  if (!set || !set.compatibility_date) return { body: { status: 'error', error: 'denied' } };
  const df = diffText(cur.code, code), names = bindingNames(set);
  const payload = { account: S.account, worker, code, prev_sha: await sha256Hex(cur.code), rollback, rev: c.rev };
  const pl = await createPlan(env, d, uid, { service: 'cloudflare', kind: 'deploy', payload });
  return { body: { status: 'plan', kind: 'deploy', plan_id: pl.id, hash: pl.hash, account: c.label, worker, size: code.length, was: cur.code.length, add: df.add, del: df.del, diff: df.lines, more: df.more, bindings: names.slice(0, 12), bindingCount: names.length, rollback } };
}
export function uploadForm(code, set, format) {
  const meta = {};
  if (format === 'module') meta.main_module = 'worker.js'; else meta.body_part = 'worker.js';
  meta.compatibility_date = set.compatibility_date;
  ['compatibility_flags', 'placement', 'logpush', 'tail_consumers', 'observability', 'usage_model'].forEach((k) => { if (set[k] != null) meta[k] = set[k]; });
  meta.keep_bindings = KEEP;
  const f = new FormData();
  f.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }), 'metadata.json');
  f.append('worker.js', new Blob([code], { type: format === 'module' ? 'application/javascript+module' : 'application/javascript' }), 'worker.js');
  return { form: f, meta };
}
async function run(env, d, uid, b) {
  const kind = str(b.kind, 10);
  if (kind !== 'deploy' && kind !== 'dns') return { s: 400, body: { error: 'kind' } };
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'cloudflare', kind, hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e, msg) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: msg ? { error: e, msg } : { error: e } }; };
  const s = await session(env, d, uid);
  if (s.err || s.c.rev !== p.rev || s.S.account !== p.account) return fail('changed');
  const { S } = s;
  if (kind === 'dns') {
    const v = checkDns(p); if (!v.ok) return fail('changed');
    const r = await cf(S.token, 'POST', '/zones/' + p.zone_id + '/dns_records', { json: { type: p.type, name: p.name, content: p.content, proxied: p.proxied === true, ttl: 1, comment: 'Taloric' } });
    if (!okJ(r)) return fail(failOf(r), r.s === 400 || r.s === 409 ? errMsg(r) : '');
    await logAct(env, d, uid, 'cloudflare', 'write', 'dns ' + p.name).catch(() => null);
    await finishPlan(env, d, t.id, true, { name: p.name }).catch(() => null);
    return { body: { ok: true, name: p.name, type: p.type } };
  }
  if (!NAME_RE.test(p.worker)) return fail('changed');
  const cur = await fetchCode(S, p.worker);
  if (cur.error) return fail(cur.error === 'denied' || cur.error === 'limit' || cur.error === 'net' ? cur.error : 'changed');
  if ((await sha256Hex(cur.code)) !== p.prev_sha) return fail('changed');   // 카드를 띄운 뒤 누가 Worker 를 바꿨다
  const set = await fetchSettings(S, p.worker);
  if (!set || !set.compatibility_date) return fail('denied');
  const before = bindingNames(set), up = uploadForm(p.code, set, /\bexport\s+(?:default|\{)|\bexport\s+(?:async\s+)?(?:function|class|const)\b/.test(p.code) ? 'module' : 'service');
  const r = await cf(S.token, 'PUT', '/accounts/' + S.account + '/workers/scripts/' + p.worker, { form: up.form });
  if (!okJ(r)) return fail(failOf(r), r.s === 400 ? errMsg(r) : '');
  const after = bindingNames(await fetchSettings(S, p.worker)), lost = before.filter((n) => !after.includes(n));
  await logAct(env, d, uid, 'cloudflare', 'write', 'deploy ' + p.worker).catch(() => null);
  await finishPlan(env, d, t.id, true, { worker: p.worker, prev: cur.code, lost }).catch(() => null);
  return { body: { ok: true, worker: p.worker, size: p.code.length, lost: lost.slice(0, 12), rollback_id: t.id } };
}
registerRoute('cfworkers', workers);
registerRoute('cfplan', plan);
registerRoute('cfrun', run);
