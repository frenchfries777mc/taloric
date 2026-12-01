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
  const errors = [], chat = [], routerAsks = []; let routerMode = 'music';
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('**/data/incompetech.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MUSIC) }));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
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
    chat.push(body);
    return route.fulfill({ ...ev, body: sse('평소 채팅 답이에요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForFunction(() => window.TaloricRouter && window.TaloricMusic && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const idle = () => page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = 0; routerAsks.length = 0; };
  const CRU = 'Incompetech에서 Crusade 노래 다운로드 해줘';

  // 1) 사장님이 보낸 그 말: "다운로드" 낱말이 있어도 하이쿠가 음악을 고르면 음악 기능으로 간다(앞 답이 파일로 내려가지 않는다)
  routerMode = 'music';
  await say('Supabase로 SQL 읽는 법 알려 줘'); await idle(); chat.length = 0; routerAsks.length = 0;
  await say(CRU);
  await page.waitForSelector('.msg.bot .bubble pre', { timeout: 10000 });
  ok(routerAsks.length === 1 && /- browser:/.test(routerAsks[0]) && /- music:/.test(routerAsks[0]) && routerAsks[0].indexOf('[변환 전용]') >= 0, '글자 규칙은 후보(browser, music)만 모아 하이쿠에게 고르게 한다');
  ok(routerAsks[0].indexOf(CRU) >= 0 && /JSON 한 줄/.test(routerAsks[0]) && /판단하지 말고 고르기만/.test(routerAsks[0]), '사용자 말이 그대로 가고, 고르기만 시킨다');
  ok(/앞 대화/.test(routerAsks[0]) && routerAsks[0].indexOf('사용자: Supabase로 SQL 읽는 법 알려 줘') >= 0 && /\\nAI: /.test(routerAsks[0]) && routerAsks[0].indexOf('사용자: Supabase') < routerAsks[0].indexOf('사용자 말: '), '하이쿠에게 앞 대화(사용자 말과 AI 답)도 준다');
  const bub = page.locator('.msg.bot .bubble').last(), links = await bub.locator('a').evaluateAll((as) => as.map((x) => x.href));
  ok(links.length >= 1 && /isrc=USUAN1100777/.test(links[0]), '곡 이름 Crusade 가 맨 앞 후보: ' + links);
  ok(/Crusade/.test(await bub.locator('a').first().innerText()), '링크 글자도 Crusade');
  const pre = await bub.locator('pre').innerText();
  ok(/Crusade Kevin MacLeod \(incompetech\.com\)/.test(pre) && /Creative Commons: By Attribution 4\.0/.test(pre) && /creativecommons\.org\/licenses\/by\/4\.0/.test(pre), '출처 글(CC BY 4.0)이 같이 나온다');
  ok(chat.length === 0 && await page.locator('text=파일로 내려받기').count() === 0, '일반 채팅 호출도 없고 「파일로 내려받기」 카드도 없다');
  ok(!(await bub.innerText()).match(/내려받|\.mp3|다운로드를 시작/), '음원 파일을 내려받게 하지 않는다');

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

  // 4) 규칙에 걸리는 말이 하나도 없으면 하이쿠에게 고르게 하지 않는다(돈과 시간 절약)
  await fresh(); routerMode = 'music';
  await say('오늘 날씨 어때?'); await idle();
  ok(routerAsks.length === 0 && chat.length === 1, '후보가 없으면 기능 고르기 호출이 없다');
  ok(/\[이 사이트가 해 주는 일\]/.test(chat[0]) && /GitHub/.test(chat[0]) && /Supabase/.test(chat[0]) && /Incompetech/.test(chat[0]) && /FF777/.test(chat[0]) && /할 수 없다\\?"고 하지 마세요/.test(chat[0].replace(/\\"/g, '"')) && /연결 화면/.test(chat[0]), '채팅 AI 에게 사이트가 해 주는 일 목록이 간다(못 한다고 답하지 않게)');

  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('router-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
