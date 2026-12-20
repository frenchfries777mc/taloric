// 서버 브라우저 (/web/*). 설치 없이 Taloric 이 사이트를 열고 한 단계씩 누르고 입력한다.
// 손은 Oracle 서버의 헤드리스 크롬(oracletool.js → oracle/tools 의 browser 도구)이 먼저이고, 응답이 없으면 Cloudflare 의 브라우저(Browser Run, 바인딩 BROWSER)로 돌아간다.
// 머리(화면 글을 보고 다음 동작 하나를 고르는 하이쿠)는 화면의 js/browse.js 가 그대로 쓴다.
// 이 파일은 "한 단계의 일"만 한다: begin(열기) → snap(화면 읽기) → act(동작 하나) → end(닫기). 단계 사이의 상태는 브라우저 안(window.__tl)과 서명된 표(sid)에만 있다.
//
// 안전장치(확장과 같은 수준):
// - 로그인한 사람만. 한 사람 하루 WEB_USER_DAY(5)번, 서비스 전체 하루 WEB_DAY_MAX(30)번(SQL 0045 taloric_web_hit). 관리자는 사람 한도에서 빠진다. 브라우저 쪽 무료 한도(하루 10분)가 먼저 찰 수 있다.
// - https 이고 공개 인터넷에 있는 사이트만: IP 주소·localhost·단일 이름·.local/.internal 같은 사설 이름·443 말고 다른 포트·비밀번호가 든 주소를 거르고,
//   이름을 실제 주소로 풀어(DoH) 사설·내부 주소(10.x, 192.168.x, 169.254.x, ::1 …)면 막는다(SSRF). 페이지가 보내는 문서 요청(이동·리다이렉트)도 같은 검사를 거친다.
// - 일 하나는 최대 WEB_TASK_MS(6분), 동작 WEB_MAX_ACTS(30)번. 표(sid)에 사람·남은 시간·동작 수가 서명돼 있어 다른 사람이 못 쓰고, 끝나면 브라우저를 닫는다.
// - 돈·삭제·전송·가입·로그아웃·POST 양식은 AI 말과 무관하게 여기서 알아채 confirm 을 받기 전에는 하지 않는다. 비밀번호·카드 칸에는 입력하지 않고, 카드번호처럼 보이는 글도 입력하지 않는다.
// - 이 브라우저에는 로그인이 없다(쿠키·계정 없음). 로그인이 필요한 사이트는 못 한다고 알린다.
// - 예외: Taloric 전용 계정이 있는 사이트(Oracle 도구 acct 의 목록). begin 에 site 를 주면 Oracle 이 크롬을 띄운 직후 그 계정으로 먼저 로그인해 두고 세션을 준다.
//   비밀번호는 Oracle 금고에만 있고 이 Worker·DB·AI 는 모른다(관리자가 넣을 때 이 Worker 를 그대로 지나가기만 한다). 이 계정은 모든 사용자가 같이 쓰므로 읽기 위주로 가둔다:
//   사이트 밖 문서 이동 금지, 바꾸는 요청(POST 등)은 사이트 규칙의 readPost 말고는 막기, 돈·삭제·전송으로 보이는 동작은 관리자 말고는 아예 거절(허용 카드도 없음), 로그아웃 같은 deny 주소 차단.
//   캡차·2단계 인증이 걸린 사이트는 로그인하지 못하고 acct_login 으로 알린다.
import { PAGE_JS } from './webpage.js';
import { acquire, connect, Page } from './cdp.js';
import { toolsOn, oracleBrowser, callTool } from './oracletool.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEEP_MS = 120000, VIEW = { width: 1000, height: 700, deviceScaleFactor: 0.65 };   // 화면 사진은 650x455 로 작게
const KEYS = { Enter: 1, Tab: 1, Escape: 1, ArrowDown: 1, ArrowUp: 1, ArrowLeft: 1, ArrowRight: 1 };
const BAD_TLD = /\.(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|example|onion|arpa|localdomain)$/i;
const num = (v, d) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hits = new Map();
const within = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what || 'timeout')), ms))]);

