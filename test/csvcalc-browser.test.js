'use strict';
// 실행: node test/csvcalc-browser.test.js   (Playwright 크롬 필요. CSV 를 붙이고 묻기 → 이 브라우저에서 계산한 카드. 서버와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('csvcalc-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const CSV = '날짜,분류,내용,금액\n2026-03-01,식비,점심,"12,000원"\n2026-03-02,교통,버스,1500원\n2026-03-05,식비,저녁,8500원\n2026-03-09,식비,커피,3000원\n2026-04-01,식비,점심,13000원\n2026-04-03,쇼핑,옷,"45,900원"\n';
const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n';

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const errors = [], ai = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || ''; ai.push(body);
    let t = '평소 답이에요.';
    if (/표 목록:/.test(body)) {
      if (/질문: 3월 식비/.test(body)) t = '{"op":"sum","col":"금액","filters":[{"col":"날짜","op":"month","value":3},{"col":"분류","op":"eq","value":"식비"}]}';
      else if (/질문: 분류별/.test(body)) t = '{"op":"sum","col":"금액","groupBy":"분류"}';
      else t = '{"op":"none"}';
    }
    route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: sse(t) });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.__TALORIC_OWN_LEGACY = true; }); await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  await page.evaluate(() => { TaloricRouter._set(function (c) { return c.indexOf('mytable') >= 0 ? 'mytable' : 'chat'; }); });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };

  // 1) CSV 를 붙이고 묻기 → 카드
  await page.setInputFiles('#attachInput', { name: '가계부.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8') });
  await page.waitForSelector('.att-chip');
  await say('3월 식비 합계');
  await page.waitForSelector('.calc-card', { timeout: 8000 });
  const lead = await page.locator('.msg.bot .bubble').last().innerText();
  ok(/23,500원/.test(lead) && /3행/.test(lead), '결과 문장: ' + lead);
  ok(await page.locator('.calc-card .cc-st').count() === 2, '단계 2개(조건, 합계)');
  ok(/12,000 \+ 8,500 \+ 3,000|12,000 \+ 8,500/.test(await page.locator('.calc-card .cc-st').nth(1).innerText()), '더한 값이 보임');
  const rowsTxt = await page.locator('.calc-card tbody tr').allInnerTexts();
  ok(rowsTxt.length === 3 && /^2\b/.test(rowsTxt[0]) && /^5\b/.test(rowsTxt[2]), '근거 표에 파일 행 번호: ' + rowsTxt.join(' / '));
  ok(/가계부\.csv/.test(await page.locator('.cc-src').innerText()), '출처가 내 파일');
  ok(ai.length === 1 && /표 목록:/.test(ai[0]), 'AI 는 계획 한 번만 부름(답을 쓰지 않음)');
  ok(!/45,900원|13000원/.test(ai[0]), 'AI 에게 앞 3줄 밖의 칸 값은 안 감');
  // 2) 카드의 행은 대화에 저장하지 않는다(문장만)
  const store = await page.evaluate(() => localStorage.getItem('taloric.v1.convos') || '');
  ok(!/"calc":\{/.test(store) && !/45,900/.test(store) && /가계부\.csv/.test(store), '저장된 대화에는 파일 이름만 있고 표 행·카드는 없음');
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'csv-dark-desk.png') }); }

  // 3) 파일을 다시 붙이지 않은 다음 질문도 이 탭 안에서는 같은 표로 계산
  await say('분류별 합계');
  await page.waitForFunction(() => document.querySelectorAll('.calc-card').length === 2, null, { timeout: 8000 });
  const lead2 = await page.locator('.msg.bot .bubble').last().innerText();
  ok(/쇼핑 45,900원, 식비 36,500원, 교통 1,500원/.test(lead2), '분류별: ' + lead2);
  ok(/56\.|%/.test(await page.locator('.calc-card').last().innerText()) && /✓/.test(await page.locator('.calc-card').last().innerText()), '비율과 합 대조 ✓');
  // 3-1) 그림: 분류별 합계는 원(조각 3개, 범례에 값과 %), 값은 카드 표와 같다
  const pie = page.locator('.calc-card').last();
  ok(await pie.locator('.ch-pie path.ch-s').count() === 3, '원 조각 3개');
  const lg = await pie.locator('.ch-lg li').allInnerTexts();
  ok(lg.length === 3 && /쇼핑[\s\S]*45,900원[\s\S]*54\.7%/.test(lg[0]), '범례: ' + lg.join(' / '));
  // 3-2) 막대와 선: 카드 자료만 주면 그리고, 가로로 넘치지 않는다(어두운·밝은 테마, 폰 너비)
  await page.evaluate(() => {
    const host = document.createElement('div'); host.id = 'chartLab'; host.style.cssText = 'position:fixed;left:0;top:0;width:100%;z-index:99;background:var(--surface);padding:8px;overflow:auto;';
    const base = { chip: '내 파일 계산', title: '가계부.csv · 금액', steps: [{ f: '금액 합계', r: '1' }], priv: 1 };
    const bars = { kind: 'bar', hi: 0, pts: [['쇼핑', '45,900원', 45900], ['식비', '36,500원', 36500], ['아주아주 긴 이름의 분류 항목입니다', '12,000원', 12000], ['교통', '1,500원', 1500]].map((a) => ({ l: a[0], v: a[1], x: a[2] })) };
    const line = { kind: 'line', hi: -1, pts: [['2026-01', '100원', 100], ['2026-02', '-40원', -40], ['2026-03', '250원', 250], ['2026-04', '120원', 120], ['2026-05', '300원', 300], ['2026-06', '280원', 280]].map((a) => ({ l: a[0], v: a[1], x: a[2] })) };
    const neg = { kind: 'bar', hi: 0, pts: [['a', '5', 5], ['b', '-3', -3], ['c', '2', 2]].map((a) => ({ l: a[0], v: a[1], x: a[2] })) };
    [bars, line, neg].forEach((chart) => { const e = TaloricCalc.build(Object.assign({}, base, { chart })); host.appendChild(e); });
    document.body.appendChild(host);
  });
  ok(await page.locator('#chartLab svg.ch-bar').count() === 2 && await page.locator('#chartLab svg.ch-line circle').count() === 6, '막대 2개, 선 점 6개');
  ok(await page.locator('#chartLab svg.ch-bar').first().locator('rect').count() === 4, '막대 4개');
  const wd = async () => page.evaluate(() => { const h = document.getElementById('chartLab'); return h.scrollWidth <= h.clientWidth + 1 && [...h.querySelectorAll('.cc-chart')].every((c) => c.scrollWidth <= c.clientWidth + 1); });
  ok(await wd(), '데스크톱에서 그림이 넘치지 않음');
  if (process.env.SHOTS) {
    fs.mkdirSync(process.env.SHOTS, { recursive: true });
    await page.locator('#chartLab').screenshot({ path: path.join(process.env.SHOTS, 'chart-dark-desk.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await page.locator('#chartLab').screenshot({ path: path.join(process.env.SHOTS, 'chart-light-desk.png') });
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => { const h = document.getElementById('chartLab'); h.innerHTML = ''; });
  await page.evaluate(() => {
    const h = document.getElementById('chartLab'); const base = { chip: '내 파일 계산', title: '가계부.csv · 금액', steps: [{ f: '금액 합계', r: '1' }], priv: 1 };
    const L = [['2026-01', 100], ['2026-02', -40], ['2026-03', 250], ['2026-04', 120], ['2026-05', 300], ['2026-06', 280], ['2026-07', 150], ['2026-08', 90], ['2026-09', 310], ['2026-10', 200], ['2026-11', 260], ['2026-12', 330]];
    h.appendChild(TaloricCalc.build(Object.assign({}, base, { chart: { kind: 'line', hi: -1, pts: L.map((a) => ({ l: a[0], v: a[1] + '원', x: a[1] })) } })));
    h.appendChild(TaloricCalc.build(Object.assign({}, base, { chart: { kind: 'bar', hi: 0, pts: [['쇼핑', '45,900원', 45900], ['식비', '36,500원', 36500], ['아주아주 긴 이름의 분류 항목입니다', '12,000원', 12000], ['교통', '1,500원', 1500]].map((a) => ({ l: a[0], v: a[1], x: a[2] })) } })));
    h.appendChild(TaloricCalc.build(Object.assign({}, base, { chart: { kind: 'pie', hi: -1, pts: [['쇼핑', '45,900원', 45900], ['식비', '36,500원', 36500], ['교통', '1,500원', 1500]].map((a) => ({ l: a[0], v: a[1], x: a[2] })) } })));
  });
  ok(await wd(), '폰 너비에서 그림이 넘치지 않음');
  if (process.env.SHOTS) { await page.locator('#chartLab').screenshot({ path: path.join(process.env.SHOTS, 'chart-light-phone.png') }); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await page.locator('#chartLab').screenshot({ path: path.join(process.env.SHOTS, 'chart-dark-phone.png') }); }
  await page.evaluate(() => { document.getElementById('chartLab').remove(); document.documentElement.setAttribute('data-theme', 'dark'); });
  await page.setViewportSize({ width: 1000, height: 900 });
  // 4) 계산 질문이 아니면(AI 가 none) 평소 답
  await say('고마워요 이건 어떻게 쓰는 거야');
  await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText), null, { timeout: 8000 });
  ok(await page.locator('.calc-card').count() === 2, 'none 이면 카드 없이 평소 답');
  if (process.env.SHOTS) { await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(150); await page.screenshot({ path: path.join(process.env.SHOTS, 'csv-dark-phone.png') }); await page.setViewportSize({ width: 1000, height: 900 }); }
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '가로 스크롤 없음');
  // 5) 새로 고치면 파일 내용은 사라진다: 같은 질문은 평소 답
  await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { TaloricRouter._set(function (c) { return c.indexOf('mytable') >= 0 ? 'mytable' : 'chat'; }); });
  ok(await page.evaluate(() => window.TaloricCsv.has({ messages: JSON.parse(localStorage.getItem('taloric.v1.convos') || '[]')[0].messages })) === false, '새로 고친 뒤에는 표가 메모리에 없음');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('csvcalc-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
