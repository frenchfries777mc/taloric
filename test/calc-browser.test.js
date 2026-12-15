'use strict';
// 실행: node test/calc-browser.test.js   (Playwright 크롬 필요. 숫자 질문 → /calc 가 계산한 카드가 말풍선 밑에 붙는다. 서버와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다(다크, 라이트, 폰).
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('calc-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const CARD = { status: 'ok', lead: '달무리장어가 나오려면 평균 **20**번 시도해야 해요. 10번 안에 한 번이라도 나올 확률은 약 40.1%예요.', card: { chip: '계산', title: '달무리장어', steps: [{ f: 'p = 5 ÷ 100', note: '가중치 ÷ 가중치 합', r: '0.05' }, { f: '평균 횟수 = 1 ÷ p', r: '20번' }, { f: '10번 중 1번 이상 = 1 − (1 − 0.05)^10', note: '= 1 − 0.5987', r: '40.1%' }],
  table: { cols: ['물고기', '값(원)', '가중치(%)'], rows: [{ c: ['은빛멸치', '20', '50'], use: 0 }, { c: ['푸른도미', '60', '30'], use: 0 }, { c: ['붉은잉어', '150', '15'], use: 0 }, { c: ['달무리장어', '400', '5'], use: 1 }], more: 0, foot: { label: '합계', v: '100', ok: 1 } },
  source: { title: '박스타운 자료 › 낚시 확률표', url: 'https://frenchfries777.com/prototypes/', code: 'jobs.js:520' } } };