// ---------------------------------------------------------------------------------------------
// 어느 브라우저를 쓰나: Oracle 서버의 크롬(oracle/tools 의 browser 도구)이 먼저, 안 되면 Cloudflare Browser Run.
// 세션 번호가 o_ 로 시작하면 Oracle 것이다(표 sid 에 실려 단계마다 같은 곳으로 간다). Oracle 이 응답을 못 하면 60초 동안은 묻지 않고 곧장 Cloudflare 로 간다.
// ---------------------------------------------------------------------------------------------
let oracleDownUntil = 0;
const bindingFor = (env, uid, sessionId) => (/^o_/.test(String(sessionId)) ? oracleBrowser(env, uid) : env.BROWSER);
async function launchBrowser(env, uid, site) {
  if (site) {   // 전용 계정 세션은 Oracle 에서만 열린다(비밀번호가 Oracle 밖으로 나가지 않는다). 안 되면 Cloudflare 로 돌리지 않고 실패.
    if (!toolsOn(env) || String(env.WEB_ORACLE || '').toLowerCase() === 'off') throw Object.assign(new Error('acct_off'), { acct: 'acct_off' });
    return within(acquire(oracleBrowser(env, uid), KEEP_MS, site), 70000, 'oracle');
  }
  if (toolsOn(env) && String(env.WEB_ORACLE || '').toLowerCase() !== 'off' && Date.now() >= oracleDownUntil) {
    try { return await within(acquire(oracleBrowser(env, uid), KEEP_MS), 12000, 'oracle'); }
    catch (e) {
      const busy = e && e.status === 429;   // 자리가 없을 뿐이면 Oracle 은 살아 있다
      if (!busy) oracleDownUntil = Date.now() + 60000;
      console.log(JSON.stringify({ web: 'oraclefail', busy: busy ? 1 : 0, msg: String(e && e.message || e).slice(0, 120) }));
    }
  }
  if (!env.BROWSER) throw Object.assign(new Error('no browser'), { status: 503 });
  return acquire(env.BROWSER, KEEP_MS);
}

// ---------------------------------------------------------------------------------------------
// 전용 계정 사이트 규칙(Oracle 의 acct 도구가 알려 준다. 비밀번호는 없다). 1분 기억한다.
// ---------------------------------------------------------------------------------------------
const SITE_ID = /^[a-z][a-z0-9-]{1,23}$/;
const polCache = { t: 0, v: null };
export const _resetSites = () => { polCache.t = 0; polCache.v = null; };
const rx = (a) => (Array.isArray(a) ? a : []).slice(0, 20).map((x) => { try { return new RegExp(String(x)); } catch (e) { return null; } }).filter(Boolean);
async function sitePolicies(env, uid, force) {
  if (!force && polCache.v && Date.now() - polCache.t < 60000) return polCache.v;
  if (!toolsOn(env)) return null;
  const r = await callTool(env, 'acct', { op: 'list' }, uid);
  if (!r.ok || !r.body || !Array.isArray(r.body.sites)) { console.log(JSON.stringify({ web: 'sitepol', ok: r.ok ? 1 : 0, status: r.status || 0, err: r.err || '', msg: String(r.msg || '').slice(0, 80) })); return null; }
  const v = r.body.sites.filter((x) => x && SITE_ID.test(String(x.id)) && Array.isArray(x.hosts) && x.hosts.length).map((x) => ({
    id: String(x.id), label: String(x.label || x.id).slice(0, 40), hosts: x.hosts.map((h) => String(h).toLowerCase()).slice(0, 8), ready: x.ready === true, create: x.create === true, readPost: rx(x.readPost), deny: rx(x.deny)
  }));
  polCache.t = Date.now(); polCache.v = v;
  return v;
}
const hostIn = (site, host) => { const h = String(host || '').toLowerCase().replace(/\.$/, ''); return site.hosts.some((x) => h === x || h.endsWith('.' + x)); };
const sitePublic = (p) => ({ id: p.id, label: p.label, hosts: p.hosts, ready: p.ready, create: p.create === true });

