'use strict';
// 실행: node test/suggest.test.js   (Playwright 크롬 필요. 서버는 가짜) 서고 자동완성: 글 합치기, 목록 뜨기, 키보드, 고르면 질문에 들어감
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const S = require('../js/suggest.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
ok(S.pickText({ group: '비콘폴(Beaconfall)', label: '6. 몬스터' }) === '비콘폴(Beaconfall) 몬스터', '순서 번호는 뗀다');
ok(S.pickText({ group: '이순신', label: '' }) === '이순신', '묶음만');
ok(S.merge('비콘', '비콘', '비콘폴 몬스터') === '비콘폴 몬스터 ', '통째로 바꾼다');
ok(S.merge('이거 몬스', '몬스', '비콘폴 몬스터') === '이거 비콘폴 몬스터 ', '끝말만 바꾼다');
ok(S.merge('다른 글', '없는말', '이순신') === '이순신 ', '못 찾으면 통째로');
ok(S.show('비콘') && !S.show('비') && !S.show('/스킬') && !S.show('가\n나') && !S.show('가'.repeat(61)), '목록을 띄울 입력');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
(async () => {
  const { chromium } = require('playwright');
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const asked = [];
  await page.route('**/suggest', async (route) => {
    const q = JSON.parse(route.request().postData()).q; asked.push(q);
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ term: q, items: [
      { title: '비콘폴(Beaconfall) 자료: 6. 몬스터', group: '비콘폴(Beaconfall)', label: '6. 몬스터', cat: 'gamesrc' },
      { title: '비콘스크립트 자료: 1. 요약', group: '비콘스크립트', label: '1. 요약', cat: 'gamesrc' } ] }) });
  });
  await page.goto('http://localhost:' + srv.address().port + '/');
  const input = page.locator('#input'), panel = page.locator('#sugPanel');
  await input.click(); await input.pressSequentially('비콘', { delay: 30 });
  await panel.waitFor({ state: 'visible', timeout: 4000 });
  ok(asked.length === 1 && asked[0] === '비콘', '멈추면 한 번만 부른다(' + asked.length + ')');
  ok((await page.locator('.sug-row').count()) === 2, '목록 2줄');
  await input.press('ArrowDown'); await input.press('ArrowDown');
  ok(await page.locator('.sug-row.on').innerText() === await page.locator('.sug-row').nth(1).innerText(), '↓ 두 번이면 둘째 줄');
  await input.press('Escape'); ok(await panel.isHidden(), 'Esc 로 닫는다');
  await input.fill(''); await input.pressSequentially('비콘', { delay: 30 });
  await panel.waitFor({ state: 'visible', timeout: 4000 });
  await input.press('Tab');
  ok(await input.inputValue() === '비콘폴(Beaconfall) 몬스터 ' && await panel.isHidden(), 'Tab 으로 첫 줄을 고르면 질문에 들어간다');
  await input.fill('비콘 몬'); await panel.waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('.sug-row').nth(1).dispatchEvent('mousedown');
  ok((await input.inputValue()).startsWith('비콘스크립트') , '마우스로 고르기');
  ok(errors.length === 0, '오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('suggest: ' + n + ' 통과');
})().catch((e) => { console.error(e); process.exit(1); });
