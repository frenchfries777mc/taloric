'use strict';
// 실행: node test/sidebar.test.js   (Playwright 크롬이 있어야 한다)
// 왼쪽 메뉴 틀: 메뉴 항목, 접기/펴기(기억), 폰 서랍, 기존 버튼(새 대화, 감시와 예약)이 그대로 동작하는지 진짜 화면에서 본다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('sidebar: Playwright 가 없어 건너뜀'); process.exit(0); }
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
  const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' }); };

  // ---- 컴퓨터 화면 ----
  const page = await open({ viewport: { width: 1100, height: 760 } });
  const names = await page.evaluate(() => [...document.querySelectorAll('#sideNav .ni')].filter((b) => !b.hidden).map((b) => b.textContent.trim()));
  ok(names.join() === '새 대화,프로젝트,스킬,AI 회의,감시와 예약' && await page.evaluate(() => ['projNav', 'meetNav', 'watchBtn'].every((id) => document.getElementById(id).classList.contains('locked'))), '로그인 전 메뉴: 새 대화, 스킬, 그리고 잠긴 프로젝트·AI 회의·감시와 예약: ' + names);
  ok(await page.evaluate(() => !!document.querySelector('#sideScroll #history') && document.getElementById('sideNav').compareDocumentPosition(document.getElementById('sideScroll')) & Node.DOCUMENT_POSITION_FOLLOWING), '메뉴 아래에 지난 대화 영역');
  const w0 = await page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().width);
  ok(w0 > 150, '펼친 너비 ' + w0);
  ok(await page.evaluate(() => document.getElementById('foldBtn').getAttribute('aria-expanded') === 'true'), '접기 버튼: 펼침 상태');
  // 대화를 하나 만들어 둔다
  await page.fill('#input', '안녕하세요 반가워요'); await page.click('#sendBtn');
  await page.waitForSelector('.msg.bot');
  ok(await page.locator('#history .conv').count() === 1, '지난 대화 목록');
  // 접기
  await page.click('#foldBtn');
  const w1 = await page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().width);
  ok(w1 < 80, '접힌 너비 ' + w1);
  ok(await page.evaluate(() => document.getElementById('foldBtn').getAttribute('aria-expanded') === 'false' && /펼치기/.test(document.getElementById('foldBtn').getAttribute('aria-label'))), '접으면 버튼이 펼치기로 바뀐다');
  ok(!(await page.locator('#history').isVisible()) && !(await page.locator('#newBtn .nm').isVisible()), '접으면 글자와 목록이 숨는다');
  ok(await page.locator('#newBtn').isVisible() && await page.locator('#settingsBtn').isVisible(), '새 대화와 설정 버튼은 아이콘으로 남는다');
  await shot(page, 'sidebar-rail');
  // 접은 채로도 새 대화가 된다
  await page.click('#newBtn');
  ok(await page.locator('#empty').isVisible(), '접은 상태에서 새 대화');
  // 새로고침하면 접힌 채로
  await page.reload();
  ok(await page.evaluate(() => document.getElementById('app').classList.contains('railed')), '접힌 상태가 기억된다');
  // 펴기
  await page.click('#foldBtn');
  ok(await page.locator('#history').isVisible() && (await page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().width)) > 150, '다시 펴면 원래대로');
  ok(await page.evaluate(() => localStorage.getItem('taloric.v1.sidebar') === 'open'), '펼침도 기억');
  await shot(page, 'sidebar-open');
  // 감시와 예약은 메뉴 안으로 옮겼지만 같은 단추다(로그인 전에는 숨김, watch.js 가 보이게 하면 보인다)
  ok(await page.evaluate(() => { const b = document.getElementById('watchBtn'); return b.closest('#sideNav') && b.classList.contains('locked') && !!b.querySelector('#watchBadge') && b.getAttribute('aria-controls') === 'watchPanel'; }), '감시와 예약 단추가 메뉴 안에 있다');
  await page.evaluate(() => { document.getElementById('watchBtn').hidden = false; document.getElementById('watchBtn').setAttribute('aria-expanded', 'true'); document.getElementById('watchPanel').hidden = false; });
  ok(await page.locator('#watchBtn').isVisible() && /감시와 예약/.test(await page.locator('#watchBtn').innerText()), '감시와 예약이 보이면 메뉴 글자로 나온다');
  await shot(page, 'sidebar-watch');
  await page.click('#newBtn');
  ok(await page.evaluate(() => document.getElementById('watchPanel').hidden), '새 대화를 누르면 감시 화면이 닫힌다');
  await page.close();

  // ---- 폰 화면: 접기 버튼이 없고 서랍으로 열린다 ----
  const ph = await open({ viewport: { width: 390, height: 760 } });
  ok(!(await ph.locator('#foldBtn').isVisible()), '폰에는 접기 버튼이 없다');
  ok(!(await ph.locator('#sidebar').isVisible()), '폰: 서랍은 닫혀 있다');
  await ph.click('#burger'); await ph.waitForTimeout(400);
  ok(await ph.locator('#sidebar').isVisible() && await ph.locator('#newBtn .nm').isVisible(), '폰: 서랍에 글자 메뉴');
  await shot(ph, 'sidebar-phone-drawer');
  await ph.click('#newBtn');
  await ph.waitForTimeout(400);
  ok(!(await ph.locator('#sidebar').isVisible()), '새 대화를 누르면 서랍이 닫힌다');
  // 컴퓨터에서 접어 둔 상태가 폰 서랍에는 영향이 없다
  await ph.evaluate(() => localStorage.setItem('taloric.v1.sidebar', 'rail'));
  await ph.reload(); await ph.click('#burger'); await ph.waitForTimeout(400);
  ok(await ph.locator('#newBtn .nm').isVisible(), '폰: 접힘 기억이 서랍을 줄이지 않는다');
  await ph.close();

  await browser.close(); srv.close();
  assert.deepStrictEqual(errors, [], '콘솔 오류: ' + errors.join(' | '));
  console.log('sidebar browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
