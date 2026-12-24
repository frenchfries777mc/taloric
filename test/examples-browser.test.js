'use strict';
// 실행: node test/examples-browser.test.js   (Playwright 크롬 필요. 고른 모델(/pick)이 예시를 고르면 그 답이 글자 그대로 나오고 라우터·자료 검색·AI 답이 없고, 못 고르거나 실패하면 평소처럼 답한다)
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
  const errors = [], chat = [], routerAsks = [], searches = [], picks = []; let pickOut = '{"n":1}', pickStatus = 200;
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    // 자료 판단 호출(js/knowledge.js judgePrompt 등)은 이 시험의 대상이 아니라서 실패로 돌려보낸다
    if (/\/pick$/.test(req.url())) { const pb = JSON.parse(req.postData() || '{}'); if (/사용자 말이 아래 기능|자료를 찾아봐야 하는지|검색창에 넣을 검색어|사이트·위키 자료|가장 최근에 나온·새로 추가된|자료실에서 찾을 말을 다른 표기|질문에 직접 답이 되는 자료의 번호/.test(String(pb.prompt || ''))) return route.fulfill({ status: 502, headers: H, contentType: 'application/json', body: '{"error":"fail"}' });  picks.push(pb); return route.fulfill({ status: pickStatus, headers: H, contentType: 'application/json', body: pickStatus === 200 ? JSON.stringify({ text: pickOut }) : '{"error":"fail"}' }); }
    searches.push(req.url());
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: ' + JSON.stringify({ done: true, stop: 'end_turn' }) + '\n';
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '', ev = { status: 200, headers: H, contentType: 'text/event-stream' };
    if (body.indexOf('사용자 말이 아래 기능') >= 0) { routerAsks.push(body); return route.fulfill({ ...ev, body: sse('{"route":"chat"}') }); }
    if (body.indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ ...ev, body: sse('yes') });
    chat.push(body); return route.fulfill({ ...ev, body: sse('평소 채팅 답이에요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForFunction(() => window.TaloricRouter && window.TaloricExamples && window.TaloricApp && window.TaloricAgent);
  await page.evaluate(() => { window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = 0; routerAsks.length = 0; searches.length = 0; picks.length = 0; };
  const last = () => page.locator('.msg.bot .bubble').last().innerText();

  // 1) 예시가 없으면(지금 저장소 상태) 판정 호출이 없고 평소처럼 답한다
  await say('야'); await page.waitForFunction(() => /평소 채팅 답이에요/.test(document.body.innerText), null, { timeout: 10000 });
  ok(picks.length === 0, '예시가 없으면 /pick 을 부르지 않는다');

  // 2) 예시가 있고 모델이 번호를 고르면 그 답이 글자 그대로 나온다(라우터·검색·AI 답 없음)
  await page.evaluate(() => TaloricExamples._set([{ input: '야', answer: '왜 불러? 할 말 있으면 해.' }, { input: '야 (바로 앞에도 야를 보냄)', answer: '두 번 불러도 똑같아.' }]));
  await fresh(); pickOut = '{"n":1}';
  await say('야');
  await page.waitForSelector('.msg.bot.typing', { timeout: 5000 });   // 진짜 답처럼 생각하는 말풍선이 먼저 보인다
  ok(!/왜 불러/.test(await page.locator('#thread').innerText()), '생각하는 동안에는 예시 글이 아직 안 보인다');
  await page.waitForFunction(() => /왜 불러\? 할 말 있으면 해\./.test(document.body.innerText), null, { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('.msg.bot.live, .msg.bot.typing'), null, { timeout: 5000 });
  ok(picks.length === 1 && /1\. 야\n2\. 야 \(바로 앞에도/.test(picks[0].prompt) && !/왜 불러/.test(picks[0].prompt) && picks[0].model === undefined, '기본 모델(라마)에게 입력 목록만 보여 주고 판정을 시킨다');
  ok((await last()) === '왜 불러? 할 말 있으면 해.' && chat.length === 0 && searches.length === 0 && routerAsks.length === 0, '예시 답이 글자 그대로, 라우터·AI 답·자료 검색이 없다');
  ok(await page.evaluate(() => Object.keys(localStorage).some((k) => (localStorage.getItem(k) || '').indexOf('왜 불러? 할 말 있으면 해.') >= 0)), '대화에 저장된다');

  // 2b) 같은 대화에서 같은 입력을 두 번째로 물으면 예시를 쓰지 않고 후보에서 뺀다(평소 모델이 답한다)
  picks.length = 0; await say('야'); await page.waitForFunction(() => /평소 채팅 답이에요/.test(document.body.innerText), null, { timeout: 10000 });
  ok(chat.length === 1 && picks.every((x) => !/(^|\n)1\. 야\n/.test(x.prompt)), '두 번째 「야」는 이미 쓴 예시를 후보에서 빼고 평소 답');

  // 3) Fledge 를 고르면 Fledge 가 판정한다
  await fresh(); await page.evaluate(() => TaloricModelPick.set('fledge')); pickOut = '{"n":2}';
  await say('야'); await page.waitForFunction(() => /두 번 불러도 똑같아\./.test(document.body.innerText), null, { timeout: 10000 });
  ok(picks.length === 1 && picks[0].model === 'fledge', 'Fledge 를 골랐으면 model=fledge 로 보낸다');
  await page.evaluate(() => TaloricModelPick.set('metis'));

  // 4) 모델이 0 을 고르거나 틀린 번호·깨진 글·실패여도 평소처럼 답한다(Haiku 로 넘겨 판정하지 않는다)
  await page.evaluate(() => TaloricExamples._set([{ input: '야', answer: '왜 불러? 할 말 있으면 해.' }]));
  for (const [out, st] of [['{"n":0}', 200], ['{"n":7}', 200], ['죄송합니다', 200], ['', 502]]) {
    await fresh(); pickOut = out; pickStatus = st;
    await say('di'); await page.waitForFunction(() => /평소 채팅 답이에요/.test(document.body.innerText), null, { timeout: 10000 });
    ok(picks.length === 1 && chat.length === 1 && /평소 채팅 답이에요/.test(await last()), '예시를 못 고르면 평소 채팅: ' + out + ' ' + st);
  }
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close(); console.log('examples-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
