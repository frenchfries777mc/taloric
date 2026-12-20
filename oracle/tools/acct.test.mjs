// 실행: node oracle/tools/acct.test.mjs   (cd oracle/tools && npm ci 한 뒤)
// 전용 계정: 금고(암호화·권한·못 읽는 경우), 사이트 레시피 검사, acct 도구(비밀번호를 돌려주지 않는다),
// 진짜 크롬으로 로그인 흐름(성공·틀린 비밀번호·캡차·열리지 않는 주소)과 browser 도구의 ?site= 세션(로그인된 채로 Worker 가 이어 붙는다, 실패하면 세션을 만들지 않는다),
// 코드 실행 샌드박스가 금고 폴더와 서버 환경변수를 못 보는지.
import assert from 'node:assert';
import http from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket as WS } from 'ws';
import { createHub, deriveToken } from './server.js';
import { makeVault, credOk } from './vault.js';
import { SITES, checkRecipe, hostIn, publicPolicy } from './sites/index.js';
import { loginWith } from './acct-login.js';
import { acquire, connect, Page } from '../../worker/knowledge/cdp.js';
import { oracleBrowser } from '../../worker/knowledge/oracletool.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'k'.repeat(40), TOKEN = deriveToken(BASE), U1 = 'a'.repeat(32);
const work = mkdtempSync(join(tmpdir(), 'tl-acct-test-'));

// ── 금고 ──
{
  const f = join(work, 'v', 'accounts.json');
  const v = makeVault(f, BASE);
  ok(v.usable && !v.has('ff777') && v.get('ff777') === null, '처음엔 비어 있다');
  v.set('ff777', 'taloric', 'pw-Secret!123');
  ok(v.has('ff777'), '넣으면 있다');
  eq(v.get('ff777'), { user: 'taloric', pass: 'pw-Secret!123' }, '읽으면 그대로');
  const raw = readFileSync(f, 'utf8');
  ok(!raw.includes('pw-Secret!123') && !raw.includes('taloric'), '파일 안에 비밀번호도 아이디도 그대로 없다(암호화)');
  eq(statSync(f).mode & 0o777, 0o600, '파일은 0600');
  eq(statSync(join(work, 'v')).mode & 0o777, 0o700, '폴더는 0700');
  ok(!makeVault(f, 'z'.repeat(40)).has('ff777'), '다른 열쇠로는 못 연다(없는 것으로 본다)');
  // 한 사이트의 암호문을 다른 사이트 이름으로 옮겨도 안 열린다
  const j = JSON.parse(raw); j.items.other = j.items.ff777; writeFileSync(f, JSON.stringify(j));
  ok(!v.has('other') && v.has('ff777'), '이름이 붙어 있어서 옮겨 붙인 암호문은 안 열린다');
  for (const bad of [['', 'x'], ['x', ''], ['a\nb', 'x'], ['x', 'a\u0000'], ['x'.repeat(201), 'x'], [5, 'x']]) { let e = ''; try { v.set('ff777', bad[0], bad[1]); } catch (x) { e = String(x.status); } eq(e, '400', '모양이 틀린 값 거절: ' + JSON.stringify(bad[0]).slice(0, 12)); }
  let e2 = ''; try { v.set('Bad Name', 'a', 'b'); } catch (x) { e2 = String(x.status); } eq(e2, '400', '사이트 이름 모양 검사');
  ok(v.del('ff777') && !v.has('ff777') && !v.del('ff777'), '지우면 없다');
  ok(!makeVault(f, 'short').usable, '열쇠가 너무 짧으면 쓰지 않는다');
  let e3 = ''; try { makeVault(f, 'short').set('ff777', 'a', 'b'); } catch (x) { e3 = String(x.status); } eq(e3, '503', '쓰지 않는 금고에는 못 넣는다');
  ok(credOk('abc') && !credOk('') && !credOk('a\tb'), 'credOk');
}

