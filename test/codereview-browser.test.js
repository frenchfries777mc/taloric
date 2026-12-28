'use strict';
// 실행: node test/codereview-browser.test.js   (Playwright 크롬 필요. 채팅에 코드를 붙이고 리뷰를 부탁하면 줄별 지적과 서고 문서 근거가 카드로 나온다. 서버와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다(다크, 라이트, 폰).
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('codereview-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const CODE = 'async function load(id) {\n  const res = await fetch("/api/user/" + id);\n  const data = await res.json();\n  box.innerHTML = data.name;\n  return data;\n}';
const MDN = 'https://developer.mozilla.org/ko/docs/Web/API/Window/fetch';
const Q1 = 'The Promise returned from fetch() won\'t reject on HTTP error status even if the response is an HTTP 404 or 500.';
const FIND = JSON.stringify({ findings: [
  { line: 2, end: 2, text: 'const res = await fetch', problem: '응답 상태를 확인하지 않아요. res.ok 를 검사하세요.', query: 'fetch response ok status check' },
  { line: 4, end: 4, text: 'box.innerHTML = data.name', problem: '문자열을 innerHTML 에 넣으면 스크립트가 실행될 수 있어요.', query: 'innerHTML security' }
] });

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], searches = [], chat = []; let routerMode = 'codereview';
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/pick$/.test(req.url()) && String(req.postData() || '').indexOf('사용자 말이 아래 기능') >= 0) { return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ text: '{"route":"' + routerMode + '"}' }) }); }   // 기능 고르기는 고른 모델(Metis)이 한다
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    const b = JSON.parse(req.postData() || '{}');
    if (b.scope === 'code') {
      searches.push(b.q);
      const res = /fetch/.test(b.q) ? [{ title: 'fetch() 전역 함수', heading: 'Window: fetch()', url: MDN, text: Q1, score: 0.9 }] : [];
      return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: res, top: 0.9, min: 0.5 }) });
    }
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: ' + JSON.stringify({ done: true, stop: 'end_turn' }) + '\n';
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '', ev = { status: 200, headers: H, contentType: 'text/event-stream' };
    if (body.indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ ...ev, body: sse('yes') });
    if (body.indexOf('사용자 말이 아래 기능') >= 0) return route.fulfill({ ...ev, body: sse('{"route":"' + routerMode + '"}') });
    if (body.indexOf('문서 조각이 붙어 있어요') >= 0) return route.fulfill({ ...ev, body: sse(JSON.stringify({ checks: [{ i: 1, doc: 1, quote: Q1 }, { i: 2, doc: null }] })) });
    if (body.indexOf('실제로 문제가 될 만한 곳') >= 0) return route.fulfill({ ...ev, body: sse(FIND) });
    chat.push(body);
    return route.fulfill({ ...ev, body: sse('평소 채팅 답이에요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForFunction(() => window.TaloricRouter && window.TaloricCodeReview && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const idle = () => page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 15000 });
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = searches.length = 0; };
  const shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

  // 1) 코드를 붙이고 리뷰 부탁: 줄별 지적 + 서고 문장 근거
  await say('이 코드 리뷰해 줘\n```js\n' + CODE + '\n```');
  await page.waitForSelector('.msg.bot .cr-card', { timeout: 15000 }); await idle();
  ok(searches.length === 2 && chat.length === 0, '지적마다 서고를 찾고(코딩 묶음), 평소 채팅은 부르지 않는다: ' + searches);
  ok(await page.locator('.cr-card .bs-row').count() === 6 && await page.locator('.cr-card .bs-row.bad').count() === 2, '코드 6줄 중 지적한 2줄이 붉다');
  ok(await page.locator('.cr-card .cr-src').count() === 1 && await page.locator('.cr-card .cr-none').count() === 1, '근거 1곳, 못 찾은 1곳');
  const a = page.locator('.cr-card .cr-link');
  ok((await a.getAttribute('href')) === MDN && /fetch/.test(await a.innerText()) && (await page.locator('.cr-card .cr-quote').innerText()).indexOf('won\'t reject') >= 0, '근거 문장과 링크');
  const txt = await page.locator('.msg.bot .bubble').first().innerText();
  ok(/2번째 줄/.test(txt) && /4번째 줄/.test(txt) && txt.indexOf('won\'t reject') >= 0 && /못 찾음/.test(txt), '답 글에도 같은 내용(카드는 저장하지 않으니): ' + txt.slice(0, 160));
  await shot('codereview-dark');
  await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'light'); }); await shot('codereview-light'); await page.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });
  await page.setViewportSize({ width: 390, height: 800 });
  const fit = await page.locator('.cr-card').first().evaluate((e) => { const r = e.getBoundingClientRect(); return { right: r.right, w: innerWidth, over: document.documentElement.scrollWidth > innerWidth }; });
  ok(fit.right <= fit.w && !fit.over, '폰 너비에서 카드가 화면 안에 들어온다: ' + JSON.stringify(fit));
  await shot('codereview-phone');
  await page.setViewportSize({ width: 1000, height: 1000 });

  // 2) 하이쿠가 chat 을 고르면 평소 채팅(코드 설명 부탁 같은 말)
  await fresh(); routerMode = 'chat';
  await say('이 코드가 뭘 하는지 설명해 줘\n```js\n' + CODE + '\n```'); await idle();
  ok(chat.length === 1 && await page.locator('.cr-card').count() === 0 && searches.every((q) => !/innerHTML security|fetch response/.test(q)), 'chat 이면 리뷰하지 않는다');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('codereview-browser.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
