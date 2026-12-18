// 실행: node worker/knowledge/webrun.test.mjs   (서버 브라우저: 주소·사설 주소 거르기, 서명된 표, 동작 검사, /web 길의 한도·위험 승인·비밀 칸·허용 밖 이동·단계 수.
// Cloudflare 브라우저(바인딩 BROWSER)는 가짜 바인딩이다. Playwright 가 있으면 그 크롬을 진짜 CDP 로 붙여 실제 화면 읽기·클릭·입력·요청 가로채기와 js/browse.js 의 한 번의 일까지 끝에서 끝으로 돈다. openssl 도 필요하다.)
import assert from 'node:assert';
import https from 'node:https';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { webApi, isPrivateIp, publicHost, urlOk, resolvesPublic, signTok, verifyTok, cleanAct, cardLike, _resetSites } from './webrun.js';
import { PAGE_JS } from './webpage.js';
import { toolsBase } from './oracletool.js';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);

const T0 = 'target-abcdefgh';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const UID = '11111111-2222-4333-8444-555555555555', UID2 = '99999999-2222-4333-8444-555555555555';
const ENV = { BROWSER: { fetch: async () => new Response('nope', { status: 404 }) }, SUPABASE_SERVICE_KEY: 'k'.repeat(48), WEB_MAX_ACTS: '40' };

