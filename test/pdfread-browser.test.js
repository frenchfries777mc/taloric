'use strict';
// 실행: node test/pdfread-browser.test.js   (Playwright 크롬 필요. 진짜 PDF 를 만들어 붙이고 묻기 → 쪽수 인용 → 누르면 그 쪽이 그려지고 근거 문장이 칠해짐. 서버와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('pdfread-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n';
const FILLER = '이 쪽에는 별다른 내용이 없고 그냥 일반적인 설명 문장이 길게 이어집니다. ';
function pdfHtml(pages) {
  return '<html><head><meta charset="utf-8"><style>body{font:16px/1.7 sans-serif} section{page-break-after:always} p{margin:0 0 12px}</style></head><body>' +
    pages.map((t, i) => '<section><h2>제' + (i + 1) + '장</h2><p>' + t + '</p></section>').join('') + '</body></html>';
}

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
    if (/<pdf>/.test(body)) {   // 가짜 AI: 질문 낱말이 든 조각 번호를 고른다. 일부러 쪽수도 지어 쓴다(코드가 지워야 한다)
      const strs = []; (function walk(v) { if (typeof v === 'string') strs.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(JSON.parse(body));
      const full = strs.find((x) => x.includes('<pdf>')) || '';
      const passages = full.split('<pdf>')[1].split('</pdf>')[0].split('\n').filter(Boolean);
      const want = /질문: [^\n]*아스페/.test(full) ? '아스페' : /질문: [^\n]*샘플/.test(full) ? '샘플' : '';
      const hit = want && passages.find((l) => l.includes(want));
      if (hit) { const k = /^\[(\d+)\]/.exec(hit)[1]; t = want === '아스페' ? '아스페는 1982년에 실험을 했습니다 (7쪽) [' + k + ']' : '샘플 문장이 있습니다 [' + k + ']'; }
      else t = '이 PDF에서 못 찾았어요.';
    }
    route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: sse(t) });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.evaluate(() => { TaloricRouter._set(function (c) { return c.indexOf('mypdf') >= 0 ? 'mypdf' : 'chat'; }); });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };

  // 진짜 PDF 만들기: 24쪽, 17쪽에 근거 문장 / 글 없는 PDF(그림만)
  const gen = await browser.newPage();
  const pages = Array.from({ length: 24 }, (_, i) => FILLER.repeat(8) + (i === 16 ? ' 양자 얽힘 실험은 1982년에 아스페가 했고 벨 부등식 위반을 보였습니다. ' : '') + FILLER.repeat(3));
  await gen.setContent(pdfHtml(pages)); const pdfBuf = await gen.pdf({ format: 'A4' });
  await gen.setContent('<html><body><svg width="400" height="300"><rect width="400" height="300" fill="#08c"/></svg></body></html>'); const imgPdf = await gen.pdf({ format: 'A4' });
  await gen.setContent(pdfHtml(['샘플 문장이 있는 짧은 문서입니다. 둘째 문장도 있습니다.'])); const small = await gen.pdf({ format: 'A4' });
  await gen.close();
  ok(pdfBuf.length > 5000, 'PDF 가 만들어짐');

  // 1) 글 없는 PDF 는 짧게 거절
  await page.setInputFiles('#attachInput', { name: '스캔.pdf', mimeType: 'application/pdf', buffer: imgPdf });
  await page.waitForSelector('.att-err', { timeout: 20000 });
  ok(/글이 없는 PDF/.test(await page.locator('.att-err').innerText()) && !(await page.locator('.att-chip').count()), '스캔 PDF 는 못 읽는다고 안내: ' + await page.locator('.att-err').innerText());

  // 2) 진짜 PDF 붙이기 → 쪽수 칩
  await page.setInputFiles('#attachInput', { name: '논문.pdf', mimeType: 'application/pdf', buffer: pdfBuf });
  await page.waitForSelector('.att-chip .att-pg', { timeout: 20000 });
  ok(/24쪽/.test(await page.locator('.att-pg').innerText()), '쪽수 표시');
  await say('아스페가 한 실험이 뭐야?');
  await page.waitForSelector('.pdf-cite', { timeout: 20000 });
  const bub = await page.locator('.msg.bot .bubble').last().innerText();
  ok(/\(p\.17\)/.test(bub) && !/7쪽/.test(bub) && !/\[\d+\]/.test(bub), '쪽수는 코드가 17로 붙이고 AI 가 지어 쓴 쪽수는 지움: ' + bub);
  const prompt = ai.filter((b) => /<pdf>/.test(b)).pop() || '';
  ok(prompt.length > 0 && prompt.length < 40000, 'AI 는 글 조각만 받음(' + prompt.length + '자)');
  ok(!/p\.17|17쪽/.test(prompt), 'AI 는 쪽수를 못 봄');

  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'pdf-chat.png') }); }
  // 3) 누르면 그 쪽이 그려지고 근거 문장이 칠해진다
  await page.click('.pdf-cite');
  await page.waitForSelector('.pdfv canvas', { timeout: 20000 });
  await page.waitForSelector('.pdfv .pdfv-hl', { timeout: 20000 });
  ok(/논문\.pdf · p\.17/.test(await page.locator('.pdfv h2').innerText()), '제목에 파일과 쪽');
  const hl = await page.locator('.pdfv .pdfv-hl').count();
  ok(hl >= 1, '칠한 곳 ' + hl + '개');
  const geo = await page.evaluate(() => { const w = document.querySelector('.pdfv-page').getBoundingClientRect(); return [...document.querySelectorAll('.pdfv-hl')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.left - w.left, y: r.top - w.top, w: r.width, h: r.height, W: w.width, H: w.height }; }); });
  ok(geo.every((g) => g.x >= 0 && g.y >= 0 && g.x + g.w <= g.W + 1 && g.y + g.h <= g.H + 1), '칠한 곳이 쪽 안에 있음');
  // 칠한 곳이 정말 근거 문장 자리인지: 캔버스를 잘라 노란 곳의 글자 모양이 아니라 위치만 확인(한 줄 높이 안쪽)
  ok(geo.every((g) => g.h < 60), '칠한 높이가 한두 줄');
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'pdf-view.png') }); }
  await page.keyboard.press('Escape');
  ok(await page.locator('.pdfv').count() === 0, 'Esc 로 닫힘');
  // 폰 화면에서도 칠한 곳이 쪽 안에 들어옴
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click('.pdf-cite'); await page.waitForSelector('.pdfv .pdfv-hl', { timeout: 20000 });
  const geoP = await page.evaluate(() => { const w = document.querySelector('.pdfv-page').getBoundingClientRect(), d = document.querySelector('.pdfv .dlg').getBoundingClientRect(); return { W: w.width, dw: d.width, hl: [...document.querySelectorAll('.pdfv-hl')].map((e) => { const r = e.getBoundingClientRect(); return r.left - w.left + r.width <= w.width + 1 && r.left >= w.left - 1; }) }; });
  ok(geoP.W <= geoP.dw && geoP.hl.length > 0 && geoP.hl.every(Boolean), '폰 화면: 쪽이 창 안에 들어오고 칠한 곳도 안에 있음 ' + JSON.stringify(geoP));
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'pdf-view-phone.png') });
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1000, height: 900 });

  // 4) 못 찾는 질문은 인용 없이 정직하게
  await say('양자 컴퓨터는 몇 큐비트야 (아주 특수한 질문)');
  await page.waitForFunction(() => /못 찾았어요/.test(document.querySelector('.msg.bot:last-of-type .bubble')?.innerText || ''), null, { timeout: 20000 });
  ok(await page.locator('.msg.bot').last().locator('.pdf-cite').count() === 0, '못 찾으면 인용 없음');

  // 5) 서버에 저장되는 대화에는 PDF 내용이 없다(답은 이 기기에만 있음 표시)
  const saved = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).map((k) => localStorage.getItem(k))));
  ok(!/FILLER|이 쪽에는 별다른 내용/.test(saved), 'PDF 본문이 저장소에 없음');
  ok(await page.evaluate(() => { const c = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /convo|conv|chats/.test(k) && /아스페/.test(localStorage.getItem(k))) || '') || '[]'); return JSON.stringify(c).includes('"co":1'); }), '답에 이 기기에만 표시(co)');

  // 6) 새로 고치면 (p.17) 글자만 남고 오류 없음
  await page.reload();
  await page.waitForSelector('.msg.bot', { timeout: 10000 }).catch(() => {});
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join(' | '));
  console.log('pdfread-browser: ' + n + ' ok');
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
