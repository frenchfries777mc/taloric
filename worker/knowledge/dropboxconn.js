// Dropbox 연결 (/connections/dropboxlist, dropboxplan, dropboxrun). 사용자가 붙여넣은 액세스 토큰(sl.…) 또는 「앱키:앱시크릿:리프레시토큰」으로 Dropbox API 를 부른다.
// 할 수 있는 일: 폴더 안 파일 이름 보기(읽기), 글 파일 올리기(확인 카드를 눌러야 한다). 올릴 때는 같은 이름이 있어도 덮어쓰지 않고 새 이름을 붙인다(mode add + autorename). 지우기·옮기기·덮어쓰기는 없다.
// 앱은 「앱 폴더」 권한으로 만들기를 권한다(그러면 그 폴더 밖은 어차피 못 본다). 확인 못 한 것: 실제 계정 시험(경로는 공식 HTTP 문서의 /2/files/upload, /2/files/list_folder, /2/users/get_current_account, /oauth2/token 을 따랐다), 요청 한도.
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';

export const DBX_LIMITS = { listMax: 50, textMax: 40000, writeDay: 20, readMin: 30, timeoutMs: 20000 };
const RPC = 'https://api.dropboxapi.com', CONTENT = 'https://content.dropboxapi.com';
const REFRESH_RE = /^([A-Za-z0-9]{8,24}):([A-Za-z0-9]{8,24}):([A-Za-z0-9_-]{40,200})$/, ACCESS_RE = /^[A-Za-z0-9_.-]{40,600}$/;
const recent = new Map();

async function call(url, init) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), DBX_LIMITS.timeoutMs);
  try { const r = await fetch(url, { ...init, signal: ctl.signal, redirect: 'manual' }); const j = await r.json().catch(() => null); return { s: r.status, j }; }
  catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
