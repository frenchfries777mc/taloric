// 실행: node oracle/tools/tools.test.mjs   (cd oracle/tools && npm ci 한 뒤)
// Oracle 도구 서버: 인증·사람 번호·한도·시간 제한, 내부 주소 차단 프록시, 그리고 크롬이 있으면 진짜 크롬으로 browser 도구
// (세션 열기·웹소켓 중계·남의 세션 거절·로컬 주소로 못 나감·끊으면 keep_alive 뒤 정리·Browser.close 뒤 자리 반환)를 Worker 쪽 cdp.js·oracletool.js 와 끝에서 끝까지 돈다.
import assert from 'node:assert';
import http from 'node:http';
import net from 'node:net';
import { existsSync, readdirSync, writeFileSync, mkdtempSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { WebSocket as WS } from 'ws';
import { createHub, deriveToken, tokenOk, loadTools } from './server.js';
import { createGuardProxy, isPrivateIp, publicHost } from './netguard.js';
import { acquire, connect, Page } from '../../worker/knowledge/cdp.js';
import { oracleBrowser, callTool, toolsToken, toolsOn, toolsBase, userHash } from '../../worker/knowledge/oracletool.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'k'.repeat(40), TOKEN = deriveToken(BASE), U1 = 'a'.repeat(32), U2 = 'b'.repeat(32);

// ── 비밀 값: Worker 와 같은 값이 나온다 ──
eq(await toolsToken({ ORACLE_TOKEN: BASE }), TOKEN, 'Worker 와 Oracle 이 같은 도구 비밀 값을 만든다');
eq(await toolsToken({ ORACLE_TOOLS_TOKEN: 'x'.repeat(40), ORACLE_TOKEN: BASE }), 'x'.repeat(40), '직접 지정한 값이 먼저');
ok(TOKEN !== BASE && TOKEN.length === 64, '읽기용 값과 다르다');
ok(tokenOk('Bearer ' + TOKEN, TOKEN) && !tokenOk('Bearer ' + TOKEN + 'x', TOKEN) && !tokenOk('', TOKEN) && !tokenOk('Bearer ' + TOKEN, ''), '토큰 검사');
ok(!toolsOn({}) && !toolsOn({ ORACLE_TOOLS_URL: 'https://t.test' }) && !toolsOn({ ORACLE_TOKEN: BASE }) && toolsOn({ ORACLE_TOOLS_URL: 'https://t.test/', ORACLE_TOKEN: BASE }), '주소와 비밀 값이 둘 다 있어야 켜진다');
eq(toolsBase({ ORACLE_TOOLS_URL: 'http://t.test' }), '', 'https 만'); eq(toolsBase({ ORACLE_TOOLS_URL: 'https://t.test/x' }), '', '경로가 붙은 주소는 거절');
eq((await userHash('u1')).length, 32, '사용자 번호는 해시로만 보낸다');

// ── 주소 규칙(Worker 의 webrun.js 와 같은 결과) ──
const webrun = await import('../../worker/knowledge/webrun.js');
for (const ip of ['10.0.0.1', '127.0.0.1', '192.168.1.5', '172.16.0.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fd12::1', '::ffff:10.0.0.1', '300.1.1.1', 'weird', '', '93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111']) eq(isPrivateIp(ip), webrun.isPrivateIp(ip), 'Worker 와 같은 판정: ' + ip);
for (const h of ['localhost', '127.0.0.1', 'a', 'x.local', 'a.internal', '2130706433', 'metadata.google.internal', 'www.coupang.com', 'a.co.kr']) eq(publicHost(h), webrun.publicHost(h), '이름 판정: ' + h);

// ── 허브: 인증·사람·한도·시간 제한 ──
const hold = []; let holdTimeout = 0;
const holdTool = { name: 'hold', maxMs: 300, limits: { concurrent: 2, perUserConcurrent: 1, perUserDay: 3 },
  async http(req, res, ctx) { const l = ctx.lease(); if (!l.ok) return ctx.send(429, { error: l.why }); hold.push(l); ctx.send(200, { ok: true }); },
  };
const slowTool = { name: 'slow', maxMs: 200, http: async (req, res, ctx) => { await sleep(600); ctx.send(200, { late: true }); } };
const { default: pingMake } = await import('./tools/ping.js');
const hub = createHub({ token: TOKEN, tools: [pingMake(), holdTool, slowTool], perMin: 40 });
await new Promise((r) => hub.server.listen(0, '127.0.0.1', r));
const HP = hub.server.address().port;
const call = (method, path, { token = TOKEN, user = U1, body, headers = {} } = {}) => new Promise((res, rej) => {
  const h = { ...headers }; if (token) h.authorization = 'Bearer ' + token; if (user) h['x-tool-user'] = user; if (body !== undefined) h['content-type'] = 'application/json';
  const q = http.request({ host: '127.0.0.1', port: HP, method, path, headers: h }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { /* 본문 아님 */ } res({ status: r.statusCode, body: j }); }); });
  q.on('error', rej); if (body !== undefined) q.write(typeof body === 'string' ? body : JSON.stringify(body)); q.end();
});
eq((await call('GET', '/health', { token: '', user: '' })).status, 200, '/health 는 열려 있다');
eq((await call('POST', '/t/ping/', { token: '', body: {} })).status, 401, '비밀 값 없으면 401');
eq((await call('POST', '/t/ping/', { token: 'z'.repeat(64), body: {} })).status, 401, '틀린 비밀 값은 401');
eq((await call('POST', '/t/ping/', { user: '', body: {} })).status, 401, '사용자 번호 없으면 401');
eq((await call('POST', '/t/ping/', { user: 'XYZ', body: {} })).status, 401, '모양이 틀린 사용자 번호는 401');
eq((await call('GET', '/t')).body.tools.sort(), ['hold', 'ping', 'slow'], '도구 목록');
{ const r = await call('POST', '/t/ping/', { body: { text: '안녕' } }); eq(r.status, 200); eq(r.body.echo, '안녕'); ok(r.body.user === U1.slice(0, 8), '사람 번호가 도구에 전달된다'); }
{ const r = await call('POST', '/t/ping/', { body: { diag: true } }); ok(r.status === 200 && r.body.up >= 0 && r.body.totalMB > 0 && r.body.freeMB >= 0, '진단을 켜면 켜진 지 몇 초인지와 메모리가 나온다'); const q = await call('POST', '/t/ping/', { body: {} }); ok(!('up' in q.body), '진단을 안 켜면 안 나온다'); }
eq((await call('POST', '/t/nope/', { body: {} })).status, 404, '없는 도구는 404');
eq((await call('GET', '/t/ping/x')).status, 405, '도구가 메서드를 거른다');
eq((await call('POST', '/t/ping/', { body: 'x'.repeat(3000) })).status, 413, '본문 크기 제한');
eq((await call('POST', '/t/ping/', { body: '{bad' })).status, 400, '깨진 JSON');
eq((await call('POST', '/t/slow/', { body: {} })).status, 504, '도구 시간 제한(504)');
// 한도: 사람별 동시 1, 전체 동시 2, 사람별 하루 3
{ const a = await call('POST', '/t/hold/', { user: U1, body: {} }); eq(a.status, 200);
  const b = await call('POST', '/t/hold/', { user: U1, body: {} }); eq([b.status, b.body.error], [429, 'user_busy'], '같은 사람이 두 번째를 열 수 없다');
  const c = await call('POST', '/t/hold/', { user: U2, body: {} }); eq(c.status, 200, '다른 사람은 열 수 있다');
  const d = await call('POST', '/t/hold/', { user: 'c'.repeat(32), body: {} }); eq([d.status, d.body.error], [429, 'busy'], '전체 동시 한도');
  hold.shift().release(); hold.shift().release();
  const e = await call('POST', '/t/hold/', { user: U1, body: {} }); eq(e.status, 200, '반환하면 다시 열린다'); hold.shift().release();
  const f = await call('POST', '/t/hold/', { user: U1, body: {} }); eq(f.status, 200); hold.shift().release();
  const g = await call('POST', '/t/hold/', { user: U1, body: {} }); eq([g.status, g.body.error], [429, 'limit'], '하루 한도(3번 뒤 막힘)'); }
{ let last; for (let i = 0; i < 40; i++) last = await call('POST', '/t/ping/', { body: {} }); eq(last.status, 429, '분당 한도'); }
eq((await loadTools({}, new URL('./tools/', import.meta.url).pathname)).map((t) => t.name), ['acct', 'browser', 'llm', 'ping', 'run'], 'tools/ 폴더의 파일이 모두 도구로 올라온다');