// ── 사설 주소 ──
for (const ip of ['10.0.0.1', '127.0.0.1', '192.168.1.5', '172.16.0.1', '172.31.255.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '192.0.0.1', '192.0.2.5', '198.51.100.7', '203.0.113.9', '198.18.0.1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '[::1]', '300.1.1.1', 'weird', '']) ok(isPrivateIp(ip), '사설 주소로 본다: ' + ip);
for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700:4700::1111', '151.101.1.1', '192.0.43.8', '192.0.78.24', '192.0.66.1', '203.0.78.5', '198.51.45.1']) ok(!isPrivateIp(ip), '공개 주소: ' + ip);
// ── 호스트·주소 ──
for (const h of ['localhost', '127.0.0.1', '2130706433', '0x7f000001', '10.0.0.1', 'a', 'intranet', 'foo.local', 'foo.internal', 'x.localhost', 'a.lan', 'a..com', '-a.com', 'a-.com', '[::1]', 'a.com:80', 'metadata.google.internal', '1.2.3.4', 'foo.123', 'a b.com', 'a_b.com', '', 'x'.repeat(260) + '.com', 'home.arpa']) ok(!publicHost(h), '공개 이름이 아니다: ' + h);
for (const h of ['www.coupang.com', 'a.co.kr', 'xn--bj0bj06e.kr', 'shop.example.com', 'A.COM.']) ok(publicHost(h), '공개 이름: ' + h);
eq(urlOk('https://www.coupang.com/np/search?q=a%20b'), 'https://www.coupang.com/np/search?q=a%20b');
for (const u of ['http://a.com', 'https://127.0.0.1/', 'https://localhost/', 'https://a.com:8443/', 'https://u:p@a.com/', 'https://a.com\n/x', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://a.com', '//a.com', 'https://[::1]/', 'https://2130706433/', 'https://169.254.169.254/latest', 'https://metadata.google.internal/', 'https://' + 'a'.repeat(600) + '.com', 'https:///x', '']) eq(urlOk(u), '', '막는 주소: ' + u.slice(0, 40));
ok(urlOk('https://a.com:443/x') === 'https://a.com/x', '443 포트는 통과');
// ── 이름 풀기(DoH) ──
{
  const calls = []; const res = (h, t) => { calls.push(h + t); if (h === 'rebind.test-a.com') return t === 'A' ? ['93.184.216.34', '10.0.0.8'] : []; if (h === 'v6.test-a.com') return t === 'A' ? ['93.184.216.34'] : ['fd00::1']; if (h === 'none.test-a.com') return []; if (h === 'boom.test-a.com') throw new Error('doh'); return t === 'A' ? ['93.184.216.34'] : []; };
  ok(await resolvesPublic('good.test-a.com', { resolve: res }), '공개 주소로 풀리면 통과');
  ok(!(await resolvesPublic('rebind.test-a.com', { resolve: res })), '하나라도 사설이면 막는다');
  ok(!(await resolvesPublic('v6.test-a.com', { resolve: res })), 'IPv6 사설도 막는다');
  ok(!(await resolvesPublic('none.test-a.com', { resolve: res })), '주소가 없으면 막는다');
  ok(!(await resolvesPublic('boom.test-a.com', { resolve: res })), '풀지 못하면 막는다');
  ok(!(await resolvesPublic('10.0.0.1', { resolve: res })) && !(await resolvesPublic('localhost', { resolve: res })), 'IP·localhost 는 풀어 보지도 않고 막는다');
  const before = calls.length; await resolvesPublic('good.test-a.com', { resolve: res }); ok(calls.length === before, '결과는 잠시 기억한다');
}
// ── 표(sid) ──
{
  const t = await signTok(ENV, { s: 'sess-abcdefgh', u: UID, n: 3, e: Date.now() + 60000, t: T0 });
  eq((await verifyTok(ENV, t, UID)).n, 3, '서명한 표는 읽힌다');
  ok(!(await verifyTok(ENV, t, UID2)), '다른 사람은 못 쓴다');
  ok(!(await verifyTok(ENV, t.slice(0, -2) + 'AA', UID)), '서명이 틀리면 거절');
  const [body, sig] = t.split('.'); const forged = Buffer.from(JSON.stringify({ s: 'sess-abcdefgh', u: UID, n: 0, e: Date.now() + 60000, t: T0 })).toString('base64url');
  ok(!(await verifyTok(ENV, forged + '.' + sig, UID)), '내용을 바꾸면 서명이 안 맞는다');
  ok(!(await verifyTok(ENV, await signTok(ENV, { s: 'sess-abcdefgh', u: UID, n: 0, e: Date.now() - 1, t: T0 }), UID)), '시간이 지나면 거절');
  ok(!(await verifyTok({ ...ENV, SUPABASE_SERVICE_KEY: 'z'.repeat(48) }, t, UID)), '다른 비밀 값이면 거절');
  ok(!(await verifyTok(ENV, '', UID)) && !(await verifyTok(ENV, 'x.y', UID)) && !(await verifyTok(ENV, null, UID)), '이상한 표');
  let threw = false; try { await signTok({ BROWSER: {} }, { s: 'a', u: UID, n: 0, e: 1, t: T0 }); } catch (e) { threw = true; } ok(threw, '비밀 값이 없으면 표를 만들지 못한다');
}
// ── 동작 검사 ──
eq(cleanAct({ do: 'click', n: 3 }), { do: 'click', risk: false, n: 3 });
ok(cleanAct({ do: 'click', n: -1 }) === null && cleanAct({ do: 'click', n: 1.5 }) === null && cleanAct({ do: 'click' }) === null && cleanAct({ do: 'click', n: 999 }) === null, '번호 검사');
ok(cleanAct({ do: 'type', n: 1, text: 'a'.repeat(900) }).text.length === 500 && cleanAct({ do: 'type', n: 1 }) === null, '입력 글은 500자까지');
ok(cleanAct({ do: 'key', key: 'Delete' }) === null && cleanAct({ do: 'key', key: 'Enter' }).key === 'Enter', '키 목록');
ok(cleanAct({ do: 'goto', url: 'http://a.com' }) === null && cleanAct({ do: 'goto', url: 'https://127.0.0.1/' }) === null && cleanAct({ do: 'goto', url: 'https://a.com/x' }).url === 'https://a.com/x', '이동 주소 검사');
ok(cleanAct({ do: 'eval', code: 'x' }) === null && cleanAct(null) === null && cleanAct('click') === null, '모르는 동작');
ok(cleanAct({ do: 'scroll', dir: 'weird' }).dir === 'down' && cleanAct({ do: 'back' }) && cleanAct({ do: 'wait' }), '스크롤·뒤로·기다리기');
ok(cardLike('4111 1111 1111 1111') && cardLike('카드 4111-1111-1111-1111 입니다') && !cardLike('주문번호 1234567890123') && !cardLike('생수 2리터'), '카드번호처럼 보이는 글');
ok(!/`|\$\{/.test(PAGE_JS.replace(/^[\s\S]*$/, (x) => x)), '페이지 코드에 템플릿을 깨는 글자가 없다');

// ── /web 길의 한도·권한 (가짜 브라우저) ──
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } });
const post = (op, body, env, deps, headers) => webApi(new Request('https://w.test/web/' + op, { method: 'POST', headers: { 'content-type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body) }), env, ['web', op], deps).then(async (r) => ({ status: r.status, j: await r.json() }));
{
  let hitArg = null, hitRes = { ok: true, user_n: 1, total_n: 1 }, launched = 0;
  const dead = { fetch: async (url, init) => { if (init && init.method === 'POST') { launched++; return new Response(JSON.stringify({ sessionId: 'sess-fake-0001' }), { status: 200 }); } return new Response('not found', { status: 404 }); } };   // 열기는 되지만 이어 붙을 수는 없는 가짜 바인딩
  const mk = (extra) => ({ reply, authUser: async () => UID, isAdmin: async () => false, rest: async (e, p, init) => { hitArg = init.body; return hitRes; }, resolve: (h, t) => (t === 'A' ? ['93.184.216.34'] : []), ...(extra || {}) });
  const ENVD = { ...ENV, BROWSER: dead };
  eq((await post('begin', {}, { ...ENV, BROWSER: undefined }, mk())).status, 503, '바인딩이 없으면 꺼짐');
  eq((await post('begin', {}, { ...ENV, WEB: 'off' }, mk())).status, 503, 'WEB=off 로 끈다');
  eq((await post('nope', {}, ENV, mk())).status, 404, '모르는 길');
  eq((await post('begin', { url: 'https://a-ok.com/' }, ENV, mk({ authUser: async () => null }))).status, 401, '로그인 없으면 거절');
  eq((await post('begin', { url: 'http://a-ok.com/' }, ENV, mk())).j, { ok: false, err: 'bad_url' }, 'http 거절');
  eq((await post('begin', { url: 'https://127.0.0.1/' }, ENV, mk())).j.err, 'bad_url', 'IP 거절');
  eq((await post('begin', { url: 'https://priv-x.com/' }, ENV, mk({ resolve: (h, t) => (t === 'A' ? ['10.1.2.3'] : []) }))).j.err, 'blocked_host', '사설로 풀리는 이름 거절');
  ok(launched === 0 && hitArg === null, '거절된 요청은 한도도 브라우저도 쓰지 않는다');
  hitRes = { ok: false, reason: 'user' };
  const lim = await post('begin', { url: 'https://a-ok.com/' }, ENVD, mk());
  ok(lim.status === 429 && lim.j.error === 'limit' && lim.j.reason === 'user' && launched === 0, '하루 한도가 차면 429, 브라우저를 열지 않는다');
  hitRes = { ok: false, reason: 'total' };
  eq((await post('begin', { url: 'https://a-ok.com/' }, ENV, mk())).j.reason, 'total', '전체 한도');
  hitRes = { ok: true, user_n: 1, total_n: 1 };
  await post('begin', { url: 'https://a-ok.com/' }, { ...ENVD, WEB_USER_DAY: '9', WEB_DAY_MAX: '77' }, mk());
  ok(hitArg.p_user === UID && hitArg.p_user_max === 9 && hitArg.p_total_max === 77, '한도 변수');
  await post('begin', { url: 'https://a-ok.com/' }, ENV, mk({ isAdmin: async () => true }));
  ok(hitArg.p_user_max >= 100000, '관리자는 사람 한도에서 빠진다');
  eq((await post('begin', { url: 'https://a-ok.com/' }, ENV, mk({ rest: async () => { throw new Error('db'); } }))).status, 503, 'SQL 이 없으면 503(setup)');
  eq((await post('snap', { sid: 'x' }, ENV, mk())).j, { ok: false, err: 'expired' }, '표가 없으면 expired');
  const t = await signTok(ENV, { s: 'sess-fake-0001', u: UID, n: 0, e: Date.now() + 60000, t: T0 });
  eq((await post('snap', { sid: t }, ENV, mk())).j.err, 'gone', '브라우저가 없어졌으면 gone');
  eq((await post('act', { sid: t, sn: 1, a: { do: 'eval' } }, ENV, mk())).j.err, 'bad', '모르는 동작');
  const t30 = await signTok(ENV, { s: 'sess-fake-0001', u: UID, n: 40, e: Date.now() + 60000, t: T0 });
  eq((await post('act', { sid: t30, sn: 1, a: { do: 'wait' } }, ENV, mk())).j.err, 'steps', '동작 수를 다 쓰면 steps');
  eq((await post('end', { sid: t }, ENV, mk())).j.ok, true, 'end 는 없어진 세션도 문제없이 끝난다');
  eq((await post('act', { sid: await signTok(ENV, { s: 'sess-fake-0001', u: UID2, n: 0, e: Date.now() + 60000, t: T0 }), a: { do: 'wait' } }, ENV, mk())).j.err, 'expired', '다른 사람의 표는 못 쓴다');
}

// ── Oracle 서버 브라우저가 먼저, 안 되면 Cloudflare ──
{
  const realFetch = globalThis.fetch, seen = [];
  let mode = 'ok';   // ok: Oracle 이 세션을 주지만 이어 붙을 수는 없음, busy: 429, down: 네트워크 오류
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!u.startsWith('https://tools.test')) return realFetch(url, init);
    seen.push({ url: u, auth: new Headers(init.headers).get('authorization'), user: new Headers(init.headers).get('x-tool-user') });
    if (mode === 'down') throw new Error('connect refused');
    if (mode === 'busy') return new Response('{"error":"busy"}', { status: 429 });
    if (init.method === 'POST') return new Response(JSON.stringify({ sessionId: 'o_' + 'ab'.repeat(12) }), { status: 200 });
    return new Response('{"error":"no"}', { status: 404 });
  };
  let cf = 0;
  const cfb = { fetch: async (url, init) => { if (init && init.method === 'POST') { cf++; return new Response(JSON.stringify({ sessionId: 'sess-cf-000001' }), { status: 200 }); } return new Response('nope', { status: 404 }); } };
  const E = { ...ENV, BROWSER: cfb, ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: 'k'.repeat(40) };
  const deps = { reply, authUser: async () => UID, isAdmin: async () => false, rest: async () => ({ ok: true, user_n: 1, total_n: 1 }), resolve: (h, t) => (t === 'A' ? ['93.184.216.34'] : []) };
  const begin = (env) => post('begin', { url: 'https://a-ok.com/' }, env, deps);
  await begin({ ...E, WEB_ORACLE: 'off' });
  ok(seen.length === 0 && cf === 1, 'WEB_ORACLE=off 면 Oracle 에 묻지 않고 Cloudflare');
  mode = 'ok'; await begin(E);
  ok(seen.length >= 1 && /\/t\/browser\/v1\/devtools\/browser\?keep_alive=/.test(seen[0].url) && cf === 1, 'Oracle 이 먼저 불린다(Cloudflare 는 안 쓴다)');
  ok(/^Bearer [0-9a-f]{64}$/.test(seen[0].auth) && seen[0].auth !== 'Bearer ' + 'k'.repeat(40) && /^[0-9a-f]{32}$/.test(seen[0].user) && !seen[0].user.includes(UID.slice(0, 8)), '비밀 값은 따로 만든 값, 사용자 번호는 해시로만 간다');
  mode = 'busy'; seen.length = 0; await begin(E);
  ok(seen.length === 1 && cf === 2, 'Oracle 이 자리 없음(429)이면 Cloudflare 로');
  seen.length = 0; await begin(E);
  ok(seen.length === 1 && cf === 3, '자리 없음은 Oracle 이 살아 있다는 뜻이라 다음에도 다시 묻는다');
  mode = 'down'; seen.length = 0; await begin(E);
  ok(seen.length === 1 && cf === 4, 'Oracle 이 응답 못 하면 Cloudflare 로 되돌아간다');
  await begin(E);
  ok(seen.length === 1 && cf === 5, '죽었다고 본 동안(60초)에는 다시 묻지 않고 곧장 Cloudflare');
  // 표의 세션 번호가 o_ 면 단계마다 Oracle 로, 아니면 Cloudflare 로 간다
  const to = await signTok(E, { s: 'o_' + 'cd'.repeat(12), u: UID, n: 0, e: Date.now() + 60000, t: T0 });
  seen.length = 0; mode = 'ok';
  eq((await post('snap', { sid: to }, E, deps)).j.err, 'gone', 'Oracle 세션이 없어졌으면 gone');
  ok(seen.length === 1 && /\/devtools\/browser\/o_cdcdcdcdcdcdcdcdcdcdcdcd$/.test(seen[0].url), 'o_ 세션은 Oracle 로 이어 붙는다');
  const tc = await signTok(E, { s: 'sess-cf-000001', u: UID, n: 0, e: Date.now() + 60000, t: T0 });
  seen.length = 0; await post('snap', { sid: tc }, E, deps);
  ok(seen.length === 0, 'Cloudflare 세션은 Oracle 을 건드리지 않는다');
  eq((await post('begin', { url: 'https://a-ok.com/' }, { ...ENV, BROWSER: undefined, ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: 'k'.repeat(40) }, deps)).status, 200, 'Cloudflare 바인딩이 없어도 Oracle 만으로 켜진다');
  globalThis.fetch = realFetch;
}

// ── 진짜 크롬을 가짜 Cloudflare 브라우저로 써서 끝에서 끝으로 ──
let chromium = null;
try { chromium = require('playwright').chromium; } catch (e) { console.log('webrun: Playwright 가 없어 화면 쪽 시험은 건너뜀'); }
if (chromium) {
  const dir = mkdtempSync(join(tmpdir(), 'webrun-'));
  execSync('openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 2 -subj "/CN=shop.example.com" 2>/dev/null', { cwd: dir });
  const orders = { pay: 0, order: 0, write: 0, read: 0, logout: 0, other: 0 }, seen = [];
  const html = (b) => '<!doctype html><meta charset=utf-8><title>가게</title><body>' + b;
  const srv = https.createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (q, r) => {
    const u = new URL(q.url, 'https://shop.example.com'); seen.push(q.method + ' ' + u.pathname); if (/^other\./.test(q.headers.host || '')) orders.other++;
    const send = (s, h) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(h || s); };
    if (q.method === 'POST') { let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => { if (u.pathname === '/pay') orders.pay++; if (u.pathname === '/order') orders.order++; if (u.pathname === '/api/write') orders.write++; if (u.pathname === '/api/read') orders.read++; send(0, html('<h1>접수됨 ' + u.pathname + '</h1>')); }); return; }
    if (u.pathname === '/logout') { orders.logout++; return send(0, html('<h1>나갔어요</h1>')); }
    if (u.pathname === '/acct') return send(0, html('<h1>계정 화면</h1><button type=button onclick="fetch(\'/api/write\',{method:\'POST\'}).then(()=>{this.textContent=\'쓰기 됨\'}).catch(()=>{this.textContent=\'쓰기 막힘\'})">쓰기 시도</button> <button type=button onclick="fetch(\'/api/read\',{method:\'POST\'}).then(()=>{this.textContent=\'읽기 됨\'}).catch(()=>{this.textContent=\'읽기 막힘\'})">읽기 시도</button> <a href="https://other.example.com/x">밖으로</a> <a href="/logout">나가기</a><form method=post action=/order><button type=submit>주문하기</button></form>'));
    if (u.pathname === '/search') return send(0, html('<h1>결과</h1><a href="/item/1">생수 2L ' + (u.searchParams.get('q') || '') + '</a><a href="/item/2">탄산수</a>'));
    if (u.pathname === '/item/1') return send(0, html('<h1>생수 2L</h1><button type=button id=add onclick="this.textContent=\'담았어요\'">장바구니 담기</button><form method=post action=/pay><button type=submit>결제하기</button></form>'));
    if (u.pathname === '/second') return send(0, html('<h1>두번째 창</h1>'));
    if (u.pathname === '/redir') { r.writeHead(302, { location: 'https://internal.example.com/secret' }); return r.end(); }
    if (u.pathname === '/secret') return send(0, html('<h1>비밀</h1>'));
    send(0, html('<h1>가게</h1><form method=get action=/search><input name=q placeholder="검색어"><button type=submit>검색</button></form><a href="/help">도움말</a> <a href="/second" target=_blank>새 창으로</a> <a href="/redir">옮기기</a>' +
      '<input type=password name=pw placeholder="비밀번호"><select id=size><option>작게</option><option>크게</option></select><form method=post action=/order><button type=submit>주문하기</button></form><button id=del type=button>계정 삭제</button><div id=ce contenteditable=true>메모</div>'));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const PORT = srv.address().port;
  const rules = ['shop.example.com', 'internal.example.com', 'other.example.com'].map((h) => 'MAP ' + h + ' 127.0.0.1:' + PORT).join(',');
  const noProxy = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k)));   // 이 환경의 프록시를 타면 가짜 이름이 안 풀린다
  const sessions = new Map(); let seq = 0;
  const startChrome = () => new Promise((res, rej) => {
    const udir = mkdtempSync(join(tmpdir(), 'webrun-chrome-'));
    const proc = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + udir, '--no-proxy-server', '--ignore-certificate-errors', '--host-resolver-rules=' + rules, 'about:blank'], { env: noProxy, stdio: ['ignore', 'ignore', 'pipe'] });
    let buf = ''; const t = setTimeout(() => rej(new Error('chrome timeout')), 20000);
    proc.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(t); res({ proc, wsUrl: m[1] }); } });
    proc.on('exit', () => { clearTimeout(t); rej(new Error('chrome exit')); });
  });
  // 가짜 바인딩: 열기(POST)는 새 크롬을 띄우고, 이어 붙기(웹소켓)는 그 크롬의 CDP 에 붙인다. Cloudflare 의 것과 같은 길·같은 모양이다.
  const binding = {
    async fetch(url, init) {
      const u = new URL(url);
      if (u.pathname === '/v1/devtools/browser' && init && init.method === 'POST') { const c = await startChrome(); const id = 'sess-' + (++seq) + '-abcdefgh'; sessions.set(id, c); return new Response(JSON.stringify({ sessionId: id }), { status: 200 }); }
      const m = /^\/v1\/devtools\/browser\/([\w-]+)$/.exec(u.pathname);
      if (m) {
        const c = sessions.get(m[1]); if (!c || c.proc.exitCode !== null) return new Response('not found', { status: 404 });
        const ws = new WebSocket(c.wsUrl); await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', () => j(new Error('ws'))); });
        return Object.assign(new Response(null, { status: 200 }), { webSocket: { accept() {}, send: (d) => ws.send(d), close: () => ws.close(), addEventListener: (t, f) => ws.addEventListener(t, f) } });
      }
      return new Response('?', { status: 404 });
    }
  };
  const ENV2 = { ...ENV, BROWSER: binding };
  const gone = (id) => new Promise((r) => { const c = sessions.get(id); if (!c || c.proc.exitCode !== null) return r(true); c.proc.on('exit', () => r(true)); setTimeout(() => r(false), 5000); });
  let used = 0;
  const deps = { reply, authUser: async () => UID, isAdmin: async () => false, rest: async () => ({ ok: true, user_n: ++used, total_n: used }), resolve: (h, t) => (t === 'A' ? (h === 'internal.example.com' ? ['10.0.0.5'] : ['93.184.216.34']) : []) };
  const web = (op, body) => post(op, body, ENV2, deps).then((r) => r.j);
  const sessionOf = (sid) => JSON.parse(Buffer.from(sid.split('.')[0], 'base64url').toString()).s;
  const find = (snap, kind, re) => snap.els.find((e) => e.k === kind && re.test(e.t));
  try {
    // 열기
    const b = await web('begin', { url: 'https://shop.example.com/', goal: '생수 담기' });
    ok(b.ok && b.host === 'shop.example.com' && typeof b.sid === 'string', '열렸다: ' + JSON.stringify(b));
    let sid = b.sid;
    const snap = async () => { const r = await web('snap', { sid }); assert.ok(r.ok, 'snap ' + JSON.stringify(r)); sid = r.sid || sid; return r; };
    let s = await snap();
    ok(s.shot && s.shot.length > 100 && /^[A-Za-z0-9+/=]+$/.test(s.shot), '화면 사진이 온다');
    ok(find(s.snap, 'text', /검색어/) && find(s.snap, 'link', /도움말/) && find(s.snap, 'secret', /비밀번호/) && find(s.snap, 'select', /./), '화면 요소를 읽는다: ' + JSON.stringify(s.snap.els.map((e) => e.k + ':' + e.t)));
    const act = async (a, extra) => { const r = await web('act', { sid, sn: s.snap.sn, a, ...(extra || {}) }); sid = r.sid || sid; return r; };
    // 비밀 칸은 못 쓴다, 카드번호도 못 쓴다
    eq((await act({ do: 'type', n: find(s.snap, 'secret', /비밀번호/).n, text: 'hunter2' })).err, 'secret', '비밀번호 칸에는 입력하지 않는다');
    eq((await act({ do: 'type', n: find(s.snap, 'text', /검색어/).n, text: '4111 1111 1111 1111' })).err, 'secret', '카드번호처럼 보이는 글은 입력하지 않는다');
    // 입력 → Enter(GET 양식은 위험하지 않다) → 결과
    const q = find(s.snap, 'text', /검색어/);
    ok((await act({ do: 'type', n: q.n, text: '생수' })).ok, '글 칸에 입력한다');
    const en = await act({ do: 'key', key: 'Enter', n: q.n }); ok(en.ok, 'Enter: ' + JSON.stringify(en));
    s = await snap(); ok(/search\?q=/.test(s.snap.url) && /생수|%EC%83%9D/.test(decodeURIComponent(s.snap.url)), 'GET 양식이 열렸다: ' + s.snap.url);
    ok((await act({ do: 'click', n: find(s.snap, 'link', /생수 2L/).n })).ok, '링크를 누른다');
    s = await snap(); ok(/item\/1/.test(s.snap.url), '상품 쪽으로 갔다');
    // 담기는 위험하지 않다
    ok((await act({ do: 'click', n: find(s.snap, 'button', /담기/).n })).ok, '담기 단추');
    s = await snap(); ok(find(s.snap, 'button', /담았어요/), '누른 결과가 화면에 보인다(진짜 클릭)');
    // 결제는 확인 없이는 안 한다
    const pay = find(s.snap, 'button', /결제하기/);
    const c1 = await act({ do: 'click', n: pay.n });
    ok(!c1.ok && c1.err === 'confirm' && c1.why && /결제하기/.test(c1.what) && c1.shot && orders.pay === 0, '결제는 허용 없이는 보내지 않는다: ' + JSON.stringify({ ...c1, shot: '…' }));
    const c2 = await act({ do: 'click', n: pay.n, risk: false }, {}); ok(c2.err === 'confirm' && orders.pay === 0, '다시 불러도 허용 없이는 안 한다');
    const c3 = await act({ do: 'click', n: pay.n }, { confirm: true }); ok(c3.ok && orders.pay === 1, '허용하면 한다');
    // 일반 단추도 AI 가 위험하다고 하면 묻는다
    // 새 창 링크는 이 창에서 연다, 사설 주소로의 이동은 막는다
    const b2 = await web('begin', { url: 'https://shop.example.com/', goal: 'x' }); sid = b2.sid; s = await snap();
    ok((await act({ do: 'click', n: find(s.snap, 'link', /새 창/).n })).ok, '새 창 링크');
    s = await snap(); ok(/\/second/.test(s.snap.url), '새 창 대신 이 창에서 열렸다: ' + s.snap.url);
    eq((await act({ do: 'goto', url: 'https://internal.example.com/secret' })).err, 'blocked_host', '사설로 풀리는 이름으로는 이동하지 않는다');
    eq((await act({ do: 'goto', url: 'https://127.0.0.1/' })).err, 'bad', 'IP 주소로는 이동하지 않는다');
    ok((await act({ do: 'goto', url: 'https://shop.example.com/' })).ok, '허용된 곳으로는 이동한다');
    s = await snap();
    const rd = await act({ do: 'click', n: find(s.snap, 'link', /옮기기/).n });
    s = await web('snap', { sid }); sid = s.sid || sid;
    ok(!/internal\.example\.com/.test(String(s.snap && s.snap.url)) && !/비밀/.test(String(s.snap && s.snap.text)), '리다이렉트로 사설 이름에 닿으면 막힌다: ' + JSON.stringify(rd) + ' ' + (s.snap && s.snap.url));
    s = await snap(); if (!/shop\.example\.com\/$/.test(s.snap.url)) { await act({ do: 'goto', url: 'https://shop.example.com/' }); s = await snap(); }
    // 계정 삭제 단추와 주문하기(POST 양식)는 이름만으로 위험으로 본다, select 와 contenteditable 은 입력된다
    eq((await act({ do: 'click', n: find(s.snap, 'button', /계정 삭제/).n })).err, 'confirm', '삭제는 묻는다');
    eq((await act({ do: 'click', n: find(s.snap, 'button', /주문하기/).n })).err, 'confirm', '주문은 묻는다');
    ok(orders.order === 0, '허용 전에는 주문이 가지 않았다');
    ok((await act({ do: 'type', n: find(s.snap, 'select', /./).n, text: '크게' })).ok && (await act({ do: 'type', n: find(s.snap, 'text', /메모/).n, text: '새 메모' })).ok, '선택칸과 편집 칸 입력');
    s = await snap(); ok(/새 메모/.test(s.snap.text) && find(s.snap, 'select', /크게/) || s.snap.els.some((e) => e.k === 'select' && e.v === '크게'), '입력이 화면에 반영됐다');
    ok((await act({ do: 'scroll', dir: 'bottom' })).ok && (await act({ do: 'wait' })).ok && (await act({ do: 'back' })).ok !== undefined, '스크롤·기다리기·뒤로');
    // 오래된 화면 번호로는 누르지 않는다
    const old = s.snap.sn; s = await snap();
    eq((await web('act', { sid, sn: old, a: { do: 'click', n: 0 } })).err, 'stale', '화면이 바뀐 뒤의 번호는 거절');
    // 끝
    ok((await web('end', { sid })).ok, '닫는다');
    ok(await gone(sessionOf(sid)), '닫으면 브라우저가 실제로 끝난다');
    eq((await web('snap', { sid })).err, 'gone', '닫은 뒤에는 gone');

    // ── js/browse.js 의 한 번의 일을 서버 브라우저 손으로 끝까지 ──
    const BR = require('../../js/browse.js');
    const script = ['{"url":"https://shop.example.com/","goal":"생수 찾아서 결제"}'];
    let step = 0; const log = []; const confirms = [];
    const num = (re, prompt) => re.exec(prompt)[1];
    const ai = async (prompt) => {
      if (script.length) return script.shift();
      step++;
      if (step === 1) return '{"do":"type","n":' + num(/\[(\d+)\] 입력칸 "검색어"/, prompt) + ',"text":"생수","say":"검색어 입력"}';
      if (step === 2) return '{"do":"key","key":"Enter","n":' + num(/\[(\d+)\] 입력칸 "검색어"/, prompt) + ',"say":"검색"}';
      if (step === 3) return '{"do":"click","n":' + num(/\[(\d+)\] 링크 "생수 2L/, prompt) + ',"say":"생수 열기"}';
      if (step === 4) return '{"do":"click","n":' + num(/\[(\d+)\] 단추 "결제하기"/, prompt) + ',"say":"결제"}';
      return '{"do":"done","text":"결제는 건너뛰었어요"}';
    };
    const before = orders.pay;
    const io = {
      server: true, signal: null, ai, log: (x) => log.push(x), shot: () => {},
      confirm: async (c) => { confirms.push(c); return false; },
      call: (op, args) => (op === 'ping' ? Promise.resolve({ ok: true, hosts: [] }) : web(op, args))
    };
    const res = await BR.runTask('쇼핑몰에서 생수 찾아서 결제해 줘', '', io);
    ok(res.ok && res.kind === 'done' && /건너뛰었어요/.test(res.text), '머리와 손이 끝까지 돈다: ' + JSON.stringify(res) + ' ' + JSON.stringify(log));
    ok(confirms.length === 1 && /결제하기/.test(confirms[0].what) && orders.pay === before, '결제는 사용자에게 물었고 건너뛰어서 가지 않았다');
    ok(log.some((l) => l.n === 4 && !l.ok), '건너뛴 단계가 기록에 남는다');
    ok(await gone(sessionOf(io.sid)), '일이 끝나면 서버 브라우저가 실제로 닫힌다');
    // 시작 주소가 없으면 서버 브라우저는 시작하지 않는다
    const io2 = { server: true, ai: async () => '{"url":"","goal":"x"}', log() {}, call: (op, args) => (op === 'ping' ? Promise.resolve({ ok: true }) : web(op, args)) };
    const r2 = await BR.runTask('뭔가 해 줘', '', io2); ok(!r2.ok && /어느 사이트/.test(r2.text), '시작 주소 없음');
    // 서버가 막으면 이유를 말하고 닫는다
    const io3 = { server: true, ai: async () => '{"url":"https://internal.example.com/","goal":"x"}', log() {}, call: (op, args) => (op === 'ping' ? Promise.resolve({ ok: true }) : web(op, args)) };
    const r3 = await BR.runTask('사설 주소 열어 줘', '', io3); ok(!r3.ok && /열 수 없어요/.test(r3.text), '사설로 풀리는 시작 주소는 막힌다: ' + r3.text);

    // ── 전용 계정 세션: 가짜 Oracle(도구 서버)이 같은 크롬을 "이미 로그인된 브라우저"로 내준다. 사이트 안에 가두고, 바꾸는 요청과 돈·삭제·전송은 막는지 ──
    {
      const realFetch0 = globalThis.fetch, oracleLog = [], oMap = new Map(); let oSeq = 0, failLogin = '';
      const sitesList = [{ id: 'shop', label: '가게', hosts: ['shop.example.com'], ready: true, readPost: ['/api/read$'], deny: ['/logout$'] }, { id: 'idle', label: '빈 곳', hosts: ['idle.example.com'], ready: false, readPost: [], deny: [] }];
      globalThis.fetch = async (url, init = {}) => {
        const u = new URL(String(url));
        if (u.host !== 'tools.test') return realFetch0(url, init);
        const h = new Headers(init.headers);
        if (u.pathname === '/t/acct/') { const b = JSON.parse(init.body || '{}'); oracleLog.push({ acct: b }); return b.op === 'list' ? new Response(JSON.stringify({ ok: true, sites: sitesList }), { status: 200 }) : new Response(JSON.stringify({ ok: true }), { status: 200 }); }
        const m = /^\/t\/browser(\/v1\/devtools\/browser(?:\/([\w-]+))?)$/.exec(u.pathname);
        if (!m) return new Response('no', { status: 404 });
        if (init.method === 'POST') {
          oracleLog.push({ launch: u.searchParams.get('site') || '' });
          if (failLogin) return new Response(JSON.stringify({ error: 'acct_login', why: failLogin }), { status: 502 });
          const r = await binding.fetch('https://fake.host/v1/devtools/browser', { method: 'POST' }), id = 'o_' + String(++oSeq).padStart(24, '0'); oMap.set(id, (await r.json()).sessionId);
          return new Response(JSON.stringify({ sessionId: id }), { status: 200 });
        }
        return binding.fetch('https://fake.host/v1/devtools/browser/' + oMap.get(m[2]), init);
      };
      const AENV = { ...ENV2, ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: 'k'.repeat(40), WEB_USER_DAY: '99', WEB_DAY_MAX: '99' };
      const adm = { v: false };
      const A = (op, body) => post(op, body, AENV, { ...deps, isAdmin: async () => adm.v });
      const first = (sn, kind, re) => sn.els.find((e) => e.k === kind && re.test(e.t));
      try {
        _resetSites();
        let r = await A('sites', {}); ok(r.status === 200 && !r.j.admin && r.j.sites.length === 1 && r.j.sites[0].id === 'shop' && !('readPost' in r.j.sites[0]), '일반 사용자는 계정이 있는 사이트만 보고 규칙은 못 본다: ' + JSON.stringify(r.j));
        adm.v = true; r = await A('sites', {}); ok(r.j.admin && r.j.sites.length === 2, '관리자는 계정이 없는 사이트도 보인다'); adm.v = false;
        r = await post('sites', {}, ENV2, deps); eq(r.j, { ok: true, admin: false, sites: [] }, 'Oracle 이 꺼져 있으면 빈 목록');
        r = await post('sites', {}, ENV2, { ...deps, isAdmin: async () => true }); eq(r.j, { ok: true, admin: true, sites: [], off: true }, 'Oracle 이 꺼져 있으면 관리자에게는 꺼짐 표시');
        // 넣기·지우기: 관리자만, 비밀번호는 Oracle 로만 가고 답·로그에 없다
        const logs = []; const oldLog = console.log; console.log = (...a) => { logs.push(a.join(' ')); };
        try {
          r = await A('acct_set', { site: 'shop', user: 'bot', pass: 'S3cret-PW-zzz' }); eq(r.status, 403, '관리자가 아니면 거절');
          ok(!oracleLog.some((x) => x.acct && x.acct.op === 'set'), '거절되면 Oracle 에 가지도 않는다');
          adm.v = true; r = await A('acct_set', { site: 'shop', user: 'bot', pass: 'S3cret-PW-zzz' });
          ok(r.status === 200 && r.j.ok && !JSON.stringify(r.j).includes('S3cret'), '관리자는 넣을 수 있고 답에 비밀번호가 없다');
          const sent = oracleLog.filter((x) => x.acct && x.acct.op === 'set').pop(); ok(sent && sent.acct.pass === 'S3cret-PW-zzz' && sent.acct.site === 'shop', '비밀번호는 그대로 Oracle 로 간다');
          eq((await A('acct_set', { site: 'shop', user: 5, pass: 'x' })).status, 400, '모양이 틀리면 400'); eq((await A('acct_set', { site: '../x', user: 'a', pass: 'b' })).status, 400, '사이트 이름 모양 검사');
          eq((await A('acct_del', { site: 'shop' })).j.ok, true, '지우기');
          adm.v = false; eq((await A('acct_del', { site: 'shop' })).status, 403, '지우기도 관리자만');
        } finally { console.log = oldLog; }
        ok(!logs.join('\n').includes('S3cret'), 'Worker 로그에 비밀번호가 없다');
        _resetSites();
        // 시작: 계정이 없거나 사이트 밖이면 열지 않는다, 로그인 못 하면 이유를 알린다
        const beginSite = (site, url) => A('begin', { url, goal: 'x', site }).then((x) => x.j);
        const used0 = used;
        eq((await beginSite('idle', 'https://idle.example.com/')).err, 'acct_off', '계정이 없는 사이트는 열지 않는다');
        eq((await beginSite('nope', 'https://shop.example.com/')).err, 'acct_off', '모르는 사이트');
        eq((await beginSite('Bad Name', 'https://shop.example.com/')).err, 'bad_site', '이름 모양');
        eq((await beginSite('shop', 'https://other.example.com/')).err, 'site_host', '사이트 밖 주소로는 시작하지 않는다');
        ok(used === used0 && !oracleLog.some((x) => x.launch === 'shop'), '거절된 요청은 한도도 브라우저도 쓰지 않는다');
        failLogin = 'captcha'; r = await beginSite('shop', 'https://shop.example.com/acct'); ok(r.ok === false && r.err === 'acct_login' && r.why === 'captcha', '캡차면 acct_login + 이유: ' + JSON.stringify(r)); failLogin = '';
        ok(oracleLog.some((x) => x.launch === 'shop'), '전용 계정 세션은 Oracle 에 site 를 붙여 요청한다');
        const noOracle = await post('begin', { url: 'https://shop.example.com/acct', goal: 'x', site: 'shop' }, { ...ENV2, WEB_ORACLE: 'off', ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: 'k'.repeat(40) }, deps);
        eq(noOracle.j.err, 'acct_off', 'Oracle 를 끄면 Cloudflare 로 돌리지 않고 멈춘다(비밀번호가 Oracle 밖으로 안 나간다)');
        // 일반 사용자 세션
        const before = { ...orders };
        let b = await beginSite('shop', 'https://shop.example.com/acct'); ok(b.ok && b.site === 'shop' && b.host === 'shop.example.com', '열렸다: ' + JSON.stringify(b));
        let sidA = b.sid; ok(JSON.parse(Buffer.from(sidA.split('.')[0], 'base64url').toString()).k === 'shop', '표에 사이트가 실려 있다');
        const snapA = async () => { const x = (await A('snap', { sid: sidA })).j; assert.ok(x.ok, 'snap ' + JSON.stringify(x)); sidA = x.sid || sidA; return x; };
        const actA = async (sn, a, extra) => { const x = (await A('act', { sid: sidA, sn: sn.snap.sn, a, ...(extra || {}) })).j; sidA = x.sid || sidA; return x; };
        let sn = await snapA(); ok(first(sn.snap, 'button', /쓰기 시도/), '화면을 읽는다: ' + sn.snap.els.map((e) => e.k + ':' + e.t).join('|'));
        ok((await actA(sn, { do: 'click', n: first(sn.snap, 'button', /쓰기 시도/).n })).ok, '쓰기 시도를 누른다');
        sn = await snapA(); ok(first(sn.snap, 'button', /쓰기 막힘/) && orders.write === before.write, '바꾸는 요청(POST)은 막히고 서버에 가지 않는다');
        ok((await actA(sn, { do: 'click', n: first(sn.snap, 'button', /읽기 시도/).n })).ok, '읽기 시도를 누른다');
        sn = await snapA(); ok(first(sn.snap, 'button', /읽기 됨/) && orders.read === before.read + 1, '사이트 규칙이 허용한 읽기용 POST 는 간다');
        eq((await actA(sn, { do: 'click', n: first(sn.snap, 'button', /주문하기/).n })).err, 'acct_readonly', '돈·전송으로 보이는 동작은 허용 카드도 없이 거절');
        ok(orders.order === before.order, '주문은 가지 않았다');
        eq((await actA(sn, { do: 'goto', url: 'https://other.example.com/' })).err, 'blocked_host', '사이트 밖으로 이동하지 않는다');
        await actA(sn, { do: 'click', n: first(sn.snap, 'link', /밖으로/).n }); await snapA().catch(() => {});
        ok(orders.other === before.other, '링크로도 사이트 밖에 닿지 않는다');
        sn = await snapA().catch(() => null);
        if (sn && first(sn.snap, 'link', /나가기/)) { await actA(sn, { do: 'click', n: first(sn.snap, 'link', /나가기/).n }); }
        ok(orders.logout === before.logout, '로그아웃 같은 막을 주소(deny)는 가지 않는다');
        ok((await A('end', { sid: sidA })).j.ok, '닫는다');
        // 관리자 세션: 바꾸는 요청은 되지만 주문은 여전히 허용 카드를 거친다
        adm.v = true;
        b = await beginSite('shop', 'https://shop.example.com/acct'); sidA = b.sid; ok(JSON.parse(Buffer.from(sidA.split('.')[0], 'base64url').toString()).a === true, '관리자 표시가 표에 있다');
        sn = await snapA(); await actA(sn, { do: 'click', n: first(sn.snap, 'button', /쓰기 시도/).n }); sn = await snapA();
        ok(first(sn.snap, 'button', /쓰기 됨/) && orders.write === before.write + 1, '관리자는 바꾸는 요청도 간다');
        eq((await actA(sn, { do: 'click', n: first(sn.snap, 'button', /주문하기/).n })).err, 'confirm', '관리자도 주문은 허용 카드를 거친다');
        await A('end', { sid: sidA }); adm.v = false;
        // 다른 사람의 표·위조된 표
        const forged = await signTok(AENV, { s: 'o_' + '1'.repeat(24), u: UID, n: 0, e: Date.now() + 60000, t: T0, k: 'shop', a: true });
        const parts = forged.split('.'); const body = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); body.a = true; body.k = 'shop'; body.u = UID2;
        eq((await A('snap', { sid: Buffer.from(JSON.stringify(body)).toString('base64url') + '.' + parts[1] })).j.err, 'expired', '내용을 고친 표는 거절');
        ok(await verifyTok(AENV, forged, UID) && !(await verifyTok(AENV, await signTok(AENV, { s: 'o_' + '1'.repeat(24), u: UID, n: 0, e: Date.now() + 60000, t: T0, k: 'BAD NAME' }), UID)), '사이트 이름 모양이 틀린 표는 거절');
        eq((await A('snap', { sid: await signTok(AENV, { s: 'o_' + '2'.repeat(24), u: UID, n: 0, e: Date.now() + 60000, t: T0, k: 'gone-site' }) })).j.err, 'acct_off', '사이트 규칙이 사라졌으면 acct_off');
      } finally { globalThis.fetch = realFetch0; _resetSites(); }
    }
  } finally {
    for (const c of sessions.values()) { try { c.proc.kill('SIGKILL'); } catch (e) { /* 이미 끝났다 */ } }
    srv.close();
  }
}
// 변수를 안 넣어도 서고 주소에서 도구 서버 주소를 만든다(같은 터널의 tkit 이름). 변수가 있으면 변수가 이긴다.
eq(toolsBase({ ORACLE_URL: 'https://kb.frenchfries777.com' }), 'https://tkit.frenchfries777.com', '서고 주소에서 도구 서버 주소를 만든다');
eq(toolsBase({ ORACLE_URL: 'https://kb.frenchfries777.com', ORACLE_TOOLS_URL: 'https://x.example' }), 'https://x.example', '변수가 이긴다');
eq(toolsBase({ ORACLE_URL: 'https://other.example.com' }), '', 'kb. 로 시작하지 않으면 만들지 않는다');
console.log('webrun.test.mjs: ' + n + ' passed');
