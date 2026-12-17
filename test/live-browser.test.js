'use strict';
// 실행: node test/live-browser.test.js   (Playwright 크롬 필요. 켜 둔 사람에게만 「지금 판」 띠가 뜨고, 장면을 누르면 그 장면을 걸고 되묻는다. Supabase 는 가짜)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('live-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_AUTH = `
(function () {
  var st = { signedIn: true, ff: true, name: '감자', uid: 'u1' }, ls = [];
  window.__emit = function () { ls.forEach(function (f) { f(st); }); };
  window.TaloricAuth = { init: function () {}, state: function () { return st; }, onChange: function (f) { ls.push(f); }, token: function () { return Promise.resolve('t'); }, client: function () { return Promise.resolve({ rpc: function () { return Promise.resolve({ data: null, error: { message: 'no' } }); } }); },
    logout: function () { return Promise.resolve(); }, login: function () { return Promise.resolve(); }, loginFF: function () { return Promise.resolve(); }, loginFFTab: function () { return true; } };
})();`;
const LIVE = { v: 1, now: [{ g: 'stickseum', s: 'abc12345', st: { 킬: 3, 체력: '80%' }, u: 2, a: 125, e: false }],
  ev: [{ g: 'stickseum', s: 'abc12345', q: 0, t: 125, k: 'start', l: '시작', d: {} }, { g: 'stickseum', s: 'abc12345', q: 1, t: 60, k: 'kill', l: '킬', d: {} }, { g: 'stickseum', s: 'abc12345', q: 2, t: 20, k: 'death', l: '죽음', d: { 남은목숨: 1 } }] };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const errors = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH }));
  let calls = 0, body = LIVE, buddy = [], clears = 0;
  await ctx.route('**/rest/v1/rpc/**', (r) => {
    const u = r.request().url();
    if (/taloric_live_get/.test(u)) { calls++; return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) }); }
    if (/taloric_live_buddy/.test(u)) { buddy.push(r.request().postData()); return r.fulfill({ contentType: 'application/json', body: 'true' }); }
    if (/taloric_live_clear/.test(u)) { clears++; return r.fulfill({ contentType: 'application/json', body: 'true' }); }
    return r.fulfill({ contentType: 'application/json', body: 'null', status: 404 });
  });
  // 1) 내 활동이 꺼져 있으면(힌트 없음) 서버를 부르지 않고 띠도 없다
  const off = await ctx.newPage();
  await off.goto(base, { waitUntil: 'load' }); await off.waitForTimeout(2500);
  ok(calls === 0, '꺼져 있으면 부르지 않음'); ok(await off.$eval('#liveStrip', (e) => e.hidden).catch(() => true), '띠 없음');
  // 1-2) 게임 곁이 켜져 있는 동안은 「내 활동」이 꺼져 있어도 지금 하는 판을 읽고, 끄면 닫고 올라간 기록을 지운다
  ok(await off.evaluate(() => typeof TaloricLive.buddy === 'function'), 'buddy 가 있다');
  await off.evaluate(() => TaloricLive.buddy(true));
  ok(buddy.length === 1 && /"p_on":true/.test(buddy[0]), '게임 곁 켬을 서버에 알림: ' + buddy.join('|'));
  const vw = await off.evaluate(() => TaloricLive.fetchView().then((g) => g && g.g));
  ok(vw === 'stickseum', '게임 곁이 켜져 있으면 내 활동이 꺼져 있어도 기록을 읽는다: ' + vw);
  await off.evaluate(() => TaloricLive.buddy(false));
  ok(buddy.length === 2 && /"p_on":false/.test(buddy[1]), '게임 곁 끔을 서버에 알림');
  ok(clears === 1, '내 활동이 꺼져 있으면 끝날 때 올라간 기록을 지움: ' + clears);
  ok(await off.evaluate(() => TaloricLive.fetchView()) === null, '끄면 다시 읽지 않는다');
  await off.close();
  // 2) 켜져 있으면 띠가 뜬다
  const page = await ctx.newPage();
  await page.addInitScript(() => { try { localStorage.setItem('taloric.v1.activity', '1'); } catch (e) {} });
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForSelector('#liveStrip:not([hidden])', { timeout: 8000 });
  ok(/Stickseum · 하는 중/.test(await page.textContent('#liveStrip .gb-live')), '게임 이름과 하는 중');
  ok((await page.textContent('#liveStrip .lv-state')) === '킬 3 · 체력 80%', '지금 상태');
  const evs = await page.$$eval('#liveStrip .lv-b', (bs) => bs.map((b) => b.textContent));
  ok(evs.join('|') === '00:00시작|01:05킬|01:45죽음', '장면 시간순: ' + evs.join('|'));
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'live-desk.png') }); }
  // 3) 장면을 누르면 그 장면을 걸고 되묻는다(보내는 글을 가로챈다)
  await page.evaluate(() => { window.__sent = ''; TaloricApp.resend = function (t) { window.__sent = t; return true; }; });
  await page.click('#liveStrip .lv-b >> nth=2');
  const sent = await page.evaluate(() => window.__sent);
  ok(/Stickseum 01:45 "죽음" 장면/.test(sent), '되묻는 말: ' + sent);
  // 4) 끝난 판은 남아 있고 닫기를 누르면 사라진다
  body = { v: 1, now: [{ g: 'stickseum', s: 'abc12345', st: {}, u: 90, a: 200, e: true }], ev: LIVE.ev };
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => /방금 끝난 판/.test((document.querySelector('#liveStrip .gb-live') || {}).textContent || ''), null, { timeout: 8000 });
  ok(true, '끝난 판 표시');
  await page.click('#liveStrip .gb-bar .btn');
  ok(await page.$eval('#liveStrip', (e) => e.hidden), '닫기');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('live-browser: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