// ── run 도구 (코드 실행 확인 샌드박스) ──
{
  const runTool = (await import('./tools/run.js')).default({ TOOLS_RUN_WALL_MS: '1500', TOOLS_RUN_USER_DAY: '50' });
  const hub3 = createHub({ token: TOKEN, tools: [runTool] });
  await new Promise((r) => hub3.server.listen(0, '127.0.0.1', r));
  const P3 = hub3.server.address().port;
  const run = (lang, code, user = U1) => new Promise((res, rej) => {
    const body = JSON.stringify({ lang, code });
    const q = http.request({ host: '127.0.0.1', port: P3, method: 'POST', path: '/t/run/', headers: { authorization: 'Bearer ' + TOKEN, 'x-tool-user': user, 'content-type': 'application/json' } }, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => res({ status: r.statusCode, j: JSON.parse(d) })); });
    q.on('error', rej); q.end(body);
  });
  let r = await run('js', 'console.log(1+1)'); ok(r.status === 200 && r.j.ok && r.j.out === '2\n' && r.j.exit === 0, 'JS 가 돈다: ' + JSON.stringify(r)); ok(r.j.ms < 1500, '가벼운 코드는 금방 끝난다(' + r.j.ms + 'ms)');
  r = await run('python', 'print(sum(range(10)))'); ok(r.j.ok && r.j.out === '45\n', '파이썬이 돈다');
  r = await run('python', 'print(1/0)'); ok(!r.j.ok && r.j.exit === 1 && /ZeroDivisionError/.test(r.j.err) && !/tl-run-/.test(r.j.err), '오류는 오류로 돌려주고 임시 폴더 이름은 숨긴다');
  r = await run('js', 'import fs from "node:fs"; console.log(typeof fs.readFileSync)'); ok(r.j.ok && /function/.test(r.j.out), 'import 문은 모듈로 돈다');
  // 네트워크 없음: 안쪽 서버(이 허브 자신)와 바깥 모두
  r = await run('python', 'import urllib.request\nprint(urllib.request.urlopen("http://127.0.0.1:' + P3 + '/health",timeout=2).read())'); ok(!r.j.ok && /unreachable|refused|URLError/i.test(r.j.err), '127.0.0.1 로도 못 나간다(네트워크 공간이 비어 있다)');
  r = await run('js', 'fetch("http://127.0.0.1:' + P3 + '/health").then(x=>console.log("reached",x.status)).catch(e=>console.log("blocked"))'); ok(/blocked/.test(r.j.out) && !/reached/.test(r.j.out), 'JS fetch 도 막힌다');
  // 시간·메모리·출력·프로세스
  r = await run('python', 'while True: pass'); ok(r.j.timedOut && !r.j.ok && r.j.ms >= 1400 && r.j.ms < 3000, '무한 반복은 시간 제한에서 끊긴다(' + r.j.ms + 'ms)');
  r = await run('python', 'import os\nwhile True: os.fork()'); ok(r.j.timedOut || (!r.j.ok && /BlockingIOError|Resource temporarily|fork/i.test(r.j.err)), '프로세스 폭탄은 프로세스 수 한도(일반 계정)나 시간 제한(그룹째 종료)에서 멈춘다');
  r = await run('python', 'x=[0]*10**10\nprint(len(x))'); ok(!r.j.ok && /MemoryError/.test(r.j.err), '메모리 폭주는 오류로 끝난다');
  r = await run('js', 'const a=[];while(true)a.push(new Array(1e6).fill(1))'); ok(!r.j.ok && !r.j.timedOut || r.j.timedOut, '메모리를 끝없이 써도 서버가 산다');
  r = await run('python', 'print("a"*100000)'); ok(r.j.truncated && r.j.out.length <= 4000, '출력은 4천 자에서 자른다');
  // 입력 검사·환경
  eq((await run('ruby', 'puts 1')).status, 400, '모르는 언어'); eq((await run('js', '')).status, 400, '빈 코드'); eq((await run('js', 'x'.repeat(7000))).status, 413, '너무 긴 코드'); eq((await run('js', 'x'.repeat(6001))).status, 400, '6천 자 넘는 코드');
  r = await run('python', 'import os\nprint(sorted(os.environ))'); ok(!/ORACLE|TOKEN|SECRET|PG/i.test(r.j.out), '환경변수에 비밀 값이 없다: ' + r.j.out.trim());
  r = await run('python', 'import os\nprint(os.getcwd().startswith("/tmp/tl-run-") or os.getcwd().startswith(os.environ.get("TMPDIR","/tmp")))'); ok(r.j.ok, '새 임시 폴더에서 돈다');
  // 한도: 같은 사람이 동시에 둘은 못 연다, 다른 사람은 가능
  const [a, b] = await Promise.all([run('python', 'import time\ntime.sleep(0.5)\nprint(1)'), run('python', 'print(2)')]);
  ok([a.status, b.status].sort().join() === '200,429', '같은 사람 동시 실행은 하나만');
  ok((await run('python', 'print(3)', U2)).status === 200, '다른 사람은 열 수 있다');
  // 샌드박스를 못 만드는 서버면 코드를 돌리지 않고 닫는다
  const fake = mkdtempSync(tmpdir() + '/tl-fake-') + '/unshare'; writeFileSync(fake, '#!/bin/sh\necho "unshare: unshare failed: Operation not permitted" >&2\nexit 1\n'); chmodSync(fake, 0o755);   // 새 공간을 못 만드는 서버 흉내
  const bad = (await import('./tools/run.js')).default({}, { unshare: fake });
  const hub4 = createHub({ token: TOKEN, tools: [bad] }); await new Promise((rr) => hub4.server.listen(0, '127.0.0.1', rr));
  const rr = await new Promise((res) => { const q = http.request({ host: '127.0.0.1', port: hub4.server.address().port, method: 'POST', path: '/t/run/', headers: { authorization: 'Bearer ' + TOKEN, 'x-tool-user': U1 } }, (x) => { let d = ''; x.on('data', (c) => d += c); x.on('end', () => res({ status: x.statusCode, j: JSON.parse(d) })); }); q.end(JSON.stringify({ lang: 'js', code: 'console.log(1)' })); });
  ok(rr.status === 503 && rr.j.error === 'sandbox', '샌드박스를 못 만들면 503 으로 닫는다(코드는 안 돈다)');
  await hub4.close(); await hub3.close();
}

