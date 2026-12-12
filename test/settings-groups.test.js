'use strict';
// 실행: node test/settings-groups.test.js   (Playwright 크롬이 있어야 한다)
// 설정 창: 항목이 몇 개의 탭(묶음)으로 묶여 보이는지, 묶음 안 순서, 다른 곳이 더하는 항목, 이동(go), 없앤 스위치를 진짜 화면에서 본다.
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
  const open = async (opts) => {
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(url);
    await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });
    return page;
  };
  const tabs = (p) => p.evaluate(() => [...document.querySelectorAll('#settingsTabs [role=tab]')].map((t) => t.textContent));
  const shown = (p) => p.evaluate(() => [...document.querySelectorAll('#settingsPanes .pane')].filter((x) => !x.hidden).map((x) => x.getAttribute('data-title')));

  const page = await open({ viewport: { width: 1100, height: 800 } });
  await page.click('#settingsBtn');
  const t = await tabs(page);
  ok(t[0] === '계정' && t[1] === '화면' && t.includes('답변') && t.includes('기억·활동') && t.includes('계정') && t.length <= 7, '탭은 몇 개의 묶음뿐: ' + t.join(','));
  ok(!t.includes('관리자'), '관리자는 주인이 아니면 탭도 없다');
  ok((await shown(page)).join() === '화면', '계정이 맨 위 탭이어도 처음에는 화면 묶음');

  await page.click('#tab-g-answer');
  const sh = await shown(page);
  ok(sh.includes('답변 평가') && !sh.includes('폴더') && !sh.includes('사이트 소식'), '답변 탭: 설정을 줄여서 평가만 남는다: ' + sh.join(','));
  ok(await page.evaluate(() => document.querySelectorAll('#settingsPanes .pane.sub:not([hidden])').length === document.querySelectorAll('#settingsPanes .pane:not([hidden])').length - 1), '첫 항목 빼고 구분선');
  ok(await page.evaluate(() => !document.getElementById('filesSw') && !document.getElementById('intentSw') && !document.getElementById('baSw') && !document.getElementById('codeSw') && !document.getElementById('confSw')), '없앤 스위치가 없다');
  ok(await page.getAttribute('#tab-g-answer', 'aria-selected') === 'true' && await page.getAttribute('#tab-g-look', 'aria-selected') === 'false', '고른 탭만 선택됨');

  // 묶음 안 순서: 기억 → 목표 → … 가 정해 둔 순서로, 나중에 더한 항목도 그 자리로
  await page.evaluate(() => { window.__box = TaloricSettings.addSection('프로젝트'); window.__g = TaloricSettings.addSection('목표'); });
  await page.click('#tab-g-memory');
  const mem = await shown(page);
  ok(mem.join() === '기억,목표,프로젝트,활동 기록', '정해 둔 순서로 놓인다: ' + mem.join());
  await page.evaluate(() => { TaloricSettings.removeSection(window.__box); TaloricSettings.removeSection(window.__g); });
  ok((await shown(page)).join() === '기억,활동 기록', '항목을 치우면 그 항목만 사라진다');
  await page.evaluate(() => { window.__x = TaloricSettings.addSection('관리자'); });
  ok((await tabs(page)).includes('관리자') && (await tabs(page)).slice(-1)[0] === '관리자', '관리자 항목이 생기면 마지막 탭으로 나온다');
  await page.evaluate(() => TaloricSettings.removeSection(window.__x));
  ok(!(await tabs(page)).includes('관리자'), '치우면 탭도 사라진다');
  await page.evaluate(() => { window.__y = TaloricSettings.addSection('새 기능'); });
  ok((await tabs(page)).includes('기타'), '표에 없는 제목은 기타 묶음');
  await page.evaluate(() => TaloricSettings.removeSection(window.__y));

  // 다른 곳에서 항목으로 바로 이동
  await page.keyboard.press('Escape');
  ok(await page.evaluate(() => TaloricSettings.go('답변 평가')), 'go: 답변 평가');
  ok(await page.locator('#settingsModal').isVisible() && (await shown(page)).includes('답변 평가') && await page.getAttribute('#tab-g-answer', 'aria-selected') === 'true', 'go 가 창을 열고 그 항목의 묶음을 고른다');
  ok(!(await page.evaluate(() => TaloricSettings.go('없는 항목'))), '없는 제목은 false');

  // 키보드: 화살표, Home/End, Esc, 포커스는 창 안에서만
  await page.focus('#tab-g-look'); await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.activeElement.id === 'tab-g-answer'), '아래 화살표');
  await page.keyboard.press('End'); const last = await page.evaluate(() => document.activeElement.id);
  await page.keyboard.press('Home');
  ok(last !== 'tab-g-account' && await page.evaluate(() => document.activeElement.id === 'tab-g-account'), 'End 와 Home(맨 위는 계정)');
  await page.keyboard.press('Escape');
  ok(await page.locator('#settingsModal').isHidden(), 'Esc 로 닫힘');

  // 폰: 탭이 위쪽 한 줄, 내용은 이어서 스크롤
  const ph = await open({ viewport: { width: 390, height: 780 } });
  await ph.click('#burger'); await ph.click('#settingsBtn'); await ph.click('#tab-g-answer');
  ok(await ph.evaluate(() => { const tb = document.getElementById('settingsTabs'); return tb.scrollWidth <= tb.clientWidth + 2 || getComputedStyle(tb).overflowX === 'auto'; }), '폰: 탭 한 줄(넘치면 옆으로 밀기)');
  ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '폰: 가로 스크롤 없음');

  // 글로 부르는 열기(브라우저 동작)도 묶음으로 간다
  const p3 = await open({ viewport: { width: 1100, height: 800 } });
  ok(await p3.evaluate(() => { var S = TaloricSettings; return S.go('화면'); }) && await p3.getAttribute('#tab-g-look', 'aria-selected') === 'true', '화면 항목으로 이동');

  assert.deepStrictEqual(errors, [], '콘솔 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('settings-groups browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
