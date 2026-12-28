'use strict';
// 실행: node test/ff777-browser.test.js   (Playwright 크롬 필요. 대화에서 FF777 말 → 읽기 답, 보내기 확인 카드, 관리자 빨강 카드, 연결 안내. Supabase 는 가짜(test/fake-ff-db.js)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('ff777-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_DB = fs.readFileSync(path.join(__dirname, 'fake-ff-db.js'), 'utf8');
const FAKE_AUTH = FAKE_DB + `
(function () {
  var ME = 'me-0001', DA = 'da-0002';
  window.__T = { profiles: [{ id: ME, username: 'fry', display_name: '감자' }, { id: DA, username: 'dahye', display_name: '다혜' }],
    friendships: [{ id: 'f1', requester_id: ME, addressee_id: DA, status: 'accepted' }],
    ffc_rooms: [{ id: 'r1', kind: 'dm', name: null, dm_key: [ME, DA].sort().join('_'), last_at: '2026-12-01T05:00:00Z', last_text: 'hi' }],
    ffc_members: [{ room_id: 'r1', user_id: ME, last_read_at: '2026-12-01T01:00:00Z', muted: false }],
    ffc_msgs: [{ id: 1, room_id: 'r1', user_id: DA, body: '안녕', kind: 'text', created_at: '2026-12-01T02:00:00Z' }], ff_coins: [{ user_id: ME, coins: 120, earned: 300, streak: 6, last_day: '2026-11-30' }],
    ff_coin_rates: [{ game: 'stickseum', unit: 'gold', per_coin: 5, active: true }], ff_posts: [] };
  window.__flags = { admin: false }; window.__rpc = [];
  var client = window.makeFFClient(window.__T, ME, window.__flags, window.__rpc);
  var st = { signedIn: true, ff: true, name: '감자' }, ls = [];
  window.__st = st;
  window.TaloricAuth = { init: function () {}, state: function () { return st; }, onChange: function (f) { ls.push(f); }, token: function () { return Promise.resolve('tok'); }, client: function () { return Promise.resolve(client); }, recheck: function () { return Promise.resolve(true); },
    logout: function () { st.signedIn = false; st.ff = false; window.__loggedOut = 1; return Promise.resolve(); }, login: function () { return Promise.resolve(); }, loginFF: function () { return Promise.resolve(); }, loginFFTab: function () { return true; } };
})();`;

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], agents = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH }));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(route.request().url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    agents.push(route.request().postData() || '');
    return route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: {"t":"평소 답이에요."}\n\ndata: {"done":true}\n' });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js await page.waitForFunction(() => window.TaloricFF777 && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); agents.length = 0; };
  const shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

  // 1) 읽기: 카드로 보여 준다. AI·AI 회의 없음
  await say('FF777 안 읽은 채팅 있어?');
  await page.waitForFunction(() => /안 읽은 채팅이 1개/.test((document.querySelector('.msg.bot:last-of-type .bubble') || {}).innerText || ''), null, { timeout: 8000 });
  ok(/다혜/.test(await page.locator('.msg.bot .bubble').last().innerText()) && await page.locator('.gh-card').count() === 0, '안 읽은 채팅 1개, 다혜: 상자 없이 답 글로');
  ok(agents.length === 0 && await page.locator('.panel-host').count() === 0, 'AI 도 AI 회의도 없다');
  ok(await page.evaluate(() => (localStorage.getItem('taloric.v1.convos') || '').includes('"co":1')), '답에 co 표시');
  await shot('01-unread');

  // 2) 쓰기: 확인 카드 → 누르면 보낸다
  await fresh();
  await say('FF777에서 다혜한테 내일 7시에 보자고 보내줘');
  await page.waitForSelector('.gh-card .gh-btns', { timeout: 8000 });
  const card = page.locator('.gh-card');
  ok(/챗 보내기/.test(await card.innerText()) && /내일 7시에 보자/.test(await card.innerText()) && /다혜/.test(await card.innerText()), '확인 카드: 받는 곳, 글');
  ok(await page.evaluate(() => window.__T.ffc_msgs.length) === 1, '카드만 떴고 아직 안 보냈다');
  const sizes = await page.locator('.gh-btns .btn').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height) + 'x' + Math.round(b.getBoundingClientRect().width)));
  ok(sizes.length === 2 && sizes[0] === sizes[1], '단추 두 개 크기가 같다: ' + sizes.join());
  await shot('02-send-card');
  await page.click('.gh-btns .btn.pri');
  await page.waitForFunction(() => window.__T.ffc_msgs.length === 2);
  ok(await page.evaluate(() => window.__T.ffc_msgs[1].body === '내일 7시에 보자' && window.__T.ffc_msgs[1].user_id === 'me-0001'), '내 이름으로 그 글만 보냈다');
  ok(/님에게 보냈어요/.test(await page.locator('.gh-out').first().innerText()), '결과 글');
  await shot('03-sent');

  // 3) 취소는 아무것도 안 한다
  await fresh();
  await say('FF777 다혜한테 "또 보낼게" 보내줘');
  await page.waitForSelector('.gh-card .gh-btns');
  await page.locator('.gh-btns .btn:not(.pri)').click();
  ok(/취소했어요/.test(await page.locator('.gh-out').innerText()) && await page.evaluate(() => window.__T.ffc_msgs.length) === 2, '취소');

  // 4) 관리자가 아니면 카드가 없다. 관리자면 빨강 카드, 처음 포커스 「취소」
  await fresh();
  await say('FF777 관리자로 dahye에게 코인 500개 지급해줘');
  await page.waitForFunction(() => /관리자 계정에서만/.test(document.body.innerText));
  ok(await page.locator('.gh-card').count() === 0, '관리자가 아니면 카드가 없다');
  await page.evaluate(() => { window.__flags.admin = true; TaloricFF777._reset(); });
  await fresh();
  await say('FF777 관리자로 dahye에게 코인 500개 지급해줘');
  await page.waitForSelector('.ff-danger .gh-btns', { timeout: 8000 });
  ok(await page.evaluate(() => document.activeElement && document.activeElement.textContent === '취소'), '처음 포커스는 「취소」');
  ok(await page.locator('.ff-danger .btn.danger').count() === 1 && /되돌릴 수 없어요/.test(await page.locator('.ff-danger').innerText()), '빨강 단추와 되돌릴 수 없음 표시');
  await shot('04-admin-card');
  await page.locator('.ff-danger .btn:not(.danger)').click();
  ok(!(await page.evaluate(() => window.__rpc.some((r) => r[0] === 'ff_coin_give'))), '취소하면 코인 함수를 안 부른다');

  // 5) 코인 계산(읽기)
  await fresh();
  await say('FF777 스틱세움 골드 5000이면 몇 코인이야?');
  await page.waitForFunction(() => /1000코인/.test((document.querySelector('.msg.bot:last-of-type .bubble') || {}).innerText || ''), null, { timeout: 8000 });
  ok(/1000코인/.test(await page.locator('.msg.bot .bubble').last().innerText()), '5000골드 → 1000코인');

  // 6) FF777 계정이 아니면 한 줄 + 단추 하나(AI 는 부르지 않는다)
  await page.evaluate(() => { window.__st.ff = false; });
  await fresh();
  await say('FF777 친구 목록 보여줘');
  await page.waitForSelector('.coach-act .btn');
  ok(/FF777 계정을 연결해 주세요/.test(await page.locator('.msg.bot .bubble').last().innerText()) && await page.locator('.coach-act .btn').innerText() === 'FF777 계정 연결' && agents.length === 0, '연결 한 줄 + 단추 하나');
  await shot('05-link');

  // 7) 평소 질문은 건드리지 않는다
  await page.evaluate(() => { window.__st.ff = true; });
  await fresh();
  await say('친구에게 보낼 생일 축하 글 써줘');
  await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText));
  ok(await page.locator('.gh-card').count() === 0, 'FF777 말이 없으면 평소대로');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('ff777-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
