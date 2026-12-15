'use strict';
// 실행: node test/music-browser.test.js   (Playwright 크롬 필요. 대화에서 나무위키 열기 링크, 위키백과 실시간 검색 답과 출처 칩, 무료 음악 곡 목록과 출처 글. Worker 와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('music-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const WP = [{ title: '이순신', url: 'https://ko.wikipedia.org/wiki/%EC%9D%B4%EC%88%9C%EC%8B%A0', text: '이순신은 조선 중기의 무신이다. 임진왜란에서 활약했다.', license: 'CC BY-SA 4.0' }];
const MUSIC = { updated: '2026-12-01', tracks: [['Quiet Lake', 'Ambient', 'Calming, Peaceful', 200, 'USUAN1100001'], ['Moonlit Walk', 'Ambient', 'Calming', 240, 'USUAN1100003'], ['Slow Dawn', 'Classical', 'Peaceful', 190, 'USUAN1100002'], ['Boss Rush', 'Electronic', 'Action', 95, 'USUAN1100005']] };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], agents = [], wiki = []; let wikiOn = true;
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('**/data/incompetech.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MUSIC) }));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const u = req.url();
    if (/\/wiki$/.test(u)) { wiki.push(JSON.parse(req.postData() || '{}')); return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(wikiOn ? { status: 'ok', results: WP } : { status: 'none' }) }); }
    if (/\/answer$/.test(u)) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const pd = route.request().postData() || ''; if (pd.indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: {"t":"yes"}\n\ndata: {"done":true}\n' });   // 자료를 찾을지 정하는 짧은 판정은 센 대상이 아니다
    if (pd.indexOf('무료 배경 음악을 찾아요') < 0) agents.push(pd);   // 곡 조건 읽기 호출은 센 대상이 아니다
    return route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ t: '이순신은 조선의 무신이에요.' }) + '\n\ndata: {"done":true}\n' });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js await page.waitForFunction(() => window.TaloricWikiSearch && window.TaloricMusic && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); wiki.length = 0; agents.length = 0; };
  const shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

  // 1) 나무위키: 링크 하나, AI 도 위키백과도 부르지 않는다
  await say('나무위키에서 마인크래프트 찾아줘');
  await page.waitForSelector('.msg.bot .bubble a', { timeout: 8000 });
  const a = page.locator('.msg.bot .bubble a').last();
  ok(await a.getAttribute('href') === 'https://namu.wiki/Search?q=%EB%A7%88%EC%9D%B8%ED%81%AC%EB%9E%98%ED%94%84%ED%8A%B8' && await a.getAttribute('target') === '_blank' && /noopener/.test(await a.getAttribute('rel')), '나무위키 링크(새 탭, noopener)');
  ok(/나무위키에서 「마인크래프트」 열기/.test(await a.innerText()) && (await page.locator('.msg.bot .bubble').last().innerText()).trim() === await a.innerText(), '말풍선에는 링크 한 줄뿐');
  ok(agents.length === 0 && wiki.length === 0 && await page.locator('.panel-host').count() === 0, 'AI, 위키백과 요청, AI 회의 모두 없다');
  await shot('01-namu-dark');

  // 2) 위키백과 실시간: 찾은 요약이 [자료]로 AI 에게 가고, 출처 칩이 붙는다
  await fresh();
  await say('위키백과에서 이순신 찾아 줘');
  await page.waitForSelector('.source-chip', { timeout: 10000 });
  ok(wiki.length === 1 && wiki[0].q === '이순신', '찾을 말만 /wiki 에 보낸다');
  ok(agents.length === 1 && /<doc n=\\"1\\" title=/.test(agents[0]) && /임진왜란에서 활약/.test(agents[0]) && /license=\\?"CC BY-SA 4\.0/.test(agents[0]), 'AI 는 위키백과 요약을 [자료]로 받는다');
  const chip = page.locator('.source-chip').first();
  ok(/이순신/.test(await chip.innerText()) && /CC BY-SA 4\.0/.test(await chip.innerText()) && /ko\.wikipedia\.org\/wiki\//.test(await chip.getAttribute('href')), '출처 칩: 제목, 라이선스, 위키백과 링크');
  await shot('02-wiki-live-dark');
  // 못 찾으면 평소 서고 검색으로
  await fresh(); wikiOn = false;
  await say('위키백과에서 이순신 찾아 줘');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  ok(wiki.length === 1 && agents.length === 1 && !/<doc n="1" title="이순신"/.test(agents[0]), '위키백과가 못 찾으면 평소 답 길로 간다');
  wikiOn = true;
  await fresh();
  await say('이순신 알려줘');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  ok(wiki.length === 0 && agents.length === 1, '위키백과를 말하지 않으면 위키백과를 부르지 않는다');

  // 3) 무료 음악: 곡 링크 + 출처 글, AI 를 거치지 않는다
  await fresh();
  await say('차분한 배경 음악 찾아 줘');
  await page.waitForSelector('.msg.bot .bubble pre', { timeout: 8000 });
  const bub = page.locator('.msg.bot .bubble').last(), links = await bub.locator('a').evaluateAll((as) => as.map((x) => x.href));
  ok(links.length === 3 && links.every((h) => /^https:\/\/incompetech\.com\/music\/royalty-free\/index\.html\?isrc=USUAN11000\d\d&Search=Search$/.test(h)), '곡 3개, 링크는 incompetech 곡 페이지');
  const pre = await bub.locator('pre').innerText();
  ok((pre.match(/Kevin MacLeod \(incompetech\.com\)/g) || []).length === 3 && (pre.match(/Licensed under Creative Commons: By Attribution 4\.0/g) || []).length === 3 && (pre.match(/https:\/\/creativecommons\.org\/licenses\/by\/4\.0\//g) || []).length === 3, '곡마다 출처 세 줄');
  ok(!/Boss Rush/.test(await bub.innerText()) && agents.length === 0 && await page.locator('.panel-host').count() === 0, '차분한 곡만, AI 는 부르지 않는다');
  ok(await page.evaluate(() => (localStorage.getItem('taloric.v1.convos') || '').includes('Kevin MacLeod')), '출처 글은 대화에 저장된다(다시 열어도 남는다)');
  await shot('03-music-dark');
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '폰 폭에서 가로 스크롤이 없다');
  await shot('04-music-phone');
  await page.setViewportSize({ width: 1000, height: 1000 });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await shot('05-music-light');
  // 맞는 곡이 없으면 평소 답
  await fresh();
  await say('우주 느낌 배경 음악 찾아 줘');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 10000 });
  ok(agents.length === 1 && await page.locator('.msg.bot .bubble pre').count() === 0, '맞는 곡이 없으면 지어내지 않고 평소 답');
  // 지도·KHInsider 링크: 링크 한 줄, AI 도 부르지 않는다
  await fresh();
  await say('서울역에서 부산역까지 대중교통으로 가는 길 알려줘');
  await page.waitForSelector('.msg.bot .bubble a', { timeout: 8000 });
  const ma = page.locator('.msg.bot .bubble a').last();
  ok(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=/.test(await ma.getAttribute('href')) && /travelmode=transit/.test(await ma.getAttribute('href')) && await ma.getAttribute('target') === '_blank' && /noopener/.test(await ma.getAttribute('rel')), '지도 길찾기 링크(새 탭, noopener)');
  ok(agents.length === 0 && await page.locator('.panel-host').count() === 0, '지도 링크는 AI 도 AI 회의도 부르지 않는다');
  await fresh();
  await say('KHInsider에서 Chrono Trigger OST 찾아줘');
  await page.waitForFunction(() => /KHInsider에서/.test(document.body.innerText), null, { timeout: 8000 });
  ok(await page.locator('.msg.bot .bubble a').last().getAttribute('href') === 'https://downloads.khinsider.com/search?search=Chrono+Trigger+OST' && agents.length === 0, 'KHInsider 검색 링크만, AI 는 부르지 않는다');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('music-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
