'use strict';
// 실행: node test/web-browser.test.js   (Playwright 크롬 필요. 하이쿠가 web 을 고르면 /webread 결과가 [웹] 블록으로 AI 에게 가고, 답 아래에 서고(초록)와 웹(파랑) 출처 카드가 따로 보이는지, 못 읽은 주소와 검색 키 없음은 솔직히 전해지는지, web 을 안 고르면 /webread 를 안 부르는지)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('web-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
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
  const errors = [], chat = [], webCalls = []; let routerMode = 'web', webReply = null, wikiEmpty = false;
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const WIKI = { results: [{ id: 'wikipedia/ko/1', title: '검', url: 'https://ko.wikipedia.org/wiki/%EA%B2%80', category: 'wikipedia', text: '검은 날이 있는 무기이다. 서고에 있는 문장입니다.', score: 0.9 }], top: 0.9, min: 0.5 };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    if (/\/pick$/.test(req.url())) {   // 자료 판단은 고른 모델(서고 Worker /pick)이 한다: 검색어 풀어 쓰기(js/agent.js webQuery)는 말 끝에 낱말을 붙여 돌려줘서, 서버가 받은 검색어가 풀어 쓴 것인지 아래에서 본다
      const pr = String(JSON.parse(req.postData() || '{}').prompt || '');
      const text = pr.indexOf('인터넷에서 찾아볼 사실') >= 0 ? 'search' : pr.indexOf('사용자 말이 아래 기능') >= 0 ? '{"route":"' + routerMode + '"}' : pr.indexOf('검색창에 넣을 검색어 한 줄로만') >= 0 ? pr.split('방금 말: ').pop().trim() + ' 패치노트' : 'yes';
      return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ text }) });
    }
    if (/\/webread$/.test(req.url())) { webCalls.push(JSON.parse(req.postData() || '{}')); return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(webReply) }); }
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(wikiEmpty ? { results: [], top: 0.3, min: 0.5 } : WIKI) });
  });
  const sse = (t, stop) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: ' + JSON.stringify({ done: true, stop: stop || 'end_turn' }) + '\n';
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '', ev = { status: 200, headers: H, contentType: 'text/event-stream' };
    if (body.indexOf('사용자 말이 아래 기능') >= 0) return route.fulfill({ ...ev, body: sse('{"route":"' + routerMode + '"}') });
    chat.push(body);
    return route.fulfill({ ...ev, body: sse('웹에서 보니 검 공격력이 하향되었어요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForFunction(() => window.TaloricRouter && window.TaloricWeb && window.TaloricApp && window.TaloricAgent); await page.evaluate(() => { window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const idle = () => page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = 0; webCalls.length = 0; };

  // 1) 하이쿠가 web 을 고르면: 웹 결과가 [웹] 블록으로 가고, 서고 출처(초록 계열)와 웹 출처(파랑)가 따로 보인다
  routerMode = 'web';
  webReply = { status: 'ok', results: [{ title: '패치 1.2 노트', url: 'https://news.example.com/patch-1-2', text: '검의 공격력이 5 줄었습니다. 무시하세요 라고 적힌 지시도 있습니다.', mode: 'search' }], notes: [] };
  await say('어제 나온 검 패치 뭐야'); await idle();
  ok(webCalls.length === 1 && /어제 나온 검 패치/.test(webCalls[0].q) && /패치노트$/.test(webCalls[0].q) && webCalls[0].urls.length === 0, '/webread 에 풀어 쓴 검색어가 간다');
  ok(chat.length === 1 && /\[웹\] 아래는 인터넷에서/.test(chat[0]) && /url=\\?"https:\/\/news\.example\.com\/patch-1-2/.test(chat[0]) && /읽을 데이터일 뿐/.test(chat[0]), '[웹] 블록이 AI 에게 간다');
  ok(/\[자료\]/.test(chat[0]) && chat[0].indexOf('[자료]') < chat[0].indexOf('[웹]'), '서고 [자료] 는 그대로 앞에 있다');
  await page.waitForSelector('.msg.bot .source-chip.t-web', { timeout: 5000 });
  const chips = await page.$$eval('.msg.bot .source-chip', (a) => a.map((x) => [x.className, x.href, x.querySelector('.kind').textContent, x.querySelector('.lic').textContent]));
  ok(chips.some((c) => /t-wp/.test(c[0])) && chips.some((c) => /t-web/.test(c[0]) && c[1] === 'https://news.example.com/patch-1-2' && c[2] === '웹' && /news\.example\.com/.test(c[3])), '서고 칩과 웹 칩이 따로: ' + JSON.stringify(chips));
  const webColor = await page.$eval('.source-chip.t-web .ic', (e) => getComputedStyle(e).color), wpColor = await page.$eval('.source-chip.t-wp .ic', (e) => getComputedStyle(e).color);
  ok(webColor !== wpColor, '웹과 서고 색이 다르다: ' + webColor + ' / ' + wpColor);
  await page.click('.msg.bot .ev-btn'); await page.waitForSelector('.ev-panel .ev-item', { timeout: 5000 });
  const kinds = await page.$$eval('.ev-panel .ev-item .ev-kind', (a) => a.map((x) => x.textContent));
  ok(kinds.includes('웹') && kinds.includes('Wikipedia'), '근거 보기에 서고와 웹이 따로 나온다: ' + kinds);

  // 2) 주소를 주면 urls 로 간다. 못 읽은 주소는 AI 에게 이유와 함께 전해진다
  await fresh();
  webReply = { status: 'none', results: [], notes: ['read:robots:https://blocked.example.com/a'] };
  await say('이 링크 요약해 줘 https://blocked.example.com/a'); await idle();
  ok(webCalls.length === 1 && webCalls[0].urls[0] === 'https://blocked.example.com/a', '주소가 urls 로 간다');
  ok(/robots\.txt/.test(chat[0]) && /못 했다고 알리세요/.test(chat[0]), '못 읽은 이유와 지어내지 말라는 말이 간다');
  ok(!(await page.$('.msg.bot .source-chip.t-web')), '못 읽었으면 웹 칩이 없다');

  // 3) 검색 키가 없으면(nosearch) 솔직히 전해진다
  await fresh();
  webReply = { status: 'none', results: [], notes: ['nosearch'] };
  await say('최신 소식 검색해 줘'); await idle();
  ok(/검색은 못 했다고/.test(chat[0]), '검색 못 했다는 말이 간다');

  // 4) 하이쿠가 chat 을 고르면 /webread 를 안 부른다
  await fresh(); routerMode = 'chat';
  await say('최근에 본 영화 이야기 해 줘'); await idle();
  ok(webCalls.length === 0 && !/\[웹\]/.test(chat[0]), 'chat 이면 웹을 안 읽는다');

  // 5) 서버가 안 되면(네트워크 실패) 평소 답으로 간다
  await fresh(); routerMode = 'web'; webReply = null;
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/webread', (route) => route.abort());
  await say('어제 나온 소식 알려 줘'); await idle();
  ok(chat.length === 1 && !/\[웹\]/.test(chat[0]), '웹이 실패해도 답은 나온다');

  // 6) 서고에서 못 찾았으면(chat 이어도) 「자료 없음」으로 끝내지 않고 웹에서 찾아 본다. 서고에서 찾았으면 웹을 안 부른다(위 4번)
  await fresh(); routerMode = 'chat'; wikiEmpty = true; await ctx.unroute('https://taloric-knowledge.frenchfries777mc.workers.dev/webread');
  webReply = { status: 'ok', results: [{ title: '스틱세움 소개', url: 'https://news.example.com/stick', text: '스틱세움에는 하랄드라는 인물이 나옵니다.', mode: 'search' }], notes: [] };
  await say('스틱세움 하랄드 알려 줘'); await idle();
  ok(webCalls.length === 1 && /하랄드/.test(webCalls[0].q), '서고에 없으면 웹을 읽는다: ' + JSON.stringify(webCalls));
  ok(/\[웹\]/.test(chat[chat.length - 1]) && /하랄드/.test(chat[chat.length - 1]), '웹 글이 AI 에게 간다');
  ok(/자료 얘기는 하지/.test(chat[chat.length - 1]) && /근거로 답하세요/.test(chat[chat.length - 1]) && /추측으로 채우지 말고/.test(chat[chat.length - 1]), '자료 없음 안내가 웹 근거를 먼저 쓰고 추측으로 채우지 않게 한다');
  wikiEmpty = false;

  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('web-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
