'use strict';
// 실행: node test/login-settings.test.js   (Playwright 크롬이 있어야 한다. 서버(Supabase)는 404 로 바꿔 끼운다)
// 로그아웃 상태의 기본 동작: 사이드바 로그인 단추, 설정 > 계정 > 로그인, 화면 탭의 테마와 글자 크기가 실제로 적용되는지 확인한다.
// 또 오래된 app.js 가 캐시에 남아 있을 때 쓰던 빈 자리(#watchOpen, #folderOpen, #watchOpenNote)가 HTML 에 있는지 본다.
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
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.goto(url);
  await page.waitForTimeout(500);
  ok(await page.locator('#sideLogin').isVisible(), '로그아웃: 사이드바에 로그인 단추가 보인다');
  ok(await page.evaluate(() => ['watchOpen', 'folderOpen', 'watchOpenNote'].every((id) => { const e = document.getElementById(id); return e && e.closest('[hidden]'); })), '오래된 app.js 용 빈 자리가 숨은 채로 있다');
  await page.click('#sideLogin');
  await page.waitForSelector('.lg-back');
  ok(true, '사이드바 로그인 단추가 로그인 창을 연다');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.lg-back'));
  await page.click('#settingsBtn'); await page.click('#tab-g-account'); await page.click('#loginBtn');
  await page.waitForSelector('.lg-back');
  ok(true, '설정 > 계정 > 로그인이 로그인 창을 연다');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.lg-back'));
  await page.click('#tab-g-look');
  await page.click('label.seg-opt:has-text("밝게")');
  ok(await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'light' && localStorage.getItem('taloric.v1.theme') === 'light'), '테마를 바꾸면 바로 적용되고 저장된다');
  await page.click('label.seg-opt:has-text("크게")');
  ok(await page.evaluate(() => document.documentElement.getAttribute('data-fs') === 'l'), '글자 크기가 바로 적용된다');
  assert.deepStrictEqual(errors, [], '콘솔 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('login-settings.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
