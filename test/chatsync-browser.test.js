'use strict';
// 실행: node test/chatsync-browser.test.js   (Playwright 크롬이 있을 때만. 로그인과 서버(Supabase)는 가짜로 바꿔 끼운다)
// 대화 계정 저장을 진짜 화면에서 확인한다: 로그인 전에는 서버를 안 부름, 표가 없으면 그대로, 로그인하면 올라감, 다른 기기 대화 받기, 지우기, 모두 지우기, 로그아웃.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('chatsync-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// auth.js 뒤에 붙는 가짜: 로그인 상태, 가짜 서버(taloric_chats 표와 taloric_chat_put 함수), 로그아웃
const FAKE = `
;(function () {
  var A = window.TaloricAuth, o = A.state, cbs = [], oc = A.onChange;
  window.__signed = !!window.__startSigned; window.__calls = []; window.__rows = window.__seedRows || {}; window.__missing = !!window.__startMissing;
  A.onChange = function (f) { cbs.push(f); oc(f); };
  A.state = function () { var s = o.apply(this, arguments) || {}; return Object.assign({}, s, { signedIn: window.__signed }); };
  A.logout = function () { window.__signed = false; cbs.forEach(function (f) { f(A.state()); }); return Promise.resolve(); };
  var client = {
    auth: { getSession: function () { return Promise.resolve({ data: { session: { user: { id: 'user-aaaa-0001' } } } }); } },
    from: function (table) {
      var q = { op: 'select', f: [] };
      var b = {
        select: function () { return b; }, limit: function () { return b; },
        in: function (k, v) { q.f.push(function (r) { return v.indexOf(r[k]) >= 0; }); return b; },
        eq: function (k, v) { q.f.push(function (r) { return r[k] === v; }); return b; },
        lte: function (k, v) { q.f.push(function (r) { return r[k] <= v; }); return b; },
        delete: function () { q.op = 'delete'; return b; },
        order: function () { return b; }, maybeSingle: function () { return b.then(function (r) { return { data: null, error: r.error }; }); }, single: function () { return b; },
        then: function (res, rej) {
          return new Promise(function (resolve) { setTimeout(function () {
            if (table !== 'taloric_chats') return resolve({ data: null, error: { code: 'PGRST205', message: 'other table' } });
            window.__calls.push(q.op);
            if (window.__missing) return resolve({ data: null, error: { code: 'PGRST205', message: 'no table' } });
            var hit = Object.keys(window.__rows).filter(function (id) { return q.f.every(function (f) { return f(window.__rows[id]); }); });
            if (q.op === 'delete') { hit.forEach(function (id) { delete window.__rows[id]; }); return resolve({ data: null, error: null }); }
            resolve({ data: hit.map(function (id) { return JSON.parse(JSON.stringify(window.__rows[id])); }), error: null });
          }, 0); }).then(res, rej);
        }
      };
      return b;
    },
    rpc: function (name, a) {
      return new Promise(function (resolve) { setTimeout(function () {
        if (name !== 'taloric_chat_put') return resolve({ data: null, error: { code: 'PGRST202', message: 'other function' } });   // 출석 보상 같은 다른 기능의 함수 호출은 세지 않는다(표도 taloric_chats 만 센다)
        window.__calls.push('rpc');
        if (window.__missing) return resolve({ data: null, error: { code: 'PGRST202', message: 'no function' } });
        var cur = window.__rows[a.p_id];
        if (cur && cur.updated_ms > a.p_updated) return resolve({ data: 'stale', error: null });
        window.__rows[a.p_id] = { id: a.p_id, kind: a.p_kind, project_id: a.p_project, title: a.p_title, updated_ms: a.p_updated, messages: a.p_messages };
        resolve({ data: 'ok', error: null });
      }, 0); });
    }
  };
  A.client = function () { return Promise.resolve(client); };
})();`;

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async (init, storage) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route('**/js/auth.js', async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()) + FAKE }); });
    await page.addInitScript((o) => { Object.assign(window, o.init); if (o.storage) Object.keys(o.storage).forEach((k) => { if (!sessionStorage.getItem('seeded')) localStorage.setItem(k, o.storage[k]); }); sessionStorage.setItem('seeded', '1'); }, { init, storage });
    await page.goto(url);
    await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });
    return page;
  };
  const say = async (page, text) => { await page.fill('#input', text); await page.click('#sendBtn'); };
  const titles = (page) => page.$$eval('#history .conv-open', (b) => b.map((x) => x.textContent));
  const convo = (id, updated, texts, extra) => Object.assign({ id, title: '제목 ' + id, updated, messages: texts.map((t, i) => ({ role: i % 2 ? 'bot' : 'user', text: t, ts: updated - 50 + i })) }, extra || {});
  const row = (id, updated, texts, kind) => ({ id, kind: kind || 'chat', project_id: null, title: '서버 ' + id, updated_ms: updated, messages: texts.map((t, i) => ({ role: i % 2 ? 'bot' : 'user', text: t, ts: updated - 50 + i })) });
  const server = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__rows)));
  const local = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos') || '[]'));

  // ===== 로그인 전: 서버를 전혀 부르지 않고 지금처럼 이 브라우저에만 저장 =====
  const p0 = await open({ __startSigned: false });
  await say(p0, '로그인 전에 쓰는 말');
  await p0.waitForFunction(() => document.querySelectorAll('#thread .msg.bot').length >= 1, null, { timeout: 8000 });
  await p0.waitForTimeout(5500);
  ok((await local(p0)).length === 1 && (await p0.evaluate(() => window.__calls.length)) === 0, '로그인 전: 서버 요청 0, 브라우저에만 저장');
  await p0.close();

  // ===== 표가 없을 때(SQL 적용 전): 확인 한 번뿐이고 지금처럼 동작 =====
  const p1 = await open({ __startSigned: true, __startMissing: true });
  await say(p1, '표가 없을 때 쓰는 말');
  await p1.waitForFunction(() => document.querySelectorAll('#thread .msg.bot').length >= 1, null, { timeout: 8000 });
  await p1.waitForTimeout(5500);
  ok((await local(p1)).length === 1 && (await p1.evaluate(() => window.__calls.length)) === 1, 'SQL 적용 전: 표 확인 1번뿐, 대화는 그대로: ' + (await p1.evaluate(() => window.__calls.join())));
  await p1.close();

  // ===== 로그인 + 표 있음: 합치기, 받기, 올리기 =====
  const seed = { 'conv-srv-00001': row('conv-srv-00001', 5000, ['다른 기기에서 쓴 말', '다른 기기의 답']), 'conv-srv-00002': row('conv-srv-00002', 4000, ['회의 질문', '회의 답'], 'meeting') };
  const mine = [convo('conv-loc-00001', 3000, ['이 브라우저에 있던 말', '이 브라우저의 답'])];
  const p2 = await open({ __startSigned: true, __seedRows: seed }, { 'taloric.v1.convos': JSON.stringify(mine) });
  await p2.waitForFunction(() => document.querySelectorAll('#history .conv-open').length >= 3, null, { timeout: 8000 });
  ok((await titles(p2)).join('|') === '서버 conv-srv-00001|서버 conv-srv-00002|제목 conv-loc-00001', '다른 기기 대화를 받고 이 브라우저 대화도 그대로: ' + (await titles(p2)));
  ok((await local(p2)).find((c) => c.id === 'conv-srv-00002').meeting === true, '회의 종류가 따라온다');
  await p2.waitForFunction(() => window.__rows['conv-loc-00001'], null, { timeout: 8000 });
  ok(Object.keys(await server(p2)).length === 3, '처음 로그인하면 이 브라우저 대화가 계정으로 합쳐진다');
  // 받은 대화 열어 보기
  await p2.click('#history .conv-open:has-text("서버 conv-srv-00001")');
  ok((await p2.$$eval('#thread .msg .bubble', (b) => b.map((x) => x.textContent))).join('|') === '다른 기기에서 쓴 말|다른 기기의 답', '받은 대화가 그대로 열린다');
  // 이어 쓰면 잠시 뒤 서버에 올라간다(사진, 파일 같은 건 안 올라간다)
  await say(p2, '이어서 쓰는 말 sk-abcdefghijklmnopqrstuvwx');
  await p2.waitForFunction(() => window.__rows['conv-srv-00001'] && window.__rows['conv-srv-00001'].messages.length >= 3, null, { timeout: 10000 });
  const up = (await server(p2))['conv-srv-00001'];
  ok(up.messages[2].text === '이어서 쓰는 말 [비밀 값]' && up.updated_ms > 5000, '이어 쓴 말이 올라가고 비밀 키는 가려진다');
  ok(!/"files"|"docs"|"snd"|"evidence"|"fb"/.test(JSON.stringify(up)), '올라간 행에 카드와 평가는 없다');
  ok((await local(p2)).find((c) => c.id === 'conv-srv-00001').messages[2].text === '이어서 쓰는 말 sk-abcdefghijklmnopqrstuvwx', '이 브라우저에는 원래 글이 그대로');
  // 다른 기기에서 더 새로 고친 대화는 다음 맞춤 때 받는다
  await p2.evaluate(() => { var r = window.__rows['conv-loc-00001']; r.updated_ms = Date.now() - 1000; r.messages.push({ role: 'user', text: '다른 기기에서 또 씀', ts: r.updated_ms }); r.title = '바뀐 제목'; });
  await p2.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // 보이는 상태라 맞춤 요청(30초 안이면 건너뜀)
  await p2.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); });
  await p2.waitForTimeout(100);
  // 단추로 바로 맞추기 위해 online 이벤트(0초 제한)를 쓴다
  await p2.evaluate(() => window.dispatchEvent(new Event('online')));
  await p2.waitForFunction(() => /바뀐 제목/.test(document.getElementById('history').textContent), null, { timeout: 8000 });
  ok((await local(p2)).find((c) => c.id === 'conv-loc-00001').messages.length === 3, '다른 기기에서 고친 대화를 받는다');

  // 한 대화 지우기 → 서버에서도 지워진다
  await p2.hover('#history .conv:has-text("서버 conv-srv-00002")');
  const del = p2.locator('#history .conv:has-text("서버 conv-srv-00002") .conv-del');
  await del.click(); await del.click();
  await p2.waitForFunction(() => !window.__rows['conv-srv-00002'], null, { timeout: 8000 });
  ok(!!(await server(p2))['conv-srv-00001'] && !(await server(p2))['conv-srv-00002'], '하나 지우기는 서버에서도 그 대화만 지운다');

  // 모든 대화 지우기(설정 > 계정과 대화) → 서버에서도
  await p2.click('#settingsBtn'); await p2.click('#tab-g-account');
  await p2.click('#clearAll'); await p2.click('#clearAll');
  await p2.waitForFunction(() => Object.keys(window.__rows).length === 0, null, { timeout: 8000 });
  ok((await local(p2)).length === 0 && Object.keys(await server(p2)).length === 0, '모든 대화 지우기는 이 브라우저와 서버 모두');
  await p2.close();

  // ===== 로그아웃: 올라간 대화는 이 브라우저에서 치우고 서버에는 그대로 =====
  const p3 = await open({ __startSigned: true, __seedRows: { 'conv-srv-00009': row('conv-srv-00009', 7000, ['계정에 있는 말', '답']) } });
  await p3.waitForFunction(() => document.querySelectorAll('#history .conv-open').length >= 1, null, { timeout: 8000 });
  await p3.click('#settingsBtn'); await p3.click('#tab-g-account');
  await p3.click('#loginBtn');
  await p3.waitForFunction(() => document.querySelectorAll('#history .conv-open').length === 0, null, { timeout: 8000 });
  await p3.click('#settingsClose');
  ok((await local(p3)).length === 0 && Object.keys(await server(p3)).length === 1, '로그아웃하면 이 브라우저에서는 치우고 서버 것은 그대로');
  await say(p3, '로그아웃한 채로 쓰는 말');
  await p3.waitForFunction(() => document.querySelectorAll('#thread .msg.bot').length >= 1, null, { timeout: 8000 });
  const calls = await p3.evaluate(() => window.__calls.length);
  await p3.waitForTimeout(5500);
  ok((await local(p3)).length === 1 && (await p3.evaluate(() => window.__calls.length)) === calls && Object.keys(await server(p3)).length === 1, '로그아웃한 뒤에는 서버에 아무것도 올리지 않는다');
  await p3.close();

  await browser.close(); srv.close();
  assert.deepStrictEqual(errors, [], '콘솔 오류: ' + errors.join(' | '));
  console.log('chatsync-browser OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