// ---------------------------------------------------------------------------------------------
// 주소 검사
// ---------------------------------------------------------------------------------------------
// 사설·내부·예약 주소인지(IPv4 점 표기, IPv6 글). 모르는 모양이면 사설로 본다.
export function isPrivateIp(ip) {
  const s = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  const m4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (m4) {
    const [a, b, c] = [Number(m4[1]), Number(m4[2]), Number(m4[3])];
    if ([m4[1], m4[2], m4[3], m4[4]].some((x) => Number(x) > 255)) return true;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);   // 192.0.0/24 · 192.0.2/24 · 198.51.100/24 · 203.0.113/24 만 예약 대역이다(192.0.64/18 = 워드프레스닷컴, 192.0.43/24 = IANA 는 공개 주소)
  }
  if (s.indexOf(':') >= 0) {
    const mapped = /^(?:0{0,4}:){0,5}(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s) || /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
    if (mapped) return isPrivateIp(mapped[1]);
    if (s === '::' || s === '::1' || /^(::ffff:|64:ff9b:)/.test(s)) return true;
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || /^2001:(0)?:/.test(s) || /^2001:db8/.test(s) || /^100:/.test(s);
  }
  return true;
}
// 이름(호스트)이 공개 인터넷 이름처럼 생겼는지. IP 주소 글, localhost, 점 없는 이름, 사설용 끝말은 거절.
export function publicHost(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253 || h.indexOf('.') < 0 || h.indexOf(':') >= 0 || h.indexOf('[') >= 0) return false;
  if (!/^[a-z0-9.-]+$/.test(h) || /\.\.|^\.|^-|-\.|\.-/.test(h)) return false;
  if (/^[\d.]+$/.test(h) || /^0x[0-9a-f]+/.test(h) || /\.(\d+|0x[0-9a-f]+)$/.test(h)) return false;   // 숫자로만 쓴 IP, 16진수 IP, 마지막이 숫자인 이름
  if (BAD_TLD.test(h) || h === 'localhost') return false;
  return true;
}
// https 이고 공개 이름이고 포트가 443 이거나 없고 비밀번호가 없는 주소만 통과해서 정리한 주소를 돌려준다. 아니면 ''.
export function urlOk(u) {
  const s = String(u == null ? '' : u).trim();
  if (!/^https:\/\/[^\s/?#]+/.test(s) || s.length > 500 || /[\s\u0000-\u001f]/.test(s)) return '';
  try {
    const x = new URL(s);
    if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443') || !publicHost(x.hostname)) return '';
    return x.href;
  } catch (e) { return ''; }
}

// 이름을 실제 주소로 풀어 모두 공개 주소인지 본다(DoH). 풀지 못하면 막는다. 결과는 5분 기억한다.
const dnsCache = new Map();
async function dohAddrs(host, type) {
  const r = await fetch('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(host) + '&type=' + type, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error('doh ' + r.status);
  const j = await r.json();
  return (j.Answer || []).filter((a) => a && (a.type === 1 || a.type === 28)).map((a) => String(a.data || ''));
}
export async function resolvesPublic(host, deps) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!publicHost(h)) return false;
  const hit = dnsCache.get(h);
  if (hit && hit.exp > Date.now()) return hit.ok;
  let ok = false;
  try {
    const res = deps && deps.resolve ? deps.resolve : dohAddrs;
    const [a, aaaa] = await Promise.all([Promise.resolve().then(() => res(h, 'A')), Promise.resolve().then(() => res(h, 'AAAA')).catch(() => [])]);
    const all = (a || []).concat(aaaa || []);
    ok = all.length > 0 && all.every((ip) => !isPrivateIp(ip));
  } catch (e) { ok = false; }
  dnsCache.set(h, { ok, exp: Date.now() + 300000 });
  if (dnsCache.size > 500) dnsCache.clear();
  return ok;
}

// ---------------------------------------------------------------------------------------------
// 표(sid): 브라우저 세션 번호 + 사람 + 동작 수 + 끝나는 때를 서명한다. 끝나면 쓸 수 없다.
// ---------------------------------------------------------------------------------------------
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function hmacKey(env) {
  const secret = String(env.WEB_SECRET || env.SUPABASE_SERVICE_KEY || '');
  if (secret.length < 16) throw new Error('no secret');
  return crypto.subtle.importKey('raw', new TextEncoder().encode('taloric-web|' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
export async function signTok(env, p) {
  const body = b64(new TextEncoder().encode(JSON.stringify({ s: p.s, u: p.u, n: p.n, e: p.e, t: p.t, ...(p.k ? { k: p.k, a: p.a === true } : {}) })));
  return body + '.' + b64(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(body)));
}
export async function verifyTok(env, tok, uid) {
  const m = /^([A-Za-z0-9_-]{20,600})\.([A-Za-z0-9_-]{20,100})$/.exec(String(tok || ''));
  if (!m) return null;
  try {
    const want = b64(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(m[1])));
    if (want.length !== m[2].length) return null;
    let d = 0; for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
    if (d !== 0) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64(m[1])));
    if (!p || p.u !== uid || typeof p.s !== 'string' || !/^[\w-]{8,80}$/.test(p.s) || !Number.isInteger(p.n) || p.n < 0 || !(p.e > Date.now()) || typeof p.t !== 'string' || !/^[\w-]{8,80}$/.test(p.t) || (p.k !== undefined && (typeof p.k !== 'string' || !SITE_ID.test(p.k)))) return null;
    return p;
  } catch (e) { return null; }
}