// ── 레시피 ──
eq(checkRecipe(SITES.ff777), '', 'FF777 레시피가 규칙에 맞는다');
ok(hostIn(SITES.ff777, 'frenchfries777.com') && hostIn(SITES.ff777, 'games.frenchfries777.com') && !hostIn(SITES.ff777, 'evilfrenchfries777.com') && !hostIn(SITES.ff777, 'frenchfries777.com.evil.test'), '이름 판정은 끝이 같을 때만(점 경계)');
for (const [k, mut] of [['id', { id: 'X' }], ['hosts', { hosts: [] }], ['url', { start: 'http://frenchfries777.com/' }], ['url 밖', { login: { ...SITES.ff777.login, url: 'https://other.test/' } }], ['steps', { login: { ...SITES.ff777.login, steps: [{ click: 'b' }] } }], ['ok', { login: { ...SITES.ff777.login, ok: {} } }], ['regex', { deny: ['('] }]]) ok(checkRecipe({ ...SITES.ff777, ...mut }) !== '', '틀린 레시피를 걸러낸다: ' + k);
{ const p = publicPolicy(SITES.ff777); ok(!JSON.stringify(p).includes('steps') && !('login' in p), 'Worker 에 가는 규칙에는 로그인 순서가 없다'); }

// ── acct 도구 ──
const accFile = join(work, 'acct', 'accounts.json');
const vault = makeVault(accFile, BASE);
const acct = (await import('./tools/acct.js')).default({}, { vault });
const hub = createHub({ token: TOKEN, tools: [acct] });
await new Promise((r) => hub.server.listen(0, '127.0.0.1', r));
const HP = hub.server.address().port;
const call = (body, { token = TOKEN, user = U1 } = {}) => new Promise((res, rej) => {
  const h = { 'content-type': 'application/json' }; if (token) h.authorization = 'Bearer ' + token; if (user) h['x-tool-user'] = user;
  const q = http.request({ host: '127.0.0.1', port: HP, method: 'POST', path: '/t/acct/', headers: h }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { /* 아님 */ } res({ status: r.statusCode, j, raw: d }); }); });
  q.on('error', rej); q.end(JSON.stringify(body));
});
{
  eq((await call({ op: 'list' }, { token: '' })).status, 401, '비밀 값 없으면 401');
  let r = await call({ op: 'list' });
  ok(r.status === 200 && r.j.sites.length === Object.keys(SITES).length && r.j.sites[0].id === 'ff777' && r.j.sites[0].ready === false && r.j.vault === true, '목록: 계정이 아직 없다');
  eq((await call({ op: 'set', site: 'nope', user: 'a', pass: 'b' })).status, 404, '없는 사이트');
  eq((await call({ op: 'set', site: 'ff777', user: 'a', pass: '' })).status, 400, '빈 비밀번호');
  eq((await call({ op: 'set', site: 'ff777', user: 'taloric', pass: 'Top-Secret-777' })).j, { ok: true }, '넣기');
  r = await call({ op: 'list' });
  ok(r.j.sites[0].ready === true && !r.raw.includes('Top-Secret-777') && !r.raw.includes('taloric'), '목록은 있다는 것만 알려 주고 아이디·비밀번호는 없다');
  const rs = await call({ op: 'set', site: 'ff777', user: 'taloric', pass: 'Top-Secret-777' });
  ok(!rs.raw.includes('Top-Secret-777'), '넣기 답에도 없다');
  eq((await call({ op: 'del', site: 'ff777' })).j.had, true, '지우기'); ok((await call({ op: 'list' })).j.sites[0].ready === false, '지운 뒤엔 없다');
  eq((await call({ op: 'zzz', site: 'ff777' })).status, 400, '모르는 일');
  const off = createHub({ token: TOKEN, tools: [(await import('./tools/acct.js')).default({}, { vault: makeVault(join(work, 'x.json'), '') })] });
  await new Promise((r2) => off.server.listen(0, '127.0.0.1', r2));
  const rr = await new Promise((res) => { const q = http.request({ host: '127.0.0.1', port: off.server.address().port, method: 'POST', path: '/t/acct/', headers: { authorization: 'Bearer ' + TOKEN, 'x-tool-user': U1 } }, (x) => { let d = ''; x.on('data', (c) => d += c); x.on('end', () => res({ status: x.statusCode })); }); q.end(JSON.stringify({ op: 'set', site: 'ff777', user: 'a', pass: 'b' })); });
  eq(rr.status, 503, '열쇠가 없으면 넣을 수 없다(503)'); await off.close();
}

