'use strict';
// 실행: node test/locked.test.js   (Playwright 크롬이 있어야 한다)
// 로그인 전 잠긴 메뉴: 프로젝트·감시와 알림에 자물쇠가 보이고, 누르면 이유가 적힌 로그인 창이 뜬다. 로그인하면 잠금이 풀린다.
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
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.goto(url);
  await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });

  for (const id of ['projNav', 'watchBtn']) {
    ok(await page.locator('#' + id).isVisible(), id + ' 로그인 전에도 보인다');
    ok(await page.locator('#' + id + '.locked .lk').count() === 1, id + ' 자물쇠 표시');
    ok(/로그인하면 쓸 수 있어요/.test(await page.getAttribute('#' + id, 'aria-label')), id + ' 읽어 주는 이름에 잠김 안내');
  }
  await page.click('#projNav');
  ok(await page.locator('.lg-sheet').isVisible(), '프로젝트를 누르면 로그인 창');
  ok((await page.locator('.lg-back').innerText()).includes('프로젝트는 로그인하면 쓸 수 있어요.'), '이유 한 줄이 보인다');
  ok(await page.locator('#projectsScreen:visible, .proj-screen:visible').count() === 0, '프로젝트 화면은 열리지 않는다');
  await page.keyboard.press('Escape');
  ok(await page.locator('.lg-sheet').count() === 0, 'Esc로 닫힘');

  await page.click('#watchBtn');
  ok((await page.locator('.lg-back').innerText()).includes('감시와 알림은 로그인하면'), '감시도 이유와 함께 로그인 창');
  await page.keyboard.press('Escape');

  // 로그인 상태가 되면 잠금이 풀리고 원래 숨김 상태가 돌아온다
  await page.evaluate(() => { window.__st = TaloricAuth.state; TaloricAuth.state = () => Object.assign({}, window.__st(), { signedIn: true }); TaloricLocked.sync(); });
  ok(await page.locator('.ni.locked').count() === 0 && await page.locator('.lk-wrap').count() === 0, '로그인하면 자물쇠가 사라진다');
  ok(!(await page.getAttribute('#projNav', 'aria-label')) || !/로그인하면/.test(await page.getAttribute('#projNav', 'aria-label')), '이름 복원');
  await page.evaluate(() => { TaloricAuth.state = window.__st; TaloricLocked.sync(); });
  ok(await page.locator('#projNav.locked').count() === 1, '로그아웃하면 다시 잠긴다');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('locked ok (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
