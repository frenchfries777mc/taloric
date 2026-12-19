'use strict';
// 실행: node test/examples-browser.test.js   (Playwright 크롬 필요. 하이쿠가 예시를 고르면 그 답이 글자 그대로 나오고 자료 검색·AI 답이 없고, 못 고르면 평소처럼 답한다)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('examples-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], chat = [], routerAsks = [], searches = []; let routerOut = '{"route":"example","n":1}';
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    searches.push(req.url());
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: ' + JSON.stringify({ done: true, stop: 'end_turn' }) + '\n';
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '', ev = { status: 200, headers: H, contentType: 'text/event-stream' };
    if (body.indexOf('사용자 말이 아래 기능') >= 0) { routerAsks.push(body); return route.fulfill({ ...ev, body: sse(routerOut) }); }
    if (body.indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ ...ev, body: sse('yes') });
    chat.push(body); return route.fulfill({ ...ev, body: sse('평소 채팅 답이에요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForFunction(() => window.TaloricRouter && window.TaloricExamples && window.TaloricApp && window.TaloricAgent);
  await page.evaluate(() => { window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = 0; routerAsks.length = 0; searches.length = 0; };
  const last = () => page.locator('.msg.bot .bubble').last().innerText();

  // 1) 예시가 없으면(지금 저장소 상태) 후보도 없어서 하이쿠를 더 부르지 않고 평소처럼 답한다
  await say('야'); await page.waitForSelector('.msg.bot .bubble');
  await page.waitForFunction(() => !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  ok(!routerAsks.some((b) => /- example:/.test(b)), '예시가 없으면 example 후보가 없다');

  // 2) 예시가 있고 하이쿠가 고르면 그 답이 글자 그대로 나온다
  await page.evaluate(() => TaloricExamples._set([{ input: '야', answer: '왜 불러? 할 말 있으면 해.' }, { input: '야 (바로 앞에도 야를 보냄)', answer: '두 번 불러도 똑같아.' }]));
  await fresh(); routerOut = '{"route":"example","n":1}';
  await say('야');
  await page.waitForFunction(() => /왜 불러\? 할 말 있으면 해\./.test(document.body.innerText), null, { timeout: 10000 });
  ok(routerAsks.length === 1 && /- example:/.test(routerAsks[0]) && /1\. 야\\n/.test(routerAsks[0]) && !/왜 불러/.test(routerAsks[0]), '하이쿠에게 입력 목록만 보여 준다');
  ok((await last()) === '왜 불러? 할 말 있으면 해.' && chat.length === 0 && searches.length === 0, '예시 답이 글자 그대로, AI 답도 자료 검색도 없다(출처 줄·자료 없음 문구 없음)');
  ok(await page.evaluate(() => Object.keys(localStorage).some((k) => (localStorage.getItem(k) || '').indexOf('왜 불러? 할 말 있으면 해.') >= 0)), '대화에 저장된다');

  // 3) 하이쿠가 chat 을 고르거나 번호가 틀리면 지금처럼 답한다
  await page.evaluate(() => TaloricExamples._set([{ input: '야', answer: '왜 불러? 할 말 있으면 해.' }]));
  for (const out of ['{"route":"chat"}', '{"route":"example","n":7}', '{"route":"example"}', '죄송합니다']) {
    await fresh(); routerOut = out;
    await say('di'); await page.waitForFunction(() => /평소 채팅 답이에요/.test(document.body.innerText), null, { timeout: 10000 });
    ok(chat.length === 1 && /평소 채팅 답이에요/.test(await last()), '예시를 못 고르면 평소 채팅: ' + out);
  }
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close(); console.log('examples-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