async function access(token) {   // 리프레시 모양이면 매번 새 액세스 토큰을 받는다(저장하지 않는다)
  const m = REFRESH_RE.exec(token) || /^([\w.~-]{4,64}):([\w.~-]{4,64}):([\w.~-]{20,300})$/.exec(token);
  if (!m) return ACCESS_RE.test(token) ? token : '';
  const r = await call('https://api.dropboxapi.com/oauth2/token', { method: 'POST', headers: { authorization: 'Basic ' + btoa(m[1] + ':' + m[2]), 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(m[3]) });
  return r.s === 200 && r.j && typeof r.j.access_token === 'string' ? r.j.access_token : '';
}
const rpc = (at, path, body) => call(RPC + path, { method: 'POST', headers: { authorization: 'Bearer ' + at, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
// Dropbox 는 권한이 모자라면 401 + {error:{'.tag':'missing_scope', required_scope}}, 토큰이 만료·취소됐으면 401 + expired_access_token / invalid_access_token 을 준다. 둘을 구분해야 사용자가 맞는 일을 한다.
const tagOf = (r) => { const e = r && r.j && r.j.error; return e && typeof e === 'object' ? str(e['.tag'], 40) : str(e, 40); };
const scopeOf = (r) => { const e = r && r.j && r.j.error; return e && typeof e === 'object' ? str(e.required_scope, 60) : ''; };
const failOf = (r) => (r.s === 401 || r.s === 403 ? (tagOf(r) === 'missing_scope' ? 'scope' : /expired_access_token|invalid_access_token|invalid_grant/.test(tagOf(r)) ? 'relink' : 'denied') : r.s === 400 && /invalid_grant|invalid_client/.test(tagOf(r)) ? 'relink' : r.s === 409 ? 'nofound' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
// Dropbox-API-Arg 는 HTTP 머리글이라 한글 같은 글자는 \uXXXX 로 적어야 한다(그대로 두면 fetch 가 머리글을 거절한다). Dropbox 가 주는 dropbox-api-result 도 같은 모양이다.
const argHeader = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

export function cleanPath(p) {   // '/폴더/파일.txt' 만. 상위 폴더(..), 제어문자, 너무 긴 이름은 거절
  let s = String(p || '').trim().replace(/\\/g, '/');
  if (!s) return '';
  if (s[0] !== '/') s = '/' + s;
  s = s.replace(/\/{2,}/g, '/');
  if (s.length > 300 || /[\u0000-\u001f<>:"|?*]/.test(s) || s.split('/').some((x) => x === '..' || x === '.')) return null;
  return s;
}

registerProvider('dropbox', {
  name: 'Dropbox',
  async check(token, env, opts) {
    const oauth = !!(opts && opts.oauth);   // 로그인+허용으로 받은 토큰은 우리가 만든 모양이라 모양 검사를 건너뛰고, 계정 이름은 읽히면 쓰고 안 읽혀도 연결은 된다
    if (!oauth && !REFRESH_RE.test(token) && !ACCESS_RE.test(token)) throw new Error('shape');
    const at = await access(token); if (!at) throw new Error('rejected');
    const r = await rpc(at, '/2/users/get_current_account');
    if (r.s === 200 && r.j && r.j.name) {
      const name = str(r.j.name.display_name, 80) || 'Dropbox';
      return { label: name, meta: { name, refresh: REFRESH_RE.test(token) } };   // 이메일은 저장하지 않는다
    }
    if (!oauth) throw new Error('rejected');
    return { label: 'Dropbox', meta: { name: 'Dropbox', refresh: true } };
  }
});

async function guard(env, d, uid) {
  const c = await loadToken(env, d, uid, 'dropbox');
  if (!c) return { out: { body: { error: 'unlinked' } } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= DBX_LIMITS.readMin) return { out: { s: 429, body: { error: 'limit' } } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const at = await access(c.token); if (!at) return { out: { body: { error: 'relink' } } };
  return { c, at };
}
async function list(env, d, uid, b) {
  const g = await guard(env, d, uid); if (g.out) return g.out;
  const path = cleanPath(b.path); if (path === null) return { s: 400, body: { error: 'bad' } };
  const r = await rpc(g.at, '/2/files/list_folder', { path: path === '/' ? '' : path, limit: DBX_LIMITS.listMax, recursive: false });
  if (r.s !== 200 || !r.j || !Array.isArray(r.j.entries)) return { body: { error: failOf(r) } };
  const items = r.j.entries.map((e) => ({ name: str(e.name, 200), folder: e['.tag'] === 'folder', size: Number(e.size) || 0, modified: str(e.server_modified, 30) })).filter((x) => x.name);
  return { body: { path: path || '/', items, more: !!r.j.has_more } };
}
// 글 파일 하나 읽기(읽기만). path 가 있으면 그 파일, 없으면 이름(q)으로 찾은 첫 파일. 글로 읽을 수 있는 확장자만, 1MB 까지.
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|log|html?|xml|ya?ml|js|ts|py|css|ini|toml|tex|srt|rtf)$/i;
async function readFile(env, d, uid, b) {
  const g = await guard(env, d, uid); if (g.out) return g.out;
  let path = cleanPath(b.path);
  if (path === null) return { s: 400, body: { error: 'bad' } };
  if (!path || path === '/' || path.endsWith('/')) {
    const q = str(b.q, 100).trim(); if (!q) return { body: { status: 'nofound' } };
    const r = await rpc(g.at, '/2/files/search_v2', { query: q, options: { max_results: 10, filename_only: true, file_status: 'active' } });
    if (r.s !== 200 || !r.j || !Array.isArray(r.j.matches)) return { body: { error: failOf(r) } };
    const hit = r.j.matches.map((m) => m.metadata && m.metadata.metadata).filter((m) => m && m['.tag'] === 'file' && TEXT_EXT.test(String(m.name || '')))[0];
    if (!hit) return { body: { status: 'nofound' } };
    path = str(hit.path_display, 300) || str(hit.path_lower, 300);
  }
  if (!TEXT_EXT.test(path)) return { body: { status: 'type', path } };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), DBX_LIMITS.timeoutMs);
  let r;
  try { r = await fetch(CONTENT + '/2/files/download', { method: 'POST', headers: { authorization: 'Bearer ' + g.at, 'dropbox-api-arg': argHeader({ path }) }, signal: ctl.signal, redirect: 'manual' }); }
  catch (e) { return { body: { error: 'net' } }; } finally { clearTimeout(timer); }
  if (r.status !== 200) { const t = await r.text().catch(() => ''); return { body: { error: r.status === 409 ? 'nofound' : r.status === 429 ? 'limit' : r.status === 400 || r.status === 401 || r.status === 403 || /missing_scope/.test(t) ? 'denied' : 'upstream' } }; }
  let meta = {}; try { meta = JSON.parse(r.headers.get('dropbox-api-result') || '{}'); } catch (e) { meta = {}; }
  if (Number(meta.size) > 1048576) return { body: { status: 'big', path } };
  const text = (await r.text().catch(() => '')).replace(/\u0000/g, '');
  const max = Math.min(Math.max(Number(b.max) || DBX_LIMITS.textMax, 500), 60000);
  return { body: { status: 'ok', path: str(meta.path_display, 300) || path, name: str(meta.name, 200) || path.split('/').pop(), text: text.slice(0, max), cut: text.length > max } };
}
async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'dropbox');
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'dropbox', 'write')) >= DBX_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const path = cleanPath(b.path), text = str(b.text, DBX_LIMITS.textMax + 1);
  if (!path || path.endsWith('/') || path === '/') return { body: { status: 'blocked', why: '올릴 파일 이름을 말해 주세요. (예: /메모/notes.txt)' } };
  if (text && !text.trim()) return { body: { status: 'blocked', why: '올릴 내용이 공백뿐이에요.' } };
  // 빈 글 파일도 올릴 수 있다(Dropbox 는 0바이트 파일을 받는다). 빈 파일인지는 화면이 사용자 말로 확인하고 카드에서 보여 준다.
  if (text.length > DBX_LIMITS.textMax) return { body: { status: 'blocked', why: '글 파일은 4만 자까지만 올려요.' } };
  const payload = { path, text, rev: c.rev };
  const pl = await createPlan(env, d, uid, { service: 'dropbox', kind: 'upload', payload });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, path, size: new TextEncoder().encode(text).length, preview: text.slice(0, 600), more: text.length > 600, empty: text.length === 0 } };
}
async function run(env, d, uid, b) {
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'dropbox', kind: 'upload', hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'dropbox');
  if (!c || c.rev !== p.rev || !cleanPath(p.path)) return fail('changed');
  const at = await access(c.token); if (!at) return fail('relink');   // 새 액세스 토큰을 못 받음 = 리프레시 토큰이 취소됐거나 앱 키·시크릿이 바뀜
  const r = await call(CONTENT + '/2/files/upload', { method: 'POST', headers: { authorization: 'Bearer ' + at, 'content-type': 'application/octet-stream', 'dropbox-api-arg': argHeader({ path: p.path, mode: 'add', autorename: true, mute: false }) }, body: new TextEncoder().encode(p.text) });
  if (r.s < 200 || r.s >= 300 || !r.j) {
    const e = failOf(r), why = e === 'scope' ? scopeOf(r) || 'files.content.write' : '', detail = tagOf(r) || String(r.s);
    await finishPlan(env, d, t.id, false, { error: e, status: r.s, tag: detail, ...(why ? { scope: why } : {}) }).catch(() => null);
    return { body: { error: e, ...(why ? { scope: why } : {}) } };
  }
  await logAct(env, d, uid, 'dropbox', 'write', 'upload ' + p.path).catch(() => null);
  const saved = str(r.j.path_display, 300) || p.path;
  await finishPlan(env, d, t.id, true, { path: saved }).catch(() => null);
  return { body: { ok: true, path: saved, renamed: saved.toLowerCase() !== p.path.toLowerCase() } };
}
registerRoute('dropboxlist', list);
registerRoute('dropboxread', readFile);
registerRoute('dropboxplan', plan);
registerRoute('dropboxrun', run);