// ---------------------------------------------------------------------------------------------
// AI 가 고른 동작 검사(화면의 parseStep 이 이미 거르지만 서버가 한 번 더 한다)
// ---------------------------------------------------------------------------------------------
const intN = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 200;
export function cleanAct(a) {
  if (!a || typeof a !== 'object') return null;
  const o = { do: String(a.do), risk: a.risk === true };
  if (o.do === 'click') { if (!intN(a.n)) return null; o.n = a.n; return o; }
  if (o.do === 'type') { if (!intN(a.n) || typeof a.text !== 'string') return null; o.n = a.n; o.text = a.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, 500); return o; }
  if (o.do === 'key') { if (typeof a.key !== 'string' || !KEYS[a.key]) return null; o.key = a.key; if (intN(a.n)) o.n = a.n; return o; }
  if (o.do === 'scroll') { o.dir = /^(up|top|bottom)$/.test(a.dir) ? a.dir : 'down'; return o; }
  if (o.do === 'goto') { const u = urlOk(a.url); if (!u) return null; o.url = u; return o; }
  if (o.do === 'back' || o.do === 'wait') return o;
  return null;
}
// 카드번호처럼 보이는 숫자(13~19자리, Luhn 통과)가 든 글인지
export function cardLike(text) {
  const m = String(text || '').replace(/(\d)[ -](?=\d)/g, '$1').match(/\d{13,19}/g) || [];
  return m.some((d) => { let s = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let x = d.charCodeAt(i) - 48; if (alt) { x *= 2; if (x > 9) x -= 9; } s += x; alt = !alt; } return s % 10 === 0; });
}

// ---------------------------------------------------------------------------------------------
// 브라우저 (cdp.js)
// ---------------------------------------------------------------------------------------------
// 페이지가 보내는 요청 검사: https 아닌 것, 사설 이름, 문서(이동) 요청의 이름이 사설 주소로 풀리는 것은 막는다.
async function allowReq(url, isDoc, deps, site, info) {
  if (/^(data|blob|about):/i.test(url)) return true;
  let x; try { x = new URL(url); } catch (e) { return false; }
  if (x.protocol !== 'https:' && x.protocol !== 'wss:') return false;
  if ((x.port && x.port !== '443') || x.username || x.password || !publicHost(x.hostname)) return false;
  if (site) {   // 전용 계정 세션: 사이트 안에 가두고, 바꾸는 요청은 막는다
    if (site.deny.some((r) => r.test(url))) return false;
    if (isDoc && !hostIn(site, x.hostname)) return false;
    const m = String(info && info.method || 'GET').toUpperCase();
    if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && !site.admin && !site.readPost.some((r) => r.test(url))) return false;
  }
  return isDoc ? resolvesPublic(x.hostname, deps) : true;
}
const guardOpts = (deps, site) => ({ view: VIEW, allow: (u, d, i) => allowReq(u, d, deps, site, i) });
// 연결하고 일을 한 뒤 연결만 끊는다(브라우저는 keep_alive 동안 남는다). 없어졌으면 gone.
async function withBrowser(env, deps, tok, fn) {
  let site = null;
  if (tok.k) {   // 전용 계정 세션이면 사이트 규칙을 다시 읽는다(규칙은 표에 안 싣는다)
    let pols = null; try { pols = await sitePolicies(env, tok.u); } catch (e) { pols = null; }
    const p = pols && pols.find((x) => x.id === tok.k);
    if (!p) return { ok: false, err: 'acct_off' };
    site = { ...p, admin: tok.a === true };
  }
  let conn;
  try { conn = await within(connect(bindingFor(env, tok.u, tok.s), tok.s), 15000, 'connect'); } catch (e) { return { ok: false, err: 'gone' }; }
  let page;
  try {
    const pages = await conn.pages();
    if (!pages.some((p) => p.targetId === tok.t)) return { ok: false, err: 'gone' };
    // 새 창이 열렸으면 마지막으로 열린 창의 주소를 첫 창에서 열고 나머지는 닫는다(창은 하나만 본다)
    const extra = pages.filter((p) => p.targetId !== tok.t);
    page = await Page.attach(conn, tok.t);
    await page.init(guardOpts(deps, site));
    if (extra.length) {
      const eu = urlOk(extra[extra.length - 1].url); const euOk = eu && (!site || hostIn(site, new URL(eu).hostname));
      for (const p of extra) await conn.closeTarget(p.targetId);
      if (euOk) { try { await page.goto(eu, 15000); } catch (e) { /* 열지 못해도 이어 간다 */ } }
    }
    await page.eval(PAGE_JS);
    return await fn(page, conn, site);
  } catch (e) {
    return { ok: false, err: /Session closed|Target closed|No target|not found|closed/i.test(String(e && e.message)) ? 'gone' : 'error', msg: String(e && e.message || e).slice(0, 120) };
  } finally { if (page) page.dispose(); conn.close(); }
}
const ev = async (page, code) => {   // 이동 중에 컨텍스트가 사라지면 잠깐 기다렸다 다시 한다
  let last;
  for (let i = 0; i < 4; i++) {
    try { return await page.eval(code); }
    catch (e) { last = e; if (!/context|navigat|detached|destroyed|__tl/i.test(String(e && e.message))) throw e; await sleep(500); try { await page.eval(PAGE_JS); } catch (e2) { /* 다음 번에 다시 */ } }
  }
  throw last;
};
async function shot(page) {
  try { const b = await page.shot(); return typeof b === 'string' && b.length < 240000 && /^[A-Za-z0-9+/=]+$/.test(b) ? b : ''; } catch (e) { return ''; }
}
// 지금 주소가 허용된 곳인지(리다이렉트로 사설 주소에 닿았거나 https 가 아니면 빈 페이지로 돌리고 false)
async function stillOk(page, deps, site) {
  const u = await page.url();
  if (u === 'about:blank' || /^chrome-error:/.test(u)) return true;
  let x; try { x = new URL(u); } catch (e) { x = null; }
  if (x && x.protocol === 'https:' && publicHost(x.hostname) && (!x.port || x.port === '443') && (!site || hostIn(site, x.hostname)) && await resolvesPublic(x.hostname, deps)) return true;
  try { await page.goto('about:blank', 5000); } catch (e) { /* 돌리지 못해도 끝낸다 */ }
  return false;
}

