'use strict';
// 실행: node test/room-browser.test.js   (Playwright 크롬이 있을 때만. 로그인과 서버(Supabase)는 가짜로 바꿔 끼운다)
// 같이 쓰기 방을 진짜 화면에서 확인한다: 공유 창의 같이 쓰기 선택, 로그인 없이 읽기만, 들어가기와 보내기, AI 답은 질문한 사람 브라우저가 올림(room: true),
// 다른 사람 질문에 AI 가 답하는 중이면 글만 남음, 새 글 가져오기, 방장의 내보내기, 내보내진 사람·끝난 방, 내 대화로 복사.
// 그리고 방의 AI 답이 내 폴더·기억·활동 기록을 쓰지 않는지(TaloricAgent.run 의 room 길)도 본다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('room-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const TOKEN = 'k3Vx9QmTz2LpWb7eRu4NaA';

// 서버를 흉내 낸다: window.__room 에 방 상태가 있고, 시험이 직접 바꾼다(다른 사람이 쓴 글, 내보내기 …)
const FAKE = `
;(function () {
  var A = window.TaloricAuth, cbs = [], o = A.state, oc = A.onChange;
  window.__signed = !!window.__startSigned; window.__calls = []; window.__shares = {};
  window.__room = Object.assign({ me: null, kicked: false, owner: false, members: [1, 2], busy: null, msgs: [], nextId: 10, gone: false, joinError: '', sayAi: true, sayError: '' }, window.__roomInit || {});
  window.__open = window.__openData || {};
  A.onChange = function (f) { cbs.push(f); oc(f); };
  A.state = function () { var s = o.apply(this, arguments) || {}; return Object.assign({}, s, { signedIn: window.__signed }); };
  var R = window.__room;
  var client = {
    auth: { getSession: function () { return Promise.resolve({ data: { session: { user: { id: 'user-aaaa-0001' } } } }); } },
    from: function () { var b = { select: function () { return b; }, eq: function () { return b; }, delete: function () { return b; }, then: function (res, rej) { return Promise.resolve({ data: [], error: null }).then(res, rej); } }; return b; },
    rpc: function (name, a) {
      return new Promise(function (resolve) { setTimeout(function () {
        window.__calls.push(name); (window.__args = window.__args || []).push({ name: name, a: a });
        var ok = function (d) { resolve({ data: d, error: null }); }, bad = function (m) { resolve({ data: null, error: { message: m } }); };
        if (name === 'taloric_chat_put') return ok('ok');
        if (name === 'taloric_share_create') { window.__lastCreate = a; window.__shares[a.p_chat] = { token: '${TOKEN}', mode: a.p_mode || 'view' }; return ok('${TOKEN}'); }
        if (name === 'taloric_share_open') return ok(window.__open[a.p_token] || null);
        if (name === 'taloric_room_poll') {
          if (R.gone) return ok(null);
          return ok({ me: R.me, kicked: R.kicked, owner: R.owner, members: R.members, busy: R.busy, msgs: R.msgs.filter(function (m) { return m.id > (a.p_after || 0); }) });
        }
        if (name === 'taloric_room_join') { if (R.joinError) return bad(R.joinError); R.me = R.me || 3; if (R.members.indexOf(R.me) < 0) R.members = R.members.concat([R.me]); return ok({ me: R.me }); }
        if (name === 'taloric_room_say') {
          if (R.sayError) return bad(R.sayError);
          var id = R.nextId++; R.msgs.push({ id: id, member: R.me, role: 'user', text: a.p_text, ts: Date.now() });
          if (R.sayAi) R.busy = R.me;
          return ok({ id: id, ai: R.sayAi, text: a.p_text, me: R.me });
        }
        if (name === 'taloric_room_answer') {
          var nid = null; R.busy = null;
          if (a.p_ok && a.p_text) { nid = R.nextId++; R.msgs.push({ id: nid, member: R.me, role: 'bot', text: a.p_text, sources: a.p_sources, ts: Date.now() }); }
          return ok(nid);
        }
        if (name === 'taloric_room_kick') { R.members = R.members.filter(function (m) { return m !== a.p_member; }); return ok(true); }
        resolve({ data: null, error: { code: 'PGRST202', message: 'no function' } });
      }, 0); });
    }
  };
  A.client = function () { return Promise.resolve(client); };
  A.token = function () { return Promise.resolve('tok'); };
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
    await page.goto(base + (hash || '')); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
    return page;
  };
  const roomData = { title: '스틱시움 팀 짜기', expires_at: new Date(Date.now() + 5 * 86400000).toISOString(), updated_at: new Date().toISOString(), mode: 'room', messages: [
    { role: 'user', text: '4명 팀 짜는 법', ts: 1 }, { role: 'bot', text: '역할을 나누세요', ts: 2 }] };
  const T = 1700000000000;
  const convo = { id: 'conv-room-0001', title: '팀 짜기', updated: T, messages: [{ role: 'user', text: '4명 팀 짜는 법', ts: T - 40 }, { role: 'bot', text: '역할을 나누세요', ts: T - 30 }] };
  const store = { 'taloric.v1.convos': JSON.stringify([convo]) };
  const openData = {}; openData[TOKEN] = roomData;
  // AI 부르기는 가짜로: 어떤 질문이 어떤 모양으로 오는지만 본다
  const fakeAgent = () => { window.__runs = []; TaloricAgent.run = function (o) { window.__runs.push({ room: o.room, project: o.project || null, skill: o.skill || null, msgs: o.messages.map((m) => m.role + ':' + m.text) }); o.ui.stream('답'); o.ui.stream('답이에요 연락은 모두 방에서'); o.ui.sources([{ title: '가이드', url: 'https://ko.wikipedia.org/wiki/x' }]); o.ui.endBubble(); return window.__slow ? new Promise((r) => setTimeout(() => r({ text: '답이에요' }), 600)) : Promise.resolve({ text: '답이에요' }); }; };

  // ===== 공유 창에서 같이 쓰기를 고르면 방이 된다 =====
  const pa = await open({ __startSigned: true }, store);
  await pa.click('#history .conv-open');
  await pa.waitForSelector('#shareBtn:not([hidden])');
  await pa.click('#shareBtn');
  await pa.waitForSelector('.sh-sheet');
  ok((await pa.$$('.sh-seg')).length === 2 && await pa.$eval('.sh-seg:nth-of-type(2) button[aria-pressed="true"]', (b) => b.textContent === '보기만'), '공유 방식: 기본은 보기만, 같이 쓰기 선택이 하나 더 있다');
  await pa.click('.sh-seg:nth-of-type(2) button:has-text("같이 쓰기")');
  await pa.click('.sh-foot .btn.pri');
  await pa.waitForSelector('.sh-url:visible');
  const c1 = await pa.evaluate(() => window.__lastCreate);
  ok(c1.p_mode === 'room' && c1.p_chat === 'conv-room-0001', '서버에 같이 쓰기로 만들어 달라고 한다: ' + JSON.stringify(c1));
  ok(await pa.isVisible('.sh-foot .btn:has-text("방 열기")') && (await pa.isVisible('.sh-foot .btn:has-text("기간 바꾸기")')) && !(await pa.isVisible('.sh-prev')), '방이 되면: 방 열기, 기간 바꾸기, 글 고르기는 사라짐');
  await pa.click('.sh-seg:nth-of-type(2) button:has-text("보기만")');
  ok(/보기만으로 바꿀 수 없어요/.test(await pa.textContent('.sh-msg')), '방을 보기만으로 되돌릴 수는 없다');
  await pa.click('.sh-foot .btn:has-text("방 열기")');
  ok((await pa.evaluate(() => location.hash)) === '#/s/' + TOKEN, '방 열기는 같은 링크로 간다');
  await pa.close();
  // 보기만은 예전 모양으로 부른다(방 SQL 이 아직 없어도 동작하도록)
  const pv = await open({ __startSigned: true }, store);
  await pv.click('#history .conv-open'); await pv.waitForSelector('#shareBtn:not([hidden])'); await pv.click('#shareBtn'); await pv.waitForSelector('.sh-sheet');
  await pv.click('.sh-foot .btn.pri'); await pv.waitForSelector('.sh-url:visible');
  ok(!('p_mode' in (await pv.evaluate(() => window.__lastCreate))), '보기만: p_mode 를 보내지 않는다');
  await pv.close();

  // ===== 로그인 없이: 읽기만, 쓰려면 로그인 =====
  const p0 = await open({ __startSigned: false, __openData: openData, __roomInit: { msgs: [
    { id: 1, member: 2, role: 'user', text: '내 생각엔 탱커가 필요해', ts: 1 }, { id: 2, member: 2, role: 'bot', text: '탱커는 필수예요', ts: 2 }, { id: 3, member: 1, role: 'user', text: '그럼 힐러는?', ts: 3 }] } }, null, '#/s/' + TOKEN);
  await p0.waitForSelector('.sh-band');
  await p0.waitForFunction(() => document.querySelectorAll('.sh-msgs .msg').length >= 5);
  ok((await p0.textContent('.sh-ro')) === '같이 쓰기' && (await p0.textContent('.sh-bt')) === '스틱시움 팀 짜기', '방 띠');
  const labels = await p0.$$eval('.rm-who', (l) => l.map((x) => x.textContent));
  ok(labels.join('|') === '손님 2|Taloric · 손님 2 님 질문|방장', '이름표: 사람마다, AI 는 누구 질문인지: ' + labels.join('|'));
  ok((await p0.$$('.sh-msgs .msg')).length === 5, '처음 사본 2개 + 방 글 3개');
  ok(await p0.isVisible('.rm-lock') && /로그인/.test(await p0.textContent('.rm-lock')) && !(await p0.isVisible('.rm-composer')), '입력창은 잠기고 로그인 안내');
  ok(!(await p0.evaluate(() => window.__calls)).includes('taloric_room_join') && !(await p0.evaluate(() => window.__calls)).includes('taloric_room_say'), '로그인 없이는 들어가기·쓰기를 부르지 않는다');
  await p0.click('.rm-lock');
  await p0.waitForSelector('.lg-sheet', { timeout: 3000 });
  ok(true, '누르면 로그인 창');
  await p0.close();

  // ===== 로그인: 자동으로 들어가고, 보내면 AI 가 답한다(질문한 사람 브라우저가 올림) =====
  const p1 = await open({ __startSigned: true, __openData: openData, __roomInit: { members: [1, 2], msgs: [{ id: 1, member: 2, role: 'user', text: '먼저 왔어요', ts: 1 }] } }, store, '#/s/' + TOKEN);
  await p1.waitForSelector('.rm-composer:visible');
  ok((await p1.evaluate(() => window.__calls)).includes('taloric_room_join') && (await p1.textContent('.sh-band')).includes('3명'), '들어가서 내 번호를 받고 참가자 수가 늘어난다');
  await p1.evaluate(fakeAgent);
  await p1.fill('.rm-composer textarea', '탱커는 몇 명이 좋아?');
  await p1.press('.rm-composer textarea', 'Enter');
  await p1.waitForFunction(() => window.__runs && window.__runs.length === 1);
  await p1.waitForFunction(() => (window.__args || []).some((x) => x.name === 'taloric_room_answer'));
  const run = (await p1.evaluate(() => window.__runs))[0];
  ok(run.room === true && !run.project && !run.skill, 'AI 는 방 길(room: true)로 부른다');
  ok(run.msgs[run.msgs.length - 1] === 'user:[손님 3] 탱커는 몇 명이 좋아?' && run.msgs[0] === 'user:4명 팀 짜는 법' && run.msgs.includes('user:[손님 2] 먼저 왔어요'), '보내는 대화: 사본 + 방 글, 사람 말에는 이름표, 마지막은 질문: ' + JSON.stringify(run.msgs));
  const ans = (await p1.evaluate(() => window.__args)).filter((x) => x.name === 'taloric_room_answer')[0].a;
  ok(ans.p_ok === true && ans.p_text === '답이에요 연락은 모두 방에서' && ans.p_sources.length === 1, 'AI 답이 서버에 올라간다(출처 포함): ' + JSON.stringify(ans));
  await p1.waitForFunction(() => document.querySelectorAll('.sh-msgs .msg').length === 5 && !document.querySelector('.msg.live'));
  const texts = await p1.$$eval('.sh-msgs .msg .bubble', (b) => b.map((x) => x.textContent.trim()));
  ok(texts.filter((t) => t.startsWith('답이에요')).length === 1, 'AI 답은 한 번만 보인다(내가 올린 것과 가져온 것이 겹치지 않음): ' + texts.join(' / '));
  ok((await p1.$$eval('.rm-who', (l) => l.map((x) => x.textContent))).join('|') === '손님 2|나|Taloric · 내 질문', '내 글은 나, 내가 물은 AI 답은 내 질문: ' + (await p1.$$eval('.rm-who', (l) => l.map((x) => x.textContent))).join('|'));
  ok(await p1.$eval('.rm-composer textarea', (t) => !t.disabled && t.value === ''), '끝나면 입력창이 다시 열린다');

  // ===== 다른 사람 질문에 AI 가 답하는 중이면 글만 남는다 =====
  await p1.evaluate(() => { window.__room.sayAi = false; window.__runs.length = 0; });
  await p1.waitForTimeout(3300);   // 3초 간격 가져오기를 한 번 지나게 한다(앞선 보내기와의 너무 잦은 전송을 피하는 뜻도 있다)
  await p1.fill('.rm-composer textarea', '나도 한마디');
  await p1.click('.rm-composer .send');
  await p1.waitForFunction(() => /글만 남겼어요/.test(document.querySelector('.rm-note').textContent));
  ok((await p1.evaluate(() => window.__runs.length)) === 0, 'AI 자리가 없으면 AI 를 부르지 않는다');
  // 다른 사람의 새 글과 AI 가 답하는 중 표시를 가져온다
  await p1.evaluate(() => { const R = window.__room; R.msgs.push({ id: R.nextId++, member: 2, role: 'user', text: '다른 사람의 새 글', ts: Date.now() }); R.busy = 2; });
  await p1.waitForFunction(() => /다른 사람의 새 글/.test(document.querySelector('.sh-msgs').textContent), null, { timeout: 8000 });
  ok(/Taloric이 손님 2 님 질문에 답하는 중/.test(await p1.textContent('.rm-busy')) && await p1.isVisible('.rm-busy'), '새 글은 저절로 보이고, 누구 질문에 답하는 중인지 보인다');
  await p1.evaluate(() => { window.__room.busy = null; });
  await p1.waitForFunction(() => document.querySelector('.rm-busy').hidden, null, { timeout: 8000 });

  // ===== 오류 문구 =====
  await p1.evaluate(() => { window.__room.sayError = 'taloric_room_rate'; });
  await p1.fill('.rm-composer textarea', '빨리 또');
  await p1.click('.rm-composer .send');
  await p1.waitForFunction(() => document.querySelector('.rm-note').textContent.includes('천천히'));
  ok(await p1.$eval('.rm-composer textarea', (t) => t.value === '빨리 또'), '실패하면 쓰던 글이 남아 있다');
  await p1.evaluate(() => { window.__room.sayError = ''; });

  // ===== 내 대화로 복사 =====
  await p1.click('.sh-band .btn:has-text("내 대화로 복사")');
  await p1.waitForSelector('.sh-view', { state: 'detached' });
  const L = await p1.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos') || '[]'));
  const copied = L.find((c) => c.title === '스틱시움 팀 짜기');
  ok(copied && copied.memN === copied.messages.length && copied.messages.some((m) => m.text === '[손님 2] 먼저 왔어요') && copied.messages.some((m) => m.text === '탱커는 몇 명이 좋아?'), '복사: 다른 사람 말에는 이름표, 내 말은 그대로, 기억 추출 대상에서 뺌');
  await p1.close();

  // ===== 방장: 참가자 내보내기 =====
  const po = await open({ __startSigned: true, __openData: openData, __roomInit: { me: 1, owner: true, members: [1, 2, 3] } }, null, '#/s/' + TOKEN);
  await po.waitForSelector('.sh-band .btn:has-text("참가자")');
  await po.click('.sh-band .btn:has-text("참가자")');
  ok((await po.$$eval('.rm-prow .rm-who', (l) => l.map((x) => x.textContent))).join('|') === '손님 2|손님 3', '방장에게만 참가자 목록');
  await po.click('.rm-prow:first-child .btn');
  await po.waitForFunction(() => (window.__args || []).some((x) => x.name === 'taloric_room_kick'));
  ok((await po.evaluate(() => window.__args)).filter((x) => x.name === 'taloric_room_kick')[0].a.p_member === 2, '내보내기: 그 번호로 부른다');
  await po.waitForFunction(() => document.querySelectorAll('.rm-prow').length === 1);
  ok(true, '목록이 줄어든다');
  await po.close();
  const pg = await open({ __startSigned: true, __openData: openData, __roomInit: { me: 2, owner: false, members: [1, 2] } }, null, '#/s/' + TOKEN);
  await pg.waitForSelector('.rm-composer:visible');
  ok(!(await pg.isVisible('.sh-band .btn:has-text("참가자")')), '손님에게는 내보내기가 없다');
  await pg.close();

  // ===== 내보내진 사람, 가득 찬 방, 끝난 방 =====
  const pk = await open({ __startSigned: true, __openData: openData, __roomInit: { kicked: true, members: [1] } }, null, '#/s/' + TOKEN);
  await pk.waitForSelector('.rm-lock');
  ok(/나가졌어요/.test(await pk.textContent('.rm-lock')) && !(await pk.isVisible('.rm-composer')) && !(await pk.evaluate(() => window.__calls)).includes('taloric_room_join'), '내보내진 사람: 읽기만, 다시 들어가려 하지 않음');
  await pk.close();
  const pf = await open({ __startSigned: true, __openData: openData, __roomInit: { joinError: 'taloric_room_full', members: [1, 2, 3, 4, 5] } }, null, '#/s/' + TOKEN);
  await pf.waitForFunction(() => /가득/.test((document.querySelector('.rm-lock') || {}).textContent || ''));
  ok(!(await pf.isVisible('.rm-composer')), '가득 찬 방: 읽기만');
  await pf.close();
  const pe = await open({ __startSigned: true, __openData: openData, __roomInit: { me: 2, members: [1, 2] } }, null, '#/s/' + TOKEN);
  await pe.waitForSelector('.rm-composer:visible');
  await pe.evaluate(() => { window.__room.gone = true; });
  await pe.waitForFunction(() => /끝났어요/.test(document.querySelector('.rm-lock').textContent), null, { timeout: 8000 });
  ok(!(await pe.isVisible('.rm-composer')), '방이 끝나면(중지·만료) 입력창이 잠긴다');
  await pe.close();

  // ===== 방 화면을 닫으면 가져오기가 멈춘다 =====
  const pc = await open({ __startSigned: true, __openData: openData, __roomInit: { me: 2, members: [1, 2] } }, null, '#/s/' + TOKEN);
  await pc.waitForSelector('.rm-composer:visible');
  await pc.click('.sh-band .btn:has-text("닫기")');
  await pc.waitForSelector('.sh-view', { state: 'detached' });
  const before = await pc.evaluate(() => window.__calls.filter((c) => c === 'taloric_room_poll').length);
  await pc.waitForTimeout(3500);
  ok((await pc.evaluate(() => window.__calls.filter((c) => c === 'taloric_room_poll').length)) === before, '닫으면 더 가져오지 않는다');
  await pc.close();

  // ===== 방의 AI 답은 내 폴더·기억·활동 기록을 쓰지 않는다(TaloricAgent.run 의 room 길) =====
  const pr = await open({ __startSigned: true }, null);
  const g = await pr.evaluate(async () => {
    const out = { searches: [], activity: 0, folder: 0, bodies: [] };
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    if (window.TaloricRouter) TaloricRouter._legacy();
    window.TaloricActivity = { lookup() { out.activity++; return Promise.resolve({ block: '[내 활동] 비밀 기록', count: 1 }); } };
    const F = window.TaloricFolder; const rl = F.list, rc = F.connected;
    F.connected = () => true; F.name = () => '내폴더'; F.list = () => { out.folder++; return Promise.resolve({ entries: [] }); };
    window.TaloricMemory = { want: () => true, canSave: () => false, block: () => '[기억] 비밀', extract: () => Promise.resolve(null) };
    window.TaloricKnowledge.enabled = () => true;
    let step = 0;
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { out.searches.push(JSON.parse(o.body)); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '팀', heading: '짜기', url: 'https://frenchfries777.com/wiki/#a', category: '게임', text: '탱커 1명', score: 0.9 }], memories: [{ text: '비밀' }], top: 0.9, min: 0.4 }))); }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        if (String(o.body).indexOf('yes 나 no 한 단어로만') >= 0) return Promise.resolve(new Response('data: {"t":"yes"}\n\ndata: {"done":true}\n\n'));   // 자료를 찾을지 정하는 짧은 판정은 방 답의 차례가 아니다
        out.bodies.push(String(o.body));
        step++;
        if (step === 1) return Promise.resolve(new Response('data: {"tool":{"id":"t1","name":"folder_list","input":{"path":"."}}}\n\ndata: {"done":true,"stop":"tool_use"}\n\n'));
        return Promise.resolve(new Response('data: {"t":"끝"}\n\ndata: {"done":true,"stop":"end_turn"}\n\n'));
      }
      if (url.indexOf('https://k.test/') === 0) return Promise.resolve(new Response('{}', { status: 404 }));   // 가짜 서고 주소로 가는 그 밖의 요청(연결 목록 같은 것)은 진짜로 보내지 않는다(CSP 가 막아 화면 오류로 찍힌다)
      return realFetch(url, o);
    };
    const ui = { stream() {}, endBubble() {}, sources() {}, approve: async () => false, wrote() {} };
    const res = await TaloricAgent.run({ messages: [{ role: 'user', text: '탱커는 몇 명?' }], ui, signal: new AbortController().signal, room: true });
    out.text = res.text; out.steps = step;
    return out;
  });
  ok(g.text === '끝' && g.steps === 2, '방 답이 끝까지 간다(폴더 도구 요청은 거절당한 채): ' + JSON.stringify(g));
  ok(g.searches.length === 1 && !g.searches[0].memory, '검색에 기억을 붙이지 않는다');
  ok(g.activity === 0, '내 활동 기록을 가져오지 않는다');
  ok(g.folder === 0 && /내 폴더를 쓸 수 없어요/.test(g.bodies[1]) && /연결된 폴더 없음/.test(g.bodies[0]) && !/내폴더/.test(g.bodies[0]), '폴더가 연결돼 있어도 방 답은 폴더를 보지도 쓰지도 못한다');
  ok(!/비밀 기록|\[기억\]/.test(g.bodies.join('')), '서버로 가는 글에 내 기록·기억이 없다');
  await pr.close();

  await browser.close(); srv.close();
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  console.log('room-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