// ── 진짜 크롬 ──
const findChrome = () => {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  try { const p = createRequire(import.meta.url)('playwright').chromium.executablePath(); if (existsSync(p)) return p; } catch (e) { /* 없음 */ }
  for (const base of [process.env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers'].filter(Boolean)) { try { for (const d of readdirSync(base).filter((x) => /^chromium-\d+$/.test(x))) { const p = base + '/' + d + '/chrome-linux64/chrome'; if (existsSync(p)) return p; } } catch (e) { /* 없음 */ } }
  return '';
};
const chrome = findChrome();
// 시험용 로그인 화면: 아이디 칸·비밀번호 칸·단추. 비밀번호가 pw-ok 일 때만 제목이 in:<아이디> 가 된다.
const LOGIN_HTML = '<!doctype html><title>login</title><form id=f><input name=u><input name=p type=password><button type=submit>go</button></form>'
  + '<script>f.onsubmit=function(e){e.preventDefault();document.title=(f.p.value==="pw-ok")?"in:"+f.u.value:"bad"}</script>';
const CAPTCHA_HTML = LOGIN_HTML + '<iframe src="about:blank#captcha"></iframe>';
const mkRecipe = (url) => ({ id: 'testsite', label: '시험', hosts: ['frenchfries777.com'], start: 'https://frenchfries777.com/', login: { url, steps: [{ fill: 'input[name=u]', as: 'user' }, { fill: 'input[name=p]', as: 'pass' }, { click: 'button[type=submit]' }], ok: { eval: 'document.title.indexOf("in:")===0' } }, deny: [], readPost: [] });

if (!chrome) console.log('acct: 크롬이 없어 로그인 시험은 건너뜀');
else {
  const { chromium } = await import('playwright-core');
  const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html; charset=utf-8'); s.end(q.url.startsWith('/captcha') ? CAPTCHA_HTML : LOGIN_HTML); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const LURL = 'http://127.0.0.1:' + srv.address().port + '/login', CURL = 'http://127.0.0.1:' + srv.address().port + '/captcha';
  const br = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const login = async (url, pass, ms = 3000, extra) => { const pg = await br.newPage(); try { return await loginWith(pg, { ...mkRecipe(url), ...(extra || {}) }, { user: 'alice', pass }, { timeout: ms }); } finally { await pg.close(); } };
  eq(await login(LURL, 'pw-ok'), { ok: true }, '로그인 성공');
  eq(await login(LURL, 'wrong', 1500), { ok: false, why: 'verify' }, '틀린 비밀번호는 verify(사이트가 준 글은 안 담는다)');
  eq(await login(CURL, 'pw-ok', 2000), { ok: false, why: 'captcha' }, '캡차가 보이면 captcha');
  eq(await login('http://127.0.0.1:1/x', 'pw-ok', 1500), { ok: false, why: 'nav' }, '열리지 않으면 nav');
  eq(await login(LURL, 'pw-ok', 1500, { login: { ...mkRecipe(LURL).login, otp: 'input[name=u]', ok: { eval: 'false' } } }), { ok: false, why: 'otp' }, '2단계 인증 칸이 보이면 otp');
  eq(await login(LURL, 'wrong', 1500, { login: { ...mkRecipe(LURL).login, bad: 'document.title==="bad"' } }), { ok: false, why: 'cred' }, '틀린 비밀번호를 사이트가 알리면 cred 로 바로(기다리지 않고)');
  eq(await login(LURL, 'pw-ok', 1500, { login: { ...mkRecipe(LURL).login, bad: 'document.title==="bad"' } }), { ok: true }, 'bad 칸이 있어도 맞으면 성공');
  await br.close();

  // browser 도구: ?site=
  const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(LOGIN_HTML);
  const bt = (await import('./tools/browser.js')).default;
  const sites = { testsite: mkRecipe(dataUrl) };
  const tvault = makeVault(join(work, 'bt', 'a.json'), BASE);
  const stateDir = join(work, 'state');
  const tool = await bt({ CHROME_PATH: chrome, TOOLS_CHROME_ARGS: '--no-sandbox', TOOLS_BROWSER_MIN_KEEP: '500', TOOLS_BROWSER_MAX: '3', TOOLS_STATE_DIR: stateDir, TOOLS_ACCT_LOGIN_MS: '5000' }, { sites, vault: tvault });
  const hub2 = createHub({ token: TOKEN, tools: [tool] });
  await new Promise((r) => hub2.server.listen(0, '127.0.0.1', r));
  const P2 = hub2.server.address().port;
  const realFetch = globalThis.fetch; let lastBody = '';
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.host !== 'tools.test') return realFetch(url, init);
    const h = Object.fromEntries(new Headers(init.headers).entries());
    if (h.upgrade) {
      const ws = new WS('ws://127.0.0.1:' + P2 + u.pathname + u.search, { headers: { authorization: h.authorization, 'x-tool-user': h['x-tool-user'] }, perMessageDeflate: false });
      const st = await new Promise((res) => { ws.once('open', () => res(101)); ws.once('unexpected-response', (rq, rs) => res(rs.statusCode)); ws.once('error', () => res(0)); });
      if (st !== 101) return new Response('no', { status: st || 502 });
      return Object.assign(new Response(null, { status: 200 }), { webSocket: { accept() {}, send: (d) => ws.send(d), close: () => ws.close(), addEventListener: (t, f) => ws.on(t, (d, bin) => f(t === 'message' ? { data: bin === false ? d.toString() : d } : {})) } });
    }
    const r = await realFetch('http://127.0.0.1:' + P2 + u.pathname + u.search, { ...init, headers: h });
    const t = await r.text(); lastBody = t; return new Response(t, { status: r.status });
  };
  const WENV = { ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: BASE };
  const b1 = oracleBrowser(WENV, 'user-one');
  const fail = async (site) => acquire(b1, 60000, site).then((x) => ({ x }), (e) => ({ e }));

  let r = await fail('testsite'); ok(r.e && /409/.test(r.e.message) && /no_acct/.test(r.e.message), '계정이 없으면 409 no_acct: ' + (r.e && r.e.message));
  r = await fail('nope'); ok(r.e && /404/.test(r.e.message), '모르는 사이트는 404: ' + (r.e && r.e.message));
  tvault.set('testsite', 'alice', 'pw-bad');
  r = await fail('testsite');
  ok(r.e && r.e.status === 424 && /acct_login/.test(r.e.message) && /"why":"verify"/.test(r.e.message) && !r.e.message.includes('pw-bad') && !r.e.message.includes('alice'), '틀린 비밀번호면 424 acct_login 이고 답에 비밀번호가 없다: ' + (r.e && r.e.message));
  eq(tool.sessions.size, 0, '로그인 못 한 세션은 남기지 않는다(크롬도 닫힌다)');
  tvault.set('testsite', 'alice', 'pw-ok');
  const sid = await acquire(b1, 2000, 'testsite');
  ok(/^o_[0-9a-f]{24}$/.test(sid) && !lastBody.includes('pw-ok'), '로그인된 세션을 받는다(답에 비밀번호 없음)');
  eq(tool.sessions.size, 1, '세션 하나');
  const conn = await connect(b1, sid);
  const pages = await conn.pages();
  const page = await Page.attach(conn, pages[0].targetId);
  await page.init({ view: { width: 800, height: 600, deviceScaleFactor: 1 } });
  eq(await page.eval('document.title'), 'in:alice', 'Worker 가 이어 붙으면 이미 로그인된 화면이다');
  // 크롬 세션 폴더는 상태 폴더 밑에 있다(코드 실행 샌드박스가 덮어서 못 보게)
  ok(existsSync(join(stateDir, 'chrome')) && readdirSync(join(stateDir, 'chrome')).some((x) => x.startsWith('tl-chrome-')), '크롬 세션 폴더는 상태 폴더 밑에 있다');
  page.dispose(); conn.close();
  const c2 = await connect(b1, sid); await c2.closeBrowser(); await sleep(400);
  eq(tool.sessions.size, 0, 'Browser.close 로 정리');
  // 일반 세션(site 없음)은 그대로 로그인 없이
  const sid2 = await acquire(b1, 1000);
  const c3 = await connect(b1, sid2); const p3 = await Page.attach(c3, (await c3.pages())[0].targetId); await p3.init({});
  ok(!/^in:/.test(String(await p3.eval('document.title'))), 'site 가 없으면 로그인 없는 새 브라우저');
  await c3.closeBrowser(); await sleep(300);

  // 코드 실행 샌드박스: 서버 환경변수·금고 폴더·크롬 세션 폴더를 못 본다
  mkdirSync(join(stateDir, 'chrome'), { recursive: true }); writeFileSync(join(stateDir, 'accounts.json'), 'SECRET-IN-STATE');
  const runTool = (await import('./tools/run.js')).default({ TOOLS_RUN_WALL_MS: '4000', TOOLS_STATE_DIR: stateDir });
  const hub3 = createHub({ token: TOKEN, tools: [runTool] });
  await new Promise((r2) => hub3.server.listen(0, '127.0.0.1', r2));
  const run = (lang, code) => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port: hub3.server.address().port, method: 'POST', path: '/t/run/', headers: { authorization: 'Bearer ' + TOKEN, 'x-tool-user': 'c'.repeat(32), 'content-type': 'application/json' } }, (x) => { let d = ''; x.on('data', (c) => d += c); x.on('end', () => res(JSON.parse(d))); }); q.on('error', rej); q.end(JSON.stringify({ lang, code })); });
  process.env.ORACLE_TOKEN_TEST_LEAK = 'LEAKME-' + BASE;
  let o = await run('python', 'import os,sys\nprint("state:", os.listdir(%s))\nprint("pids:", len([x for x in os.listdir("/proc") if x.isdigit()]))\ntry:\n  print(open("/proc/%d/environ").read()[:50])\nexcept Exception as e:\n  print("noenv")'.replace('%s', JSON.stringify(stateDir)).replace('%d', String(process.pid)));
  ok(o.ok, '코드는 돈다: ' + JSON.stringify(o).slice(0, 200));
  ok(/state: \[\]/.test(o.out) && !/SECRET-IN-STATE/.test(o.out), '금고·크롬 세션 폴더는 코드 안에서 비어 보인다: ' + o.out);
  ok(/noenv/.test(o.out) && !/LEAKME/.test(o.out), '서버 프로세스의 환경변수는 읽히지 않는다: ' + o.out);
  const pids = Number((/pids: (\d+)/.exec(o.out) || [])[1]); ok(pids > 0 && pids < 10, '서버의 다른 프로세스는 안 보인다(pid ' + pids + '개)');
  eq(readFileSync(join(stateDir, 'accounts.json'), 'utf8'), 'SECRET-IN-STATE', '밖의 진짜 폴더는 그대로');
  await hub3.close(); await hub2.close(); srv.close(); globalThis.fetch = realFetch;
  ok(tool.sessions.size === 0, '정리');
}

