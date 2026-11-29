'use strict';
// 실행: node test/sitewatch.test.js   (Playwright 크롬이 있어야 한다. 서버(Supabase)는 가짜로 바꿔 끼운다)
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
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  const tabs = () => page.evaluate(() => Array.from(document.querySelectorAll('#settingsPanes .pane')).map((p) => p.getAttribute('data-title')));
  ok(!(await tabs()).includes('사이트 소식'), '로그인 전에는 사이트 소식 탭이 없다');

  // 가짜 서버를 끼우고 sitewatch.js 를 다시 실행한다
  await page.evaluate(() => {
    window.__rpc = [];
    const topics = [{ topic: 'beaconfall', label: 'Beaconfall', doc_count: 264 }, { topic: 'new-games', label: '새 게임 공개', doc_count: 0 }, { topic: 'tools', label: '도구', doc_count: 120 }];
    const subs = [{ topic: 'tools' }];
    const q = (rows) => { const o = { select: () => o, order: () => o, then: (res) => res({ data: rows, error: null }) }; return o; };
    window.__fail = null;
    TaloricAuth.state = () => ({ signedIn: true });
    TaloricAuth.client = () => Promise.resolve({
      from: (t) => q(t === 'taloric_site_topics' ? topics : subs),
      rpc: (name, args) => { window.__rpc.push([name, args]); return Promise.resolve(window.__fail ? { error: { message: window.__fail } } : { error: null }); }
    });
  });
  await page.addScriptTag({ url: url + 'js/sitewatch.js?again=1' });
  await page.waitForFunction(() => !!document.querySelector('#settingsPanes .pane[data-title="사이트 소식"]'));
  ok(true, '로그인하고 표가 있으면 사이트 소식 탭이 생김');
  await page.click('#settingsBtn');
  await page.click('#tab-g-watch');
  const rows = await page.$$eval('.pane[data-title="사이트 소식"] .sw', (b) => b.map((x) => [x.getAttribute('aria-label'), x.getAttribute('aria-checked')]));
  ok(rows.length === 3 && rows[0][0].startsWith('새 게임 공개'), '새 게임 공개가 맨 위: ' + JSON.stringify(rows));
  ok(rows.find((r) => r[0].startsWith('도구'))[1] === 'true' && rows.find((r) => r[0].startsWith('Beaconfall'))[1] === 'false', '구독한 주제만 켜져 있음');
  ok((await page.textContent('.pane[data-title="사이트 소식"] .sw-count')).includes('1 / 8'), '개수 표시');

  await page.click('.pane[data-title="사이트 소식"] .sw[aria-label^="Beaconfall"]');
  // 켜기는 비용이 드는 일이라 먼저 보여 주고 승인을 받는다(js/actions.js)
  await page.waitForSelector('.act-back .act-card');
  ok((await page.textContent('.act-card')).includes('Beaconfall'), '켜기 전에 승인 창이 먼저 뜸');
  ok(await page.evaluate(() => window.__rpc.length) === 0, '승인 전에는 서버를 부르지 않음');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForFunction(() => document.querySelector('.pane[data-title="사이트 소식"] .sw[aria-label^="Beaconfall"]').getAttribute('aria-checked') === 'true');
  ok(JSON.stringify(await page.evaluate(() => window.__rpc[0])) === JSON.stringify(['taloric_site_subscribe', { p_topic: 'beaconfall', p_on: true }]), '켜면 서버 함수를 부름');
  ok((await page.textContent('.pane[data-title="사이트 소식"] .sw-count')).includes('2 / 8'), '개수가 늘어남');

  await page.evaluate(() => { window.__fail = 'taloric_limit'; });
  await page.click('.pane[data-title="사이트 소식"] .sw[aria-label^="새 게임"]');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForFunction(() => /8곳까지/.test(document.querySelector('.pane[data-title="사이트 소식"] .wp-msg').textContent));
  ok(await page.getAttribute('.pane[data-title="사이트 소식"] .sw[aria-label^="새 게임"]', 'aria-checked') === 'false', '한도를 넘으면 켜지지 않고 안내함');

  // 끄기는 가벼운 일: 승인 창 없이 바로 하고 "되돌리기" 토스트가 뜬다
  await page.evaluate(() => { window.__fail = null; window.__rpc.length = 0; });
  await page.click('.pane[data-title="사이트 소식"] .sw[aria-label^="도구"]');
  await page.waitForSelector('.act-toast:not([hidden])');
  ok(await page.$('.act-back') === null, '끄기에는 승인 창이 없음');
  ok(JSON.stringify(await page.evaluate(() => window.__rpc[0])) === JSON.stringify(['taloric_site_subscribe', { p_topic: 'tools', p_on: false }]), '끄면 서버 함수를 부름');
  await page.click('.act-toast .fp-btn');
  await page.waitForFunction(() => window.__rpc.filter((r) => r[0] === 'taloric_site_subscribe').length >= 2);
  ok(JSON.stringify(await page.evaluate(() => window.__rpc.filter((r) => r[0] === 'taloric_site_subscribe')[1])) === JSON.stringify(['taloric_site_subscribe', { p_topic: 'tools', p_on: true }]), '되돌리기는 다시 켜는 함수를 부름');
  await page.waitForFunction(() => document.querySelector('.pane[data-title="사이트 소식"] .sw[aria-label^="도구"]').getAttribute('aria-checked') === 'true');
  ok(true, '되돌리면 화면 스위치도 다시 켜짐');

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('sitewatch ok (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