const PARTIAL = { status: 'partial', lead: '알 수 없어요. 자료에 한 번에 걸리는 시간이 없어요. 값 × 확률로 계산한 한 번당 기대값은 70.5이에요.', card: { chip: '일부만 계산', title: '낚시 한 번당 기대값', steps: [{ f: 'Σ 값 × 확률', note: '20×50 + …', r: '70.5' }, { f: '한 번에 걸리는 시간', note: '이 값이 없어서 그 기준의 값은 계산하지 않았어요', r: '모름', warn: 1 }], table: { cols: ['물고기', '값(원)', '가중치(%)'], rows: [{ c: ['은빛멸치', '20', '50'], use: 1 }], more: 0, miss: '한 번에 걸리는 시간 — 찾은 자료에 없음' }, source: { title: '박스타운 자료', url: '' } } };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const errors = [], agents = [], calcs = []; let mode = 'ok';
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const u = req.url();
    if (/\/calc$/.test(u)) { const b = JSON.parse(req.postData() || '{}'); calcs.push(b); if (mode === 'plan') return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(b.plan ? CARD : { status: 'plan', prompt: 'PLAN-PROMPT 달무리장어' }) }); return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(mode === 'ok' ? CARD : mode === 'partial' ? PARTIAL : { status: 'none' }) }); }
    if (/\/answer$/.test(u)) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if ((route.request().postData() || '').indexOf('yes 나 no 한 단어로만') >= 0) return route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: {"t":"yes"}\n\ndata: {"done":true}\n' });   // 자료를 찾을지 정하는 짧은 판정은 센 대상이 아니다
    agents.push(route.request().postData() || '');
    if (/PLAN-PROMPT/.test(route.request().postData() || '')) return route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: {"t":"{\\"op\\":\\"chance\\"}"}\n\ndata: {"done":true}\n' });
    route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: {"t":"평소 답이에요."}\n\ndata: {"done":true}\n' });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js await page.waitForFunction(() => window.TaloricCalc && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };

  // 1) 계산 카드: 결과 문장 + 카드, 평소 AI 는 부르지 않는다
  await say('박스타운 낚시에서 달무리장어 평균 몇 번 해야 나와?');
  await page.waitForSelector('.calc-card', { timeout: 8000 });
  ok(calcs.length === 1 && /달무리장어/.test(calcs[0].q), '/calc 에 질문을 보냄');
  ok(agents.length === 0, '계산이 되면 AI(Haiku)를 부르지 않음');
  ok(/평균 20번 시도해야 해요/.test(await page.locator('.msg.bot .bubble').last().innerText()) && await page.locator('.msg.bot .bubble strong').count() === 1, '결과 문장(굵게)');
  ok(await page.locator('.calc-card .cc-st').count() === 3 && await page.locator('.calc-card tr.use').count() === 1 && /달무리장어/.test(await page.locator('.calc-card tr.use').innerText()), '단계 3개, 쓴 행 강조');
  ok(/∑ 계산/.test(await page.locator('.cc-chip').innerText()) && await page.locator('.cc-chip.unk').count() === 0, '계산 칩');
  ok(await page.locator('.cc-src a').getAttribute('href') === 'https://frenchfries777.com/prototypes/' && await page.locator('.cc-src a').getAttribute('rel') === 'noopener noreferrer', '출처 링크');
  ok(await page.locator('.msg.bot.unknown').count() === 0, '"모르겠어요" 표정이 아님');
  // 2) 대화에 저장 → 새로 열어도 카드가 그대로
  const saved = await page.evaluate(() => (localStorage.getItem('taloric.v1.convos') || '').includes('"calc":{'));
  ok(saved, '카드가 대화에 저장됨');
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'real-dark-desk.png') }); }
  await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); }); await page.waitForSelector('.calc-card', { timeout: 8000 }).catch(async () => { const c = page.locator('.conv').first(); if (await c.count()) { await c.click(); await page.waitForSelector('.calc-card', { timeout: 5000 }); } });
  ok(await page.locator('.calc-card .cc-st').count() === 3, '다시 열어도 카드가 보임');

  // 3) 계산 못 하면(none) 평소 답
  mode = 'none'; await page.evaluate(() => document.getElementById('newBtn').click());
  const before = agents.length; await say('이 게임 재미있어요? 확률 높은 직업 알려줘');
  await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText), null, { timeout: 8000 });
  ok(agents.length === before + 1 && await page.locator('.calc-card').count() === 0, 'none 이면 평소 답, 카드 없음');
  // 3-2) 서버 AI 가 모두 실패(status plan) → 화면이 Haiku 에게 계획만 받아 다시 보내면 카드가 나온다
  mode = 'plan'; await page.evaluate(() => document.getElementById('newBtn').click());
  const c0 = calcs.length; agents.length = 0; await say('박스타운 낚시에서 달무리장어 평균 몇 번 해야 나와?');
  await page.waitForSelector('.calc-card', { timeout: 8000 });
  ok(calcs.length === c0 + 2 && !calcs[c0].plan && /op/.test(calcs[c0 + 1].plan || ''), '계획을 부탁받으면 Haiku 글을 plan 으로 다시 보냄');
  ok(agents.length === 1 && /PLAN-PROMPT/.test(agents[0]), 'Haiku 는 계획 한 번만 부름');
  // 4) 일부만 계산
  mode = 'partial'; await page.evaluate(() => document.getElementById('newBtn').click());
  await say('낚시로 1분에 얼마나 벌어?');
  await page.waitForSelector('.calc-card .cc-chip.unk', { timeout: 8000 });
  ok(/모름/.test(await page.locator('.cc-st.warn .cc-r').innerText()) && await page.locator('.calc-card tr.miss').count() === 1, '모름 줄과 점선 행');
  ok(await page.locator('.cc-src a').count() === 0 && await page.locator('.cc-src span').count() === 1, '주소가 없으면 링크 없이 글자만');
  if (process.env.SHOTS) { await page.screenshot({ path: path.join(process.env.SHOTS, 'real-partial-dark-desk.png') }); await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await page.screenshot({ path: path.join(process.env.SHOTS, 'real-partial-light-desk.png') }); }
  // 5) 폰 폭
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '폰 폭에서 가로 스크롤이 없음');
  if (process.env.SHOTS) { await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await page.screenshot({ path: path.join(process.env.SHOTS, 'real-partial-dark-phone.png') }); }
  // 6) 서버가 이상한 카드를 줘도 안전하게 거른다
  const bad = await page.evaluate(() => { var C = window.TaloricCalc; return [C.clean({ chip: '계산', steps: [{ f: '<img src=x onerror=alert(1)>', r: 'x' }], source: { title: 't', url: 'javascript:alert(1)' } }), C.clean({ chip: '계산', steps: [] }), C.clean('x')]; });
  ok(bad[0] && bad[0].source.url === '' && bad[1] === null && bad[2] === null, '주소는 이 사이트만, 빈 카드는 버림');
  ok(await page.evaluate(() => { var e = TaloricCalc.build({ chip: '계산', steps: [{ f: '<b>x</b>', r: '1' }] }); return e.querySelector('b') === null && /<b>x<\/b>/.test(e.textContent); }), '글은 textContent 로만 들어감(HTML 안 먹힘)');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('calc-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