// 브라우저 없이 로그인 확인(check-login.js): 아이디 뒤 이름을 차례로, 맞으면 ok, 다 400 이면 프로필에 그 아이디가 있는지로 bad_pw/no_user
{
  const { checkLogin, localPart } = await import('./check-login.js');
  eq(localPart(' Frenchfries777mc! '), 'frenchfries777mc', '아이디는 소문자·숫자·밑줄만 남긴다(사이트 로그인 창과 같다)');
  const R = SITES.ff777, calls = [];
  const mk = ({ okEmail, profile, status }) => async (url, init) => {
    calls.push([url, init && init.body ? JSON.parse(init.body) : null]);
    const mkr = (st, body) => ({ status: st, json: async () => body });
    if (/\/auth\/v1\/token/.test(url)) { const b = JSON.parse(init.body); return b.email === okEmail && b.password === 'pw-ok' ? mkr(200, {}) : mkr(status || 400, {}); }
    return mkr(200, profile ? [{ id: 'x' }] : []);
  };
  eq(await checkLogin(R, { user: 'Alice', pass: 'pw-ok' }, mk({ okEmail: 'alice@frenchfries777.com' })), 'ok', '첫 이름으로 맞으면 ok');
  eq(calls[0][1], { email: 'alice@frenchfries777.com', password: 'pw-ok' }, '보내는 값: 소문자 아이디@이름 과 비밀번호 그대로');
  eq(await checkLogin(R, { user: 'alice', pass: 'pw-ok' }, mk({ okEmail: 'alice@dumbduck.local' })), 'ok', '예전 이름으로도 맞으면 ok');
  eq(await checkLogin(R, { user: 'alice', pass: 'nope' }, mk({ okEmail: 'x', profile: true })), 'bad_pw', '아이디는 있고 비밀번호가 틀리면 bad_pw');
  eq(await checkLogin(R, { user: 'alice', pass: 'nope' }, mk({ okEmail: 'x', profile: false })), 'no_user', '아이디가 없으면 no_user');
  eq(await checkLogin(R, { user: 'alice', pass: 'nope' }, mk({ okEmail: 'x', status: 429 })), 'unknown', '횟수 제한이면 unknown');
  eq(await checkLogin(R, { user: 'alice', pass: 'nope' }, async () => { throw new Error('net'); }), 'unknown', '접속 실패면 unknown');
  eq(await checkLogin({ ...R, check: undefined }, { user: 'a', pass: 'b' }), 'unknown', '확인 값이 없는 사이트는 unknown');
}

