'use strict';
// 실행: node test/beacon-browser.test.js   (Playwright 크롬 필요. 채팅에서 BeaconScript 코드를 짜 달라는 말(만들고 검증)과 코드를 붙인 말(검수). 서버와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다(다크, 라이트, 폰).
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('beacon-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const DRAFT = '총처럼 클릭하면 몬스터를 부르는 모드예요.\n```bs\nmod "Gun"\n\non click:\n    give 1 Bomb\n    add 1 to variable shots\n    say "bang"\n    spawn dragon\n```';
const FIXED = '```bs\nmod "Gun"\n\non click:\n    give 1 bomb\n    add 1 to variable {shots}\n    say "bang"\n    spawn wolf\n```';

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], chat = [], routerAsks = [], gens = [], fixes = []; let routerMode = 'beacon', genMode = 'ok';
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/pick$/.test(req.url()) && String(req.postData() || '').indexOf('사용자 말이 아래 기능') >= 0) { routerAsks.push(String(req.postData())); return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ text: '{"route":"' + routerMode + '"}' }) }); }   // 기능 고르기는 고른 모델(Metis)이 한다
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  const sse = (t, stop) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: ' + JSON.stringify({ done: true, stop: stop || 'end_turn' }) + '\n';
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '', ev = { status: 200, headers: H, contentType: 'text/event-stream' };
    if (body.indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ ...ev, body: sse('yes') });   // 자료를 찾을지 정하는 짧은 판정은 센 대상이 아니다
    if (body.indexOf('사용자 말이 아래 기능') >= 0) { routerAsks.push(body); return route.fulfill({ ...ev, body: sse('{"route":"' + routerMode + '"}') }); }
    if (body.indexOf('틀린 줄만 고쳐') >= 0) { fixes.push(body); return route.fulfill({ ...ev, body: sse(FIXED) }); }
    if (body.indexOf('BeaconScript(.bs) 코드를 짜 주세요') >= 0) { gens.push(body); return route.fulfill({ ...ev, body: sse(genMode === 'refuse' ? '죄송합니다. 도와드릴 수 없습니다.' : DRAFT) }); }
    chat.push(body);
    return route.fulfill({ ...ev, body: sse('평소 채팅 답이에요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForFunction(() => window.TaloricRouter && window.TaloricBeacon && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const idle = () => page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.msg.typing'), null, { timeout: 15000 });
  const fresh = async () => { await page.evaluate(() => { TaloricRouter._forget(); document.getElementById('newBtn').click(); }); chat.length = routerAsks.length = gens.length = fixes.length = 0; };
  const shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

  // 1) 만들고 검증: 코드 요청 → 생성 → 검사 → 고침 → 「통과 N줄 · 고친 곳 M줄」 + 틀렸던 줄을 보여 주는 카드
  await say('Beaconscript로 총 모드 하나 짜줘');
  await page.waitForSelector('.msg.bot .bs-card', { timeout: 15000 }); await idle();
  ok(routerAsks.length === 1 && /- beacon:/.test(routerAsks[0]) && /- beaconcheck:/.test(routerAsks[0]), '후보 beacon, beaconcheck 를 하이쿠가 고른다');
  ok(gens.length === 1 && gens[0].indexOf('총 모드 하나 짜줘') >= 0 && fixes.length === 1 && fixes[0].indexOf('spawn dragon') >= 0 && chat.length === 0, '생성 1번, 남은 틀린 줄만 고침 1번, 평소 채팅은 부르지 않는다');
  const bub = page.locator('.msg.bot .bubble').first(), txt = await bub.innerText();
  ok(/통과 6줄 · 고친 곳 3줄/.test(txt) && /give 1 bomb/.test(txt) && /spawn wolf/.test(txt) && !/give 1 Bomb/.test(await bub.locator('pre').innerText()), '답에 고친 코드와 요약: ' + txt.slice(0, 200));
  const bad = await page.locator('.bs-card .bs-row.bad').count();
  ok(bad === 3 && (await page.locator('.bs-card .bs-why').count()) === 3, '틀렸던 3줄이 빨갛게: ' + bad);
  ok(/Bomb/.test(await page.locator('.bs-card .bs-row.bad .bs-t').first().innerText()), '카드에는 원래 틀린 줄이 보인다');
  ok(/rgb\((?:2[0-9]{2}|1[7-9][0-9]),/.test(await page.locator('.bs-card .bs-row.bad .bs-t').first().evaluate((e) => getComputedStyle(e).color)), '틀린 줄 글자색은 붉은 계열');
  await shot('beacon-make-dark');
  await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'light'); }); await shot('beacon-make-light'); await page.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });

  // 2) 코드 검수: 붙인 코드의 틀린 줄을 빨갛게 + 고친 코드
  await fresh(); routerMode = 'beaconcheck';
  await say('이 코드 검수해 줘\nmod "Mine"\non mine stone:\n    add 1 to variable stones\n    if variable {stones} >= 10\n        say "ten"');
  await page.waitForSelector('.msg.bot .bs-card', { timeout: 15000 }); await idle();
  ok(routerAsks.length === 1 && gens.length === 0 && chat.length === 0, '검수는 AI 생성 없이 검사기로 한다');
  const rows = await page.locator('.bs-card .bs-row').count(), rb = await page.locator('.bs-card .bs-row.bad').count();
  ok(rows === 5 && rb === 2, '5줄 중 2줄이 빨갛다: ' + rows + '/' + rb);
  const t2 = await page.locator('.msg.bot .bubble').first().innerText();
  ok(/add 1 to variable \{stones\}/.test(t2) && /if variable \{stones\} >= 10:/.test(t2) && /통과 5줄 · 고친 곳 2줄/.test(t2), '고친 코드: ' + t2.slice(0, 200));
  await shot('beacon-review-dark');
  await page.setViewportSize({ width: 390, height: 800 });
  const fit = await page.locator('.bs-card').first().evaluate((e) => { const r = e.getBoundingClientRect(); return { right: r.right, w: innerWidth, over: document.documentElement.scrollWidth > innerWidth }; });
  ok(fit.right <= fit.w && !fit.over, '폰 너비에서 카드가 화면 안에 들어온다: ' + JSON.stringify(fit));
  await page.evaluate(() => { const s = document.querySelector('#sidebar, .sidebar'); if (s) s.classList.remove('open'); document.body.classList.remove('side-open'); }); await shot('beacon-review-phone'); await page.setViewportSize({ width: 1000, height: 1000 });

  // 3) 하이쿠가 chat 을 고르면 평소 채팅, 코드 요청에 AI 가 거절해도 평소 채팅으로 간다(막히지 않는다)
  await fresh(); routerMode = 'chat';
  await say('Beaconscript 가 뭐야?'); await idle();
  ok(chat.length === 1 && gens.length === 0 && await page.locator('.bs-card').count() === 0, 'chat 이면 평소 채팅');
  await fresh(); routerMode = 'beacon'; genMode = 'refuse';
  await say('Beaconscript로 총 모드 하나 짜줘'); await idle();
  await page.waitForFunction(() => /평소 채팅 답이에요/.test(document.body.innerText), null, { timeout: 15000 });
  ok(gens.length === 1 && chat.length === 1 && await page.locator('.bs-card').count() === 0, '생성이 거절되면 평소 채팅으로 간다');
  genMode = 'ok';

  // 4) 방금 나온 코드를 검수해 달라는 말(앞 답의 코드를 쓴다)
  await fresh(); routerMode = 'beacon';
  await say('Beaconscript로 총 모드 하나 짜줘'); await page.waitForSelector('.msg.bot .bs-card', { timeout: 15000 }); await idle();
  routerMode = 'beaconcheck'; routerAsks.length = 0;
  await say('방금 코드 맞는지 확인해 줘');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 2 && !document.querySelector('.msg.typing') && /모두 맞아요/.test(document.body.innerText), null, { timeout: 15000 });
  ok(routerAsks.length === 1 && /- beaconcheck:/.test(routerAsks[0]), '앞 답에 코드가 있으면 검수 후보가 된다');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('beacon-browser.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
