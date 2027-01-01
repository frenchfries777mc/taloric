'use strict';
// 실행: node test/attend-browser.test.js   (Playwright 크롬 필요. 로그인하고 들어오면 taloric_attend 를 한 번 부르고 알림·사이드바 표시를 확인한다. Supabase 는 가짜)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('attend-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// 가짜 로그인: 같은 날 두 번째부터는 got 0 (서버 동작을 흉내)
const FAKE_AUTH = `
(function () {
  var st = { signedIn: true, ff: true, name: '감자', uid: 'u1' }, ls = [], calls = 0, coins = 100, streak = 6, fail = false;
  window.__calls = function () { return calls; };
  window.__streak = function (s, c) { streak = s; coins = c; };
  window.__fail = function (f) { fail = f; };
  var client = { rpc: function (name) {
    if (name !== 'taloric_attend') return Promise.resolve({ data: null, error: { message: 'no' } });
    calls++;
    if (fail) return Promise.resolve({ data: null, error: { message: 'down' } });
    if (calls === 1 || window.__newDay) { window.__newDay = false; streak++; var got = streak % 7 === 0 ? 25 : 10; coins += got; return Promise.resolve({ data: [{ coins: coins, got: got, streak: streak }], error: null }); }
    return Promise.resolve({ data: [{ coins: coins, got: 0, streak: streak }], error: null });
  } };
  window.__emit = function () { ls.forEach(function (f) { f(st); }); };
  window.__out = function () { st.signedIn = false; ls.forEach(function (f) { f(st); }); };
  window.TaloricAuth = { init: function () {}, state: function () { return st; }, onChange: function (f) { ls.push(f); }, token: function () { return Promise.resolve('t'); }, client: function () { return Promise.resolve(client); }, recheck: function () { return Promise.resolve(true); },
    logout: function () { return Promise.resolve(); }, login: function () { return Promise.resolve(); }, loginFF: function () { return Promise.resolve(); }, loginFFTab: function () { return true; } };
})();`;
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const errors = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH }));
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForSelector('.att-toast', { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('.att-n') && document.querySelector('.att-n').textContent === '+25', null, { timeout: 5000 });
  ok((await page.textContent('.att-s')) === '7일 연속', '7일째 카드');
  ok(await page.$$eval('.att-days i.on', (a) => a.length) === 7, '7칸 모두 채움');
  ok(await page.evaluate(() => document.querySelector('.att-toast').parentNode.id === 'composer'), '채팅 입력창 안에 붙음');
  const tb = await page.$eval('.att-toast', (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }), pb = await page.$eval('.pill', (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; });
  ok(Math.abs(tb - pb) < 2, '채팅바 가로 가운데: ' + tb + ' / ' + pb);
  ok((await page.textContent('#sideCoin')) === '코인 125 · 연속 7일', '사이드바 표시');
  ok(await page.evaluate(() => __calls()) === 1, '처음 한 번만 호출');
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'attend-desk.png') }); }
  // 같은 날 다시 알려도(동시 포함) 서버를 또 부르지 않는다
  await page.evaluate(() => { __emit(); __emit(); __emit(); });
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => __calls()) === 1, '같은 날 중복 호출 없음');
  // 알림은 시간이 지나면 사라진다
  await page.waitForSelector('.att-toast', { state: 'detached', timeout: 7000 });
  ok(true, '알림 사라짐');
  // 로그아웃하면 표시가 사라지고, 다시 로그인하면 서버에 한 번 더 물어 본다(이미 받은 날이라 알림 없음)
  await page.evaluate(() => __out());
  ok(await page.$eval('#sideCoin', (e) => e.hidden), '로그아웃하면 숨김');
  await page.evaluate(() => { const s = TaloricAuth.state(); s.signedIn = true; __emit(); });
  await page.waitForFunction(() => document.getElementById('sideCoin').textContent === '코인 125 · 연속 7일');
  ok(await page.evaluate(() => __calls()) === 2, '재로그인 뒤 한 번 더');
  ok(!(await page.$('.att-toast')), '이미 받은 날은 알림 없음');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('attend-browser: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