// ---------------------------------------------------------------------------------------------
// 길: POST /web/{begin|snap|act|end}
// ---------------------------------------------------------------------------------------------
export async function webApi(req, env, parts, deps) {
  const { reply, authUser, rest, isAdmin } = deps;
  if (String(env.WEB || '').toLowerCase() === 'off' || (!env.BROWSER && !toolsOn(env))) return reply(req, { error: 'off' }, 503);
  const op = parts[1];
  if (!['begin', 'snap', 'act', 'end', 'sites', 'acct_set', 'acct_del', 'acct_create'].includes(op) || parts.length !== 2) return reply(req, { error: 'not found' }, 404);
  const now = Date.now(), ip = req.headers.get('cf-connecting-ip') || 'x';
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= num(env.WEB_PER_MIN, 120)) return reply(req, { error: 'rate' }, 429);
  recent.push(now); hits.set(ip, recent); if (hits.size > 2000) hits.clear();
  if (parseInt(req.headers.get('content-length') || '0', 10) > 4000) return reply(req, { error: 'big' }, 413);
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  if (!b || typeof b !== 'object') return reply(req, { error: 'bad' }, 400);
  let uid; try { uid = await authUser(req, env); } catch (e) { return reply(req, { error: 'auth' }, 502); }
  if (!uid || !UUID.test(uid)) return reply(req, { error: 'login' }, 401);

  const maxActs = Math.floor(num(env.WEB_MAX_ACTS, 30)), taskMs = num(env.WEB_TASK_MS, 360000);

  // 전용 계정: 어느 사이트에 계정이 있는지(관리자는 계정이 없는 사이트도 보여 넣게 한다), 관리자가 계정 넣기·지우기.
  // 비밀번호는 Oracle 로 그대로 넘기기만 하고 여기 어디에도 남기지 않는다(로그·표·답에 안 싣는다).
  if (op === 'sites' || op === 'acct_set' || op === 'acct_del' || op === 'acct_create') {
    if (!toolsOn(env) && op !== 'sites') return reply(req, { error: 'off' }, 503);
    let admin = false; try { admin = await isAdmin(env, uid); } catch (e) { admin = false; }
    if (op === 'sites') {
      // Oracle 도구 서버가 안 이어졌을 때: 관리자에게는 줄이 사라지는 대신 "서버 연결 안 됨" 이라고 알린다(off:true). 일반 사용자에게는 예전처럼 빈 목록.
      let pols = null; try { pols = toolsOn(env) ? await sitePolicies(env, uid, true) : null; } catch (e) { pols = null; }
      console.log(JSON.stringify({ web: 'sites', admin: admin ? 1 : 0, on: toolsOn(env) ? 1 : 0, n: pols ? pols.length : -1, cr: pols ? pols.filter((x) => x.create).length : -1 }));   // cr: create 가 켜진 사이트 수(0 이면 Oracle 도구 서버가 아직 옛 코드)
      if (!pols) return reply(req, admin ? { ok: true, admin: true, sites: [], off: true } : { ok: true, admin: false, sites: [] });
      let chk = {};   // 관리자에게만: 저장된 계정이 실제로 로그인되는지(낱말만 오고 비밀번호는 안 온다)
      if (admin && pols.some((p) => p.ready)) {
        try { const c = await callTool(env, 'acct', { op: 'check' }, uid); if (c.ok && c.body && c.body.checks) chk = c.body.checks; } catch (e) { chk = {}; }
        console.log(JSON.stringify({ web: 'acctcheck', checks: Object.keys(chk).map((k) => ({ site: k, st: chk[k].st, ulen: chk[k].ulen, plen: chk[k].plen, ascii: chk[k].ascii ? 1 : 0 })) }));
      }
      return reply(req, { ok: true, admin, sites: pols.filter((p) => admin || p.ready).map((p) => (chk[p.id] ? { ...sitePublic(p), check: String(chk[p.id].st || '') } : sitePublic(p))) });
    }
    if (!admin) return reply(req, { error: 'admin' }, 403);
    const site = typeof b.site === 'string' ? b.site : '';
    if (!SITE_ID.test(site)) return reply(req, { error: 'bad' }, 400);
    if (op === 'acct_create') {   // 계정을 서버가 만든다: 아이디·비밀번호는 이 길 어디에도 오지 않는다
      const c = await callTool(env, 'acct', { op: 'create', site }, uid);
      _resetSites();
      console.log(JSON.stringify({ web: 'acct_create', site, ok: c.ok && c.body && c.body.ok ? 1 : 0, status: c.status || 0, err: c.body && c.body.err || '', why: c.body && c.body.why || '', chk: c.body && c.body.check || '' }));
      if (c.ok && c.body && c.body.ok) return reply(req, { ok: true, check: String(c.body.check || '') });
      if (c.body && c.body.err === 'exists') return reply(req, { ok: false, err: 'exists' });
      return reply(req, { ok: false, err: 'create', why: String(c.body && c.body.why || '') }, 502);
    }
    const r = op === 'acct_set'
      ? (typeof b.user === 'string' && typeof b.pass === 'string' ? await callTool(env, 'acct', { op: 'set', site, user: b.user, pass: b.pass }, uid) : { ok: false, status: 400 })
      : await callTool(env, 'acct', { op: 'del', site }, uid);
    _resetSites();
    console.log(JSON.stringify({ web: op, site, ok: r.ok ? 1 : 0, status: r.status || 0 }));
    return r.ok ? reply(req, { ok: true }) : reply(req, { error: r.status === 400 ? 'bad' : r.status === 404 ? 'no_site' : 'fail' }, r.status === 400 ? 400 : r.status === 404 ? 404 : 502);
  }

  if (op === 'begin') {
    const url = urlOk(b.url);
    if (!url) return reply(req, { ok: false, err: 'bad_url' });
    if (!(await resolvesPublic(new URL(url).hostname, deps))) return reply(req, { ok: false, err: 'blocked_host' });
    const siteId = typeof b.site === 'string' ? b.site : '';
    let acct = null;
    if (siteId) {   // 전용 계정으로 시작: 계정이 있는 사이트이고 시작 주소가 그 사이트 안일 때만
      if (!SITE_ID.test(siteId)) return reply(req, { ok: false, err: 'bad_site' });
      let pols = null; try { pols = await sitePolicies(env, uid, true); } catch (e) { pols = null; }
      acct = pols && pols.find((p) => p.id === siteId && p.ready);
      if (!acct) return reply(req, { ok: false, err: 'acct_off' });
      if (!hostIn(acct, new URL(url).hostname)) return reply(req, { ok: false, err: 'site_host' });
    }
    let hit, admin = false;
    try {
      admin = await isAdmin(env, uid);
      hit = await rest(env, 'rpc/taloric_web_hit', { method: 'POST', body: { p_user: uid, p_user_max: admin ? 100000 : Math.floor(num(env.WEB_USER_DAY, 5)), p_total_max: Math.floor(num(env.WEB_DAY_MAX, 30)) } });
    } catch (e) { return reply(req, { error: 'setup' }, 503); }
    if (!hit || hit.ok !== true) return reply(req, { error: 'limit', reason: hit && hit.reason === 'total' ? 'total' : 'user' }, 429);
    let sessionId;
    try { sessionId = await within(launchBrowser(env, uid, acct ? acct.id : ''), acct ? 80000 : 40000, 'launch'); }
    catch (e) {
      console.log(JSON.stringify({ web: 'launchfail', site: acct ? acct.id : '', msg: String(e && e.message || e).slice(0, 160) }));
      if (/oracle|acquire|502|50\d/i.test(String(e && e.message || ''))) { try { const d = await callTool(env, 'ping', { diag: true }, uid); console.log(JSON.stringify({ web: 'launchdiag', ok: d.ok ? 1 : 0, status: d.status || 0, up: d.body && d.body.up, freeMB: d.body && d.body.freeMB, totalMB: d.body && d.body.totalMB, crash: d.body && d.body.crash || null })); } catch (x) { /* 진단은 없어도 된다 */ } }   // 502 면 서버가 죽었다 켜졌는지(up), 메모리, 마지막 죽은 이유를 로그로 남긴다
      if (acct) {   // 전용 계정: 로그인 못 함(캡차·2단계 인증·틀린 비밀번호)과 꺼짐을 구분해서 알린다
        const m = String(e && e.message || '');
        const why = (/"why":"(captcha|otp|cred|nav|field|click|verify|failed)"/.exec(m) || [])[1] || '';
        if (/acct_login/.test(m)) return reply(req, { ok: false, err: 'acct_login', why });
        if (e && e.acct || /no_acct|no_site|acct_off/.test(m)) return reply(req, { ok: false, err: 'acct_off' });
      }
      return reply(req, { ok: false, err: e && e.status === 429 || /429|limit/i.test(String(e && e.message)) ? 'browser_limit' : 'launch' });
    }
    let conn, out, page, targetId = '';
    try {
      conn = await within(connect(bindingFor(env, uid, sessionId), sessionId), 15000, 'connect');
      const pages = await conn.pages();
      targetId = pages.length ? pages[0].targetId : await conn.newPage();
      page = await Page.attach(conn, targetId);
      await page.init(guardOpts(deps, acct ? { ...acct, admin } : null));
      await page.goto(url, 20000);
      await page.settle();
      out = (await stillOk(page, deps, acct)) ? { ok: true, host: new URL(await page.url()).hostname } : { ok: false, err: 'blocked_host' };
    } catch (e) { out = { ok: false, err: 'nav_fail', msg: String(e && e.message || e).slice(0, 160) }; }
    if (page) page.dispose();
    if (!out.ok) {
      if (conn) await conn.closeBrowser().catch(() => {});
      console.log(JSON.stringify({ web: 'begin', ok: 0, why: out.err, msg: out.msg || '' }));
      return reply(req, { ok: false, err: out.err });
    }
    conn.close();
    console.log(JSON.stringify({ web: 'begin', ok: 1, host: out.host, site: acct ? acct.id : '', day: hit.user_n }));
    return reply(req, { ok: true, host: out.host, ...(acct ? { site: acct.id } : {}), sid: await signTok(env, { s: sessionId, u: uid, n: 0, e: Date.now() + taskMs, t: targetId, ...(acct ? { k: acct.id, a: admin } : {}) }) });
  }

  const tok = await verifyTok(env, b.sid, uid);
  if (!tok) return reply(req, { ok: false, err: 'expired' });

  if (op === 'end') {
    for (let i = 0; i < 3; i++) {   // 한 단계가 아직 돌고 있으면 연결이 겹쳐 실패하니 잠깐 뒤 다시 한다
      try { const c = await within(connect(bindingFor(env, uid, tok.s), tok.s), 8000, 'connect'); await c.closeBrowser(); break; } catch (e) { if (/not found|closed|No session|404/i.test(String(e && e.message))) break; await sleep(1500); }
    }
    console.log(JSON.stringify({ web: 'end', acts: tok.n }));
    return reply(req, { ok: true });
  }

  if (op === 'snap') {
    const r = await withBrowser(env, deps, tok, async (page, conn, site) => {
      if (!(await stillOk(page, deps, site))) return { ok: false, err: 'left_site' };
      const snap = await ev(page, 'window.__tl.snap()');
      return { ok: true, snap, shot: await shot(page) };
    });
    return reply(req, { ...r, ...(r.ok ? { sid: await signTok(env, { ...tok }) } : {}) });
  }

  // act
  const a = cleanAct(b.a);
  if (!a) return reply(req, { ok: false, err: 'bad' });
  if (tok.n >= maxActs) return reply(req, { ok: false, err: 'steps' });
  const confirmed = b.confirm === true;
  const r = await withBrowser(env, deps, tok, async (page, conn, site) => {
    if (a.do === 'goto') {
      if (site && !hostIn(site, new URL(a.url).hostname)) return { ok: false, err: 'blocked_host' };
      if (!(await resolvesPublic(new URL(a.url).hostname, deps))) return { ok: false, err: 'blocked_host' };
      try { await page.goto(a.url, 20000); } catch (e) { return { ok: false, err: 'nav_fail' }; }
      await page.settle();
    } else if (a.do === 'back') {
      try { await page.back(); } catch (e) { return { ok: false, err: 'nav_fail' }; }
      await page.settle();
    } else if (a.do === 'wait') {
      await sleep(1200);
    } else if (a.do === 'scroll') {
      await ev(page, 'window.__tl.scroll(' + JSON.stringify(a.dir) + ')'); await sleep(300);
    } else {
      const p = await ev(page, 'window.__tl.prep(' + JSON.stringify(b.sn) + ',' + JSON.stringify(a.n == null ? null : a.n) + ',' + JSON.stringify({ do: a.do, key: a.key, risk: a.risk }) + ')');
      if (!p || !p.ok) return { ok: false, err: (p && p.err) || 'bad' };
      if (p.why && site && !site.admin) return { ok: false, err: 'acct_readonly', why: p.why, noStep: true };   // 공유 계정: 돈·삭제·전송으로 보이는 동작은 허용 카드도 없이 거절
      if (p.why && !confirmed) {
        await ev(page, 'window.__tl.mark()');
        const s = await shot(page);
        await ev(page, 'window.__tl.unmark()').catch(() => {});
        const what = a.do === 'key' ? a.key + ' 키' : '「' + (p.label || '이 칸') + '」 누르기';
        return { ok: false, err: 'confirm', why: p.why, what, shot: s, noStep: true };
      }
      if (a.do === 'click') {
        await ev(page, 'window.__tl.sameTab()');
        if (p.hit && typeof p.x === 'number') await page.click(p.x, p.y); else await ev(page, 'window.__tl.click()');
      } else if (a.do === 'type') {
        if (cardLike(a.text)) return { ok: false, err: 'secret' };
        if (p.sel) { if (!(await ev(page, 'window.__tl.choose(' + JSON.stringify(a.text) + ')'))) return { ok: false, err: 'no_option' }; }
        else {
          await ev(page, 'window.__tl.focusSel()');
          if (a.text) await page.type(a.text); else await page.press('Backspace');
        }
      } else if (a.do === 'key') {
        await ev(page, 'window.__tl.focusEl()');
        await page.press(a.key);
      }
      await page.settle();
      if (!(await stillOk(page, deps, site))) return { ok: false, err: 'left_site' };
      return { ok: true, did: a.do, t: p.label || '' };
    }
    if (!(await stillOk(page, deps, site))) return { ok: false, err: 'left_site' };
    return { ok: true, did: a.do };
  });
  const keep = r.noStep ? tok.n : tok.n + 1;
  delete r.noStep;
  console.log(JSON.stringify({ web: 'act', do: a.do, ok: r.ok ? 1 : 0, err: r.err || '', msg: r.msg || '' }));
  const sid = r.err === 'gone' || r.err === 'left_site' ? undefined : await signTok(env, { s: tok.s, u: uid, n: keep, e: tok.e, t: tok.t, k: tok.k, a: tok.a });
  delete r.msg;
  return reply(req, { ...r, ...(sid ? { sid } : {}) });
}
