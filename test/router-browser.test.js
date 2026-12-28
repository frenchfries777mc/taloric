'use strict';
// 실행: node test/router-browser.test.js   (Playwright 크롬 필요. 대화에서 나무위키 열기 링크, 위키백과 실시간 검색 답과 출처 칩, 무료 음악 곡 목록과 출처 글. Worker 와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('router-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const MUSIC = { updated: '2026-12-01', tracks: [['Quiet Lake', 'Ambient', 'Calming, Peaceful', 200, 'USUAN1100001'], ['Crusade', 'Cinematic', 'Epic, Heroic', 190, 'USUAN1100777'], ['Moonlit Walk', 'Ambient', 'Calming', 240, 'USUAN1100003'], ['Slow Dawn', 'Classical', 'Calming', 150, 'USUAN1100004']] };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], chat = [], routerAsks = []; let routerMode = 'music', musicMode = 'ok'; const musicAsks = []; let chatText = '평소 채팅 답이에요.';
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('**/data/incompetech.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MUSIC) }));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    if (/\/pick$/.test(req.url()) && String(req.postData() || '').indexOf('사용자 말이 아래 기능') >= 0) {   // 기능 고르기는 고른 모델(Metis)이 한다(Haiku 로 넘기지 않는다)
      routerAsks.push(req.postData());
      const J = (t) => route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ text: t }) });
      if (routerMode === 'refuse') return J('죄송합니다. 이 요청은 도와드릴 수 없습니다.');
      if (routerMode === 'stop') return route.fulfill({ status: 502, headers: H, contentType: 'application/json', body: '{"error":"fail"}' });
      if (routerMode === 'bad') return J('음악이요');
      if (routerMode === 'unknown') return J('{"route":"nuke"}');
      if (routerMode === 'empty') return J('');
      return J('{"route":"' + routerMode + '"}');
    }
    if (/\/pick$/.test(req.url()) && String(req.postData() || '').indexOf('무료 배경 음악을 찾아요') >= 0) {   // 곡 조건 읽기도 고른 모델이 한다
      musicAsks.push(req.postData());
      return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ text: musicMode === 'refuse' ? '죄송합니다. 도와드릴 수 없습니다.' : '{"words":["epic"],"title":"Crusade","min":0,"max":0}' }) });
    }
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  const sse = (t, stop) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: ' + JSON.stringify({ done: true, stop: stop || 'end_turn' }) + '\n';
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '', ev = { status: 200, headers: H, contentType: 'text/event-stream' };
    if (body.indexOf('사용자 말이 아래 기능') >= 0) {   // 하이쿠가 기능을 고르는 호출
      routerAsks.push(body);
      if (routerMode === 'refuse') return route.fulfill({ ...ev, body: sse('죄송합니다. 이 요청은 도와드릴 수 없습니다.') });
      if (routerMode === 'stop') return route.fulfill({ ...ev, body: sse('{"route":"music"}', 'refusal') });
      if (routerMode === 'bad') return route.fulfill({ ...ev, body: sse('음악이요') });
      if (routerMode === 'unknown') return route.fulfill({ ...ev, body: sse('{"route":"nuke"}') });
      if (routerMode === 'empty') return route.fulfill({ ...ev, body: 'data: {"done":true}\n' });
      return route.fulfill({ ...ev, body: sse('{"route":"' + routerMode + '"}') });
    }
    if (body.indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ ...ev, body: sse('yes') });   // 자료를 찾아볼지 정하는 짧은 판정(js/knowledge.js)은 답하는 호출이 아니라서 chat 에 세지 않는다
    if (body.indexOf('무료 배경 음악을 찾아요') >= 0) { musicAsks.push(body); return route.fulfill({ ...ev, body: sse(musicMode === 'refuse' ? '죄송합니다. 도와드릴 수 없습니다.' : '{"words":["epic"],"title":"Crusade","min":0,"max":0}') }); }   // 하이쿠가 곡 조건을 읽는 호출
    chat.push(body);
    return route.fulfill({ ...ev, body: sse(chatText) });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForFunction(() => window.TaloricRouter && window.TaloricMusic && window.TaloricApp && window.TaloricAgent); await page.evaluate(() => { window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const idle = () => page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = 0; routerAsks.length = 0; };
  const CRU = 'Incompetech에서 Crusade 노래 다운로드 해줘';

  // 1) 사장님이 보낸 그 말: "다운로드" 낱말이 있어도 하이쿠가 음악을 고르면 음악 기능으로 간다(앞 답이 파일로 내려가지 않는다)
  routerMode = 'music';
  await say('Supabase로 SQL 읽는 법 알려 줘'); await idle(); chat.length = 0; routerAsks.length = 0;
  await say(CRU);
  await page.waitForSelector('.msg.bot .bubble pre', { timeout: 10000 });
  ok(routerAsks.length === 1 && /- browser:/.test(routerAsks[0]) && /- music:/.test(routerAsks[0]), '글자 규칙은 후보(browser, music)만 모아 하이쿠에게 고르게 한다');
  ok(routerAsks[0].indexOf(CRU) >= 0 && /JSON 한 줄/.test(routerAsks[0]) && /판단하지 말고 고르기만/.test(routerAsks[0]), '사용자 말이 그대로 가고, 고르기만 시킨다');
  ok(/앞 대화/.test(routerAsks[0]) && routerAsks[0].indexOf('사용자: Supabase로 SQL 읽는 법 알려 줘') >= 0 && /\\nAI: /.test(routerAsks[0]) && routerAsks[0].indexOf('사용자: Supabase') < routerAsks[0].indexOf('사용자 말: '), '하이쿠에게 앞 대화(사용자 말과 AI 답)도 준다');
  const bub = page.locator('.msg.bot .bubble').last(), links = await bub.locator('a').evaluateAll((as) => as.map((x) => x.href));
  ok(links.length >= 1 && /isrc=USUAN1100777/.test(links[0]), '곡 이름 Crusade 가 맨 앞 후보: ' + links);
  ok(/Crusade/.test(await bub.locator('a').first().innerText()), '링크 글자도 Crusade');
  const pre = await bub.locator('pre').innerText();
  ok(/Crusade Kevin MacLeod \(incompetech\.com\)/.test(pre) && /Creative Commons: By Attribution 4\.0/.test(pre) && /creativecommons\.org\/licenses\/by\/4\.0/.test(pre), '출처 글(CC BY 4.0)이 같이 나온다');
  ok(chat.length === 0 && await page.locator('text=파일로 내려받기').count() === 0, '일반 채팅 호출도 없고 「파일로 내려받기」 카드도 없다');
  ok(musicAsks.length === 1 && musicAsks[0].indexOf(CRU) >= 0 && /낱말 목록: /.test(musicAsks[0]) && /목록에 없는 낱말은 쓰지 마세요/.test(musicAsks[0]), '곡 조건(분위기·곡 이름·길이)도 하이쿠가 읽는다(목록에서만 고르게)');
  ok(!(await bub.innerText()).match(/내려받|\.mp3|다운로드를 시작/), '음원 파일을 내려받게 하지 않는다');

  // 1b) 곡 조건을 읽는 하이쿠가 거절해도 막히지 않는다(곡 목록은 예전 낱말 규칙으로 나온다)
  await fresh(); routerMode = 'music'; musicMode = 'refuse'; musicAsks.length = 0;
  await say('Incompetech에서 차분한 노래 추천');
  await page.waitForSelector('.msg.bot .bubble pre', { timeout: 10000 }).catch(async (e) => { console.log('DBG', JSON.stringify(await page.locator('.msg').allInnerTexts()), routerAsks.length, musicAsks.length, chat.length); throw e; });
  ok(musicAsks.length === 1 && (await page.locator('.msg.bot .bubble a').count()) === 3 && !/죄송/.test(await page.locator('.msg.bot .bubble').last().innerText()), '곡 조건을 읽는 AI 가 거절해도 곡 3개가 나온다'); musicMode = 'ok';

  // 2) 하이쿠가 브라우저 동작을 고르면 예전처럼 카드가 뜬다
  await fresh(); routerMode = 'browser';
  await say('Supabase로 SQL 읽는 법 알려 줘'); await idle(); chat.length = 0; routerAsks.length = 0;
  await say('이 답 파일로 다운로드 해줘');
  await page.waitForSelector('text=파일로 내려받기', { timeout: 10000 });
  ok(routerAsks.length === 1 && /- browser:/.test(routerAsks[0]) && !/- music:/.test(routerAsks[0]), '후보가 browser 뿐이어도 하이쿠가 확인한다');

  // 3) 하이쿠가 거절·빈 글·깨진 글·모르는 이름·stop=refusal 이어도 막히지 않고 평소 채팅으로 간다(규칙이 대신 고르지 않는다)
  for (const m of ['refuse', 'stop', 'bad', 'unknown', 'empty', 'chat']) {
    await fresh(); routerMode = m;
    await say(CRU); await idle();
    await page.waitForFunction(() => !document.querySelector('.msg.typing'), null, { timeout: 10000 });
    const last = await page.locator('.msg.bot .bubble').last().innerText();
    ok(routerAsks.length === 1 && chat.length === 1 && /평소 채팅 답이에요/.test(last), '라우터 ' + m + ': 평소 채팅으로 답한다: ' + last.slice(0, 40));
    ok(!/죄송|도와드릴 수 없|바꾸지 못했|해 주세요\. 다시/.test(last) && await page.locator('text=파일로 내려받기').count() === 0 && await page.locator('.msg.bot .bubble pre').count() === 0, '라우터 ' + m + ': 사용자에게 막힘이 보이지 않는다');
  }

  // 3b) 「이렇게 이해했어요」 확인 카드도 하이쿠가 고른다(글자 규칙은 후보만)
  const BIG = '회의 내용을 정리해서 README.md 파일로 만들어줘';
  await page.evaluate(() => localStorage.setItem('taloric.v1.intent', '1'));
  await fresh(); routerMode = 'confirm';
  await say(BIG);
  await page.waitForSelector('.bubble.intent', { timeout: 10000 });
  ok(routerAsks.length === 1 && /- confirm:/.test(routerAsks[0]) && chat.length === 0, '하이쿠가 confirm 을 고르면 확인 카드가 뜨고 AI 답은 아직 없다');
  await fresh(); routerMode = 'chat';
  await say(BIG); await idle();
  ok(routerAsks.length === 1 && await page.locator('.bubble.intent').count() === 0 && chat.length === 1, '하이쿠가 chat 을 고르면 카드 없이 바로 답한다');
  await fresh(); routerMode = 'refuse';
  await say(BIG); await idle();
  ok(await page.locator('.bubble.intent').count() === 0 && chat.length === 1, '하이쿠가 거절해도 막히지 않고 바로 답한다');
  await page.evaluate(() => localStorage.setItem('taloric.v1.intent', '0'));

  // 3c) 스킬 자동 붙이기: 글자 점수는 후보(최대 3개)만 만들고, 하이쿠가 고른 스킬만 붙는다
  const sk = await page.evaluate(() => {
    const t = '복습 퀴즈 만들어 줘 이 내용으로 문제 내 줘', c = TaloricSkills.candidates(null, t);
    TaloricSkills.decide('다른 말', null); const before = TaloricSkills.wants(null, t);   // 이 말에 대한 하이쿠의 결정이 없으면 자동으로 안 붙는다
    TaloricSkills.decide(t, null); const none = TaloricSkills.wants(null, t);
    TaloricSkills.decide(t, c[0] && c[0].id); const picked = TaloricSkills.wants(null, t);
    const prompt = TaloricRouter.candidates(t, null);
    TaloricSkills.decide(t, null);
    return { n: c.length, none, before, picked, cand: prompt.filter((x) => /^skill/.test(x)).length, first: c[0] && c[0].name };
  });
  ok(sk.n >= 1 && sk.n <= 3 && sk.cand === sk.n && !sk.before && !sk.none && sk.picked, '스킬 후보는 3개까지, 결정이 없거나 chat 이면 안 붙고 하이쿠가 고른 스킬만 붙는다: ' + JSON.stringify(sk));

  // 4) 규칙에 걸리는 말이 하나도 없으면 하이쿠에게 고르게 하지 않는다(돈과 시간 절약)
  await fresh(); routerMode = 'music';
  await say('기분이 어때?'); await idle();   // 「오늘·지금·최신」 같은 낱말은 웹 검색 후보(js/web.js FRESH)가 되므로 피한다
  ok(routerAsks.length === 0 && chat.length === 1, '후보가 없으면 기능 고르기 호출이 없다');
  ok(/\[이 사이트가 해 주는 일\]/.test(chat[0]) && /GitHub/.test(chat[0]) && /Supabase/.test(chat[0]) && /Incompetech/.test(chat[0]) && /FF777/.test(chat[0]) && /할 수 없다\\?"고 하지 마세요/.test(chat[0].replace(/\\"/g, '"')) && /연결 화면/.test(chat[0]), '채팅 AI 에게 사이트가 해 주는 일 목록이 간다(못 한다고 답하지 않게)');

  // 5) 사이트 이름: AI 에게 이름·도메인을 알려 주고, 777 이 빠진 답은 화면에 나가기 전에 바로잡는다
  await fresh(); chatText = 'frenchfries.com 에서 Frenchfries 사이트를 보세요.';
  await say('오늘 기분 어때?'); await idle();   // 날씨 말은 이제 채팅이 아니라 날씨 기능(ops)으로 바로 가서(js/router.js rules) 날씨가 아닌 말로 본다
  ok(/\[이름\]/.test(chat[0]) && /frenchfries777\.com/.test(chat[0]) && /taloric\.frenchfries777\.com/.test(chat[0]), '채팅 AI 에게 정확한 이름과 도메인이 간다');
  ok((await page.locator('.msg.bot .bubble').last().innerText()).startsWith('frenchfries777.com 에서 Frenchfries777 사이트를 보세요.'), '답에서 빠진 777 을 바로잡는다');
  chatText = '평소 채팅 답이에요.';

  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('router-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