// 서버가 계정 만들기(createAccount): 가입 → 프로필 한 줄, 아이디는 3~16자 소문자·숫자, 비밀번호는 영문+숫자 24자, 실패 이유는 낱말
{
  const { createAccount } = await import('./check-login.js');
  const R = SITES.ff777; ok(R.create && publicPolicy(R).create === true, '레시피에 create 가 있고 Worker 에 알린다');
  const seq = (n0) => (n) => Uint8Array.from({ length: n }, (_, i) => (n0 + i * 7) % 256);
  const calls = [];
  const fx = (o = {}) => async (url, init) => { calls.push([url, init]); const mkr = (st, body) => ({ status: st, json: async () => body });
    if (/\/auth\/v1\/signup/.test(url)) return o.signup || mkr(200, { access_token: 'tok', user: { id: 'u1' } });
    return o.profile || mkr(201, {}); };
  const m = await createAccount(R, { fetchFn: fx(), bytes: seq(3) });
  ok(m.ok && /^tlc[a-z0-9]{10}$/.test(m.user) && m.user.length <= 16 && /^[A-Za-z0-9]{24}$/.test(m.pass) && /[a-z]/i.test(m.pass) && /\d/.test(m.pass), '아이디·비밀번호 모양이 가입 창 규칙에 맞는다');
  const sb = JSON.parse(calls[0][1].body); eq(sb, { email: m.user + '@frenchfries777.com', password: m.pass }, '가입에 보낸 값');
  const pb = JSON.parse(calls[1][1].body); eq(pb, { id: 'u1', username: m.user, display_name: 'Taloric' }, '프로필 한 줄');
  ok(calls[1][1].headers.Authorization === 'Bearer tok', '프로필은 방금 가입한 계정의 토큰으로 넣는다');
  eq((await createAccount(R, { fetchFn: fx({ signup: { status: 200, json: async () => ({ user: { id: 'u' } }) } }), bytes: seq(5) })).why, 'confirm', '메일 확인이 켜져 있으면 confirm');
  eq((await createAccount(R, { fetchFn: fx({ signup: { status: 422, json: async () => ({ msg: 'User already registered' }) } }), bytes: seq(5) })).why, 'taken', '이미 있으면 taken');
  eq((await createAccount(R, { fetchFn: fx({ profile: { status: 400, json: async () => ({}) } }), bytes: seq(5) })).why, 'profile', '프로필이 안 들어가면 profile');
  eq((await createAccount(R, { fetchFn: async () => { throw new Error('net'); }, bytes: seq(5) })).why, 'net', '접속 실패면 net');
  eq((await createAccount({ ...R, create: undefined })).why, 'fail', 'create 가 없는 사이트는 못 만든다');
}
await hub.close();
try { rmSync(work, { recursive: true, force: true }); } catch (e) { /* 무시 */ }
console.log('acct: ' + n + ' checks ok');
process.exit(0);