// ── 내부 주소 차단 프록시 ──
{
  const echo = net.createServer((s) => s.on('data', (d) => s.write(Buffer.concat([Buffer.from('echo:'), d])))); await new Promise((r) => echo.listen(0, '127.0.0.1', r));
  const dialed = [];
  const px = createGuardProxy({ lookup: async (h) => ({ 'pub.test-a.com': ['93.184.216.34'], 'rebind.test-a.com': ['93.184.216.34', '10.0.0.8'], 'v6.test-a.com': ['fd00::1'], 'none.test-a.com': [] }[h] || ['93.184.216.34']), dial: (a) => { dialed.push(a); return net.connect({ host: '127.0.0.1', port: echo.address().port }); } });
  const pp = await px.listen();
  const raw = (txt, wait = 400) => new Promise((res) => { const s = net.connect(pp, '127.0.0.1', () => s.write(txt)); let d = ''; s.on('data', (c) => d += c); s.on('error', () => {}); setTimeout(() => { s.destroy(); res(d); }, wait); });
  const head = async (txt) => (await raw(txt)).split('\r\n')[0];
  ok((await head('CONNECT pub.test-a.com:443 HTTP/1.1\r\nHost: pub.test-a.com:443\r\n\r\n')).includes('200'), '공개 이름 CONNECT 는 통과');
  ok(dialed.includes('93.184.216.34'), '이름을 푼 주소로 직접 연결(다시 풀지 않는다)');
  { const s = net.connect(pp, '127.0.0.1'); const got = await new Promise((res) => { let d = ''; s.on('data', (c) => { d += c; if (d.includes('echo:hi')) res(d); }); s.write('CONNECT pub.test-a.com:443 HTTP/1.1\r\n\r\nhi'); setTimeout(() => res(d), 800); }); s.destroy(); ok(got.includes('echo:hi'), '터널로 데이터가 오간다(머리와 같이 온 데이터 포함)'); }
  for (const t of ['CONNECT 127.0.0.1:443 HTTP/1.1\r\n\r\n', 'CONNECT localhost:443 HTTP/1.1\r\n\r\n', 'CONNECT 10.0.0.5:443 HTTP/1.1\r\n\r\n', 'CONNECT 169.254.169.254:443 HTTP/1.1\r\n\r\n', 'CONNECT [::1]:443 HTTP/1.1\r\n\r\n', 'CONNECT pub.test-a.com:22 HTTP/1.1\r\n\r\n', 'CONNECT pub.test-a.com:5432 HTTP/1.1\r\n\r\n', 'CONNECT pub.test-a.com:80 HTTP/1.1\r\n\r\n', 'CONNECT metadata.google.internal:443 HTTP/1.1\r\n\r\n', 'CONNECT rebind.test-a.com:443 HTTP/1.1\r\n\r\n', 'CONNECT v6.test-a.com:443 HTTP/1.1\r\n\r\n', 'CONNECT none.test-a.com:443 HTTP/1.1\r\n\r\n', 'GET http://pub.test-a.com/ HTTP/1.1\r\nHost: pub.test-a.com\r\n\r\n', 'GET http://127.0.0.1:8791/health HTTP/1.1\r\n\r\n', 'garbage\r\n\r\n']) {
    const before = dialed.length; const h = await head(t);
    ok(/ (403|502) /.test(h) && dialed.length === before, '막는다: ' + t.split('\r\n')[0]);
  }
  await px.close(); echo.close();
}

