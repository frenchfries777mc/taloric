'use strict';
// 실행: node test/share-browser.test.js   (Playwright 크롬이 있을 때만. 로그인과 서버(Supabase)는 가짜로 바꿔 끼운다)
// 공유 링크를 진짜 화면에서 확인한다: 로그인 전 잠긴 버튼, 공유 창 미리보기와 빼기, 링크 만들기·갱신·중지, 사이드바 표시,
// 링크를 연 사람(로그인 없이) 읽기 전용 화면, 복사해서 이어 쓰기, 끝난 링크.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('share-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const TOKEN = 'k3Vx9QmTz2LpWb7eRu4NaA', GONE_TOKEN = 'zzzzzzzzzzzzzzzzzzzzzz';

const FAKE = `
;(function () {
  var A = window.TaloricAuth, o = A.state, cbs = [], oc = A.onChange;
  window.__signed = !!window.__startSigned; window.__calls = []; window.__shares = window.__seedShares || {}; window.__missing = !!window.__startMissing; window.__open = window.__openData || {};
  A.onChange = function (f) { cbs.push(f); oc(f); };
  A.state = function () { var s = o.apply(this, arguments) || {}; return Object.assign({}, s, { signedIn: window.__signed }); };
  var client = {
    auth: { getSession: function () { return Promise.resolve({ data: { session: { user: { id: 'user-aaaa-0001' } } } }); } },
    from: function (table) {
      var q = { op: 'select', f: [] };
      var b = {
        select: function () { return b; }, limit: function () { return b; },
        in: function () { return b; }, lte: function () { return b; },
        eq: function (k, v) { q.f.push(function (r) { return r[k] === v; }); return b; },
        delete: function () { q.op = 'delete'; return b; },
        then: function (res, rej) {
          return new Promise(function (resolve) { setTimeout(function () {
            if (table === 'taloric_chats') return resolve({ data: [], error: null });
            window.__calls.push(table + '.' + q.op);
            if (window.__missing) return resolve({ data: null, error: { code: 'PGRST205', message: 'no table' } });
            var hit = Object.keys(window.__shares).filter(function (id) { return q.f.every(function (f) { return f(window.__shares[id]); }); });
            if (q.op === 'delete') { hit.forEach(function (id) { delete window.__shares[id]; }); return resolve({ data: null, error: null }); }
            resolve({ data: hit.map(function (id) { return { token: window.__shares[id].token, chat_id: id, mode: 'view', expires_at: window.__shares[id].expires_at }; }), error: null });
          }, 0); }).then(res, rej);
        }
      };
      return b;
    },
    rpc: function (name, a) {
      return new Promise(function (resolve) { setTimeout(function () {
        window.__calls.push(name);
        if (name === 'taloric_chat_put') return resolve({ data: 'ok', error: null });
        if (name === 'taloric_share_create') {
          window.__lastCreate = a;
          if (window.__createError) return resolve({ data: null, error: { message: window.__createError } });
          var cur = window.__shares[a.p_chat];
          window.__shares[a.p_chat] = { chat_id: a.p_chat, token: cur ? cur.token : '${TOKEN}', expires_at: a.p_ttl_days ? new Date(Date.now() + a.p_ttl_days * 86400000).toISOString() : null };
          return resolve({ data: window.__shares[a.p_chat].token, error: null });
        }
        if (name === 'taloric_share_open') {
          if (window.__openNet) return resolve({ data: null, error: { message: 'network', code: '' } });
          return resolve({ data: window.__open[a.p_token] || null, error: null });
        }
        resolve({ data: null, error: { code: 'PGRST202', message: 'no function' } });
      }, 0); });
    }
  };
  A.client = function () { return Promise.resolve(client); };
})();`;

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async (init, storage, hash) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route('**/js/auth.js', async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()) + FAKE }); });
    await page.addInitScript((o) => { Object.assign(window, o.init); if (o.storage) Object.keys(o.storage).forEach((k) => { if (!sessionStorage.getItem('seeded')) localStorage.setItem(k, o.storage[k]); }); sessionStorage.setItem('seeded', '1'); }, { init, storage });
    await page.goto(base + (hash || ''));
    return page;
  };
  const T = 1700000000000;
  const convo = { id: 'conv-share-0001', title: '스틱시움 팀 짜기', updated: T, messages: [
    { role: 'user', text: '4명 팀 짜는 법', ts: T - 40 },
    { role: 'bot', text: '역할을 나누세요', ts: T - 30, sources: [{ title: '가이드', url: 'https://ko.wikipedia.org/wiki/x' }] },
    { role: 'user', text: '내 키 sk-ant-api03-abcdefghijklmnopqrstuvwx 로 연결해도 돼?', ts: T - 20 },
    { role: 'bot', text: '붙여 넣지 마세요', ts: T - 10 }] };
  const store = { 'taloric.v1.convos': JSON.stringify([convo]) };
  const local = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos') || '[]'));

  // ===== 로그인 전: 공유 버튼은 잠긴 모양, 누르면 로그인 창 =====
  const p0 = await open({ __startSigned: false }, store);
  await p0.click('#history .conv-open');
  await p0.waitForSelector('#shareBtn:not([hidden])');
  ok(await p0.$eval('#shareBtn', (b) => b.classList.contains('lock') && b.textContent === '공유'), '로그인 전: 잠긴 모양의 공유 버튼');
  await p0.click('#shareBtn');
  await p0.waitForSelector('.lg-sheet', { timeout: 3000 });
  ok(!(await p0.$('.sh-back')) && (await p0.evaluate(() => window.__calls.length)) === 0, '로그인 창이 뜨고 서버는 안 부름');
  await p0.close();

  // ===== 로그인 + 새 대화에는 버튼이 없다 =====
  const p1 = await open({ __startSigned: true }, store);
  await p1.waitForTimeout(300);
  ok(await p1.$eval('#shareBtn', (b) => b.hidden), '대화를 열기 전에는 공유 버튼 없음');
  await p1.click('#history .conv-open');
  await p1.waitForSelector('#shareBtn:not([hidden])');
  await p1.click('#shareBtn');
  await p1.waitForSelector('.sh-sheet');
  const rowsTxt = await p1.$$eval('.sh-row', (r) => r.map((x) => x.textContent));
  ok(rowsTxt.length === 4 && !rowsTxt.join('').includes('sk-ant') && rowsTxt[2].includes('가려짐'), '미리보기: 4줄, 키는 가려져 보이고 가려짐 표시: ' + rowsTxt.join(' / '));
  ok((await p1.textContent('.sh-r')) === '1곳 가려짐', '가려진 곳 수');
  ok(await p1.$eval('.sh-seg button[aria-pressed="true"]', (b) => b.textContent === '30일'), '기본 30일');
  // 한 줄 빼고 7일로 만들기
  await p1.click('.sh-row:nth-child(4) .sh-ck');
  await p1.click('.sh-seg button:has-text("7일")');
  await p1.click('.sh-foot .btn.pri');
  await p1.waitForSelector('.sh-url:visible');
  ok((await p1.textContent('.sh-url')).endsWith('#/s/' + TOKEN), '링크가 보인다');
  const created = await p1.evaluate(() => window.__lastCreate);
  ok(created.p_chat === 'conv-share-0001' && created.p_updated === T && created.p_ttl_days === 7 && JSON.stringify(created.p_skip) === '["bot|' + (T - 10) + '"]', '서버 호출 값: ' + JSON.stringify(created));
  ok(await p1.isVisible('.sh-foot .btn.danger') && (await p1.isVisible('.sh-foot .btn:has-text("닫기")')), '중지와 닫기');
  ok((await p1.textContent('.sh-foot .btn:has-text("갱신")')) === '최신으로 갱신', '갱신 버튼');
  await p1.keyboard.press('Escape');
  ok(!(await p1.$('.sh-back')), 'Esc 로 닫기');
  ok((await p1.textContent('#shareBtn')) === '공유 중', '버튼이 공유 중으로');
  ok((await p1.textContent('#history .conv-tag')) === '공유 중', '사이드바에 공유 중 표시');
  // 다시 열면 만든 링크가 바로 보이고, 중지하면 사라진다
  await p1.click('#shareBtn');
  await p1.waitForSelector('.sh-url:visible');
  await p1.click('.sh-foot .btn.danger');
  await p1.waitForSelector('.sh-back', { state: 'detached' });
  ok((await p1.evaluate(() => Object.keys(window.__shares).length)) === 0 && (await p1.textContent('#shareBtn')) === '공유' && !(await p1.$('#history .conv-tag')), '중지: 서버에서 지워지고 표시도 사라짐');
  // 오류 문구
  await p1.evaluate(() => { window.__createError = 'taloric_share_max'; });
  await p1.click('#shareBtn');
  await p1.waitForSelector('.sh-sheet');
  await p1.click('.sh-foot .btn.pri');
  await p1.waitForFunction(() => document.querySelector('.sh-msg').textContent.length > 0);
  ok(/20개/.test(await p1.textContent('.sh-msg')) && !(await p1.isVisible('.sh-url')), '한도 오류 문구, 링크 없음');
  await p1.close();

  // ===== SQL 적용 전: 공유 버튼 자체를 숨긴다 =====
  const pm = await open({ __startSigned: true, __startMissing: true }, store);
  await pm.click('#history .conv-open');
  await pm.waitForFunction(() => window.__calls.includes('taloric_shares.select'));
  await pm.waitForTimeout(200);
  ok(await pm.$eval('#shareBtn', (b) => b.hidden), '서버 준비 전에는 숨김');
  await pm.close();

  // ===== 링크를 연 사람(로그인 없이) =====
  const openData = {}; openData[TOKEN] = { title: '스틱시움 팀 짜기', expires_at: new Date(Date.now() + 5 * 86400000).toISOString(), updated_at: new Date().toISOString(), messages: [
    { role: 'user', text: '4명 팀 짜는 법', ts: 1 }, { role: 'bot', text: '**역할**을 나누세요 <img src=x onerror=alert(1)>', ts: 2, sources: [{ title: '가이드', url: 'https://ko.wikipedia.org/wiki/x' }, { title: '나쁜', url: 'https://evil.example/x' }] }] };
  const p2 = await open({ __startSigned: false, __openData: openData }, null, '#/s/' + TOKEN);
  await p2.waitForSelector('.sh-band');
  ok((await p2.textContent('.sh-ro')) === '읽기 전용' && (await p2.textContent('.sh-bt')) === '스틱시움 팀 짜기' && /5일 남음/.test(await p2.textContent('.sh-exp')), '읽기 전용 띠와 남은 날');
  ok((await p2.$$('.sh-msgs .msg')).length === 2 && (await p2.$('.sh-msgs strong')) !== null && !(await p2.$('.sh-msgs img')), '말풍선과 마크다운, 위험한 태그는 그려지지 않음');
  ok((await p2.$$('.sh-msgs a.source-chip')).length === 1, '출처는 허용된 주소만');
  ok(await p2.$eval('.sh-lockbox', (b) => b.textContent.includes('이어 쓰려면')) && !(await p2.isVisible('#shareBtn')), '입력창은 잠김, 공유 버튼 없음');
  ok((await p2.evaluate(() => window.__calls)).join() === 'taloric_share_open', '서버 호출은 열기 하나뿐');
  ok((await local(p2)).length === 0, '열기만 해서는 이 브라우저에 아무것도 저장 안 됨');
  await p2.click('.sh-band .btn.pri');
  await p2.waitForSelector('.sh-view', { state: 'detached' });
  const L = await local(p2);
  ok(L.length === 1 && L[0].title === '스틱시움 팀 짜기' && L[0].messages.length === 2 && L[0].memN === 2 && L[0].id !== TOKEN, '복사해서 이어 쓰기: 새 대화가 생기고 기억 추출 대상에서 뺌');
  ok((await p2.evaluate(() => location.hash)) === '' && (await p2.$$('#thread .msg')).length === 2 && (await p2.evaluate(() => window.__calls)).join() === 'taloric_share_open', '주소 조각이 지워지고 대화가 열리며 서버에는 아무것도 안 올라감');
  await p2.close();

  // ===== 끝난 링크, 네트워크 오류 =====
  const p3 = await open({ __startSigned: false, __openData: {} }, null, '#/s/' + GONE_TOKEN);
  await p3.waitForSelector('.sh-center h2');
  ok((await p3.textContent('.sh-center h2')) === '공유가 끝났어요', '없는·만료된 링크');
  await p3.click('.sh-center .btn.pri');
  ok(!(await p3.$('.sh-view')) && (await p3.evaluate(() => location.hash)) === '', '새 대화 시작으로 돌아옴');
  await p3.close();
  const p4 = await open({ __startSigned: false, __openNet: true }, null, '#/s/' + TOKEN);
  await p4.waitForSelector('.sh-center h2');
  ok((await p4.textContent('.sh-center h2')) === '불러오지 못했어요' && (await p4.textContent('.sh-center .btn')) === '다시 시도', '네트워크 오류는 다시 시도');
  await p4.close();

  await browser.close(); srv.close();
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  console.log('share-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
