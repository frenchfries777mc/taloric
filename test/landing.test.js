'use strict';
// 실행: node test/landing.test.js   (Playwright 크롬이 있어야 한다)
// 로그인 전 첫 화면: 처음 오면 보이고, NO THANKS 로 이 탭에서만 닫히고, 로그인 흔적이 있으면 안 보인다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));

  await page.goto(base);
  ok(await page.locator('#landing').isHidden(), '자동화 브라우저에서는 건너뛴다');
  await page.goto(base + '?landing=1');
  ok(await page.locator('#landing').isVisible(), '처음 오면 첫 화면이 보인다');
  ok(await page.locator('#app[inert]').count() === 1, '뒤의 채팅은 눌리지 않는다');
  await page.click('#landingGo');
  ok(await page.locator('.lg-sheet').isVisible(), 'SIGN IN 은 로그인 창을 연다');
  await page.keyboard.press('Escape');
  ok(await page.locator('#landing').isVisible(), '로그인 창만 닫으면 첫 화면 그대로');
  await page.click('#landingNo');
  ok(await page.locator('#landing').isHidden(), 'NO THANKS 로 닫힌다');
  ok(await page.locator('#app[inert]').count() === 0, '채팅이 다시 눌린다');
  await page.goto(base + '?landing=1');
  ok(await page.locator('#landing').isHidden(), '같은 탭에서는 다시 안 뜬다');
  const p2 = await ctx.newPage();
  await p2.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await p2.goto(base + '?landing=1');
  ok(await p2.locator('#landing').isVisible(), '새 탭에서는 다시 뜬다');
  await p2.evaluate(() => localStorage.setItem('sb-kebsbuvuutilitwlvxzv-auth-token', '{}'));
  await p2.goto(base + '?landing=1');
  ok(await p2.locator('#landing').isHidden(), '로그인한 흔적이 있으면 안 뜬다');
  ok(errors.length === 0, '오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('landing ok (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