// ── 진짜 크롬 ──
const findChrome = () => {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  try { const p = createRequire(import.meta.url)('playwright').chromium.executablePath(); if (existsSync(p)) return p; } catch (e) { /* 없음 */ }
  for (const base of [process.env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers'].filter(Boolean)) { try { for (const d of readdirSync(base).filter((x) => /^chromium-\d+$/.test(x))) { const p = base + '/' + d + '/chrome-linux64/chrome'; if (existsSync(p)) return p; } } catch (e) { /* 없음 */ } }
  return '';
};
const chrome = findChrome();
if (!chrome) console.log('oracle tools: 크롬이 없어 browser 도구 시험은 건너뜀');
else {
  const bt = (await import('./tools/browser.js')).default;
  const env = { CHROME_PATH: chrome, TOOLS_CHROME_ARGS: '--no-sandbox', TOOLS_BROWSER_MIN_KEEP: '500', TOOLS_BROWSER_MAX: '2' };
  const tool = await bt(env);
  const hub2 = createHub({ token: TOKEN, tools: [tool] });
  await new Promise((r) => hub2.server.listen(0, '127.0.0.1', r));
  const P2 = hub2.server.address().port;
  // Worker 의 fetch 를 이 허브로 돌린다(https://tools.test → 로컬). 웹소켓은 헤더를 실을 수 있는 ws 로 Cloudflare 의 r.webSocket 모양을 흉내 낸다.
  const realFetch = globalThis.fetch;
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
    return realFetch('http://127.0.0.1:' + P2 + u.pathname + u.search, { ...init, headers: h });
  };
  const WENV = { ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: BASE };
  const b1 = oracleBrowser(WENV, 'user-one'), b2 = oracleBrowser(WENV, 'user-two');

  const sid = await acquire(b1, 1000);
  ok(/^o_[0-9a-f]{24}$/.test(sid), '세션 번호는 o_ 로 시작(Worker 가 어느 쪽 브라우저인지 안다)');
  const conn = await connect(b1, sid);
  const pages = await conn.pages(); ok(pages.length >= 1, '처음 빈 창이 있다');
  const hits = []; const local = http.createServer((q, s) => { hits.push(q.url); s.end('secret'); }); await new Promise((r) => local.listen(0, '127.0.0.1', r));
  const page = await Page.attach(conn, pages[0].targetId);
  await page.init({ view: { width: 800, height: 600, deviceScaleFactor: 1 } });
  eq(await page.eval('1+1'), 2, '크롬에 명령이 닿는다');
  for (const target of ['http://127.0.0.1:' + local.address().port + '/x', 'http://localhost:' + local.address().port + '/x', 'https://127.0.0.1:' + local.address().port + '/x', 'http://[::1]:' + local.address().port + '/x']) { try { await page.goto(target, 8000); } catch (e) { /* 막혀서 실패해도 된다 */ } }
  await sleep(300);
  eq(hits.length, 0, 'Oracle 서버 안쪽 주소(127.0.0.1·localhost·::1)로는 크롬이 못 나간다');
  const body = await page.eval('document.body ? document.body.innerText : ""').catch(() => ''); ok(!/secret/.test(String(body)), '안쪽 서버의 글이 화면에 안 보인다');
  console.log('last url:', await page.url());
  // 다른 사람은 이 세션에 못 붙는다
  let other = ''; try { await connect(b2, sid); other = 'connected'; } catch (e) { other = String(e.message); }
  ok(/404/.test(other), '남의 세션은 404: ' + other);
  ok((await acquire(b2, 60000).then((x) => ({ x }), (e) => ({ e }))).x, '다른 사람은 새 세션을 연다(전체 2)');
  const third = await acquire(oracleBrowser(WENV, 'user-three'), 60000).then((x) => ({ x }), (e) => ({ e }));
  ok(third.e && third.e.status === 429, '전체 동시 한도를 넘으면 429(Worker 는 이때 Cloudflare 로 간다): ' + (third.e && third.e.message));
  // 끊으면 keep_alive 뒤에 정리, 그 안에는 다시 붙는다
  page.dispose(); conn.close(); await sleep(150);
  const again = await connect(b1, sid); ok((await again.pages()).length >= 1, '끊어도 keep_alive 안에는 다시 붙는다'); again.close();
  eq(tool.sessions.size, 2, '세션 둘'); await sleep(1600);
  eq([...tool.sessions.keys()].includes(sid), false, 'keep_alive 가 지나면 크롬을 정리한다');
  // Browser.close 로 끝내면 자리도 돌아온다
  const sid3 = await acquire(oracleBrowser(WENV, 'user-three'), 60000).catch(() => '');
  const c3 = sid3 && await connect(oracleBrowser(WENV, 'user-three'), sid3); ok(!!sid3, '자리가 반환돼 새로 열 수 있다');
  if (c3) { await c3.closeBrowser(); await sleep(500); ok(!tool.sessions.has(sid3), 'Browser.close 하면 세션이 사라진다'); }
  await hub2.close(); local.close(); globalThis.fetch = realFetch;
  ok(tool.sessions.size === 0, '서버를 끄면 크롬이 모두 정리된다');
}
await hub.close();
console.log('oracle tools: ' + n + ' checks ok');
process.exit(0);
