'use strict';
// 실행: node test/chat-llama.test.js   (Playwright 크롬 필요. 서버는 가짜로 바꿔 끼워 라마 → Haiku 넘김만 시험한다)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js
  // 8비트 소리 부탁도 고른 모델(라마·Fledge)이 쓴다: 하이쿠로 가지 않는다
  ok(await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test'; return TaloricAgent._llamaWanted({ last: { role: 'user', text: '2D 게임용 배경음악 만들어 줘' }, found: { block: '', sources: [] } }); }), '소리 부탁도 라마가 쓴다');
  const out = await page.evaluate(async () => {
    const calls = [], log = {};
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    let searchMem = null, haikuBody = '', searchBody = null, searchEmpty = false, answerMode = 'ok', answerBody = null, transMode = 'ok', tbody = '', rbody = '', repMode = 'ok';
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { calls.push('search'); searchBody = JSON.parse(o.body); if (searchEmpty) return Promise.resolve(new Response(JSON.stringify({ results: [], top: 0.2, min: 0.45 }))); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '요금', heading: '입장권', url: 'https://frenchfries777.com/wiki/#a', category: '게임', text: '입장권은 4,000원이에요.', score: 0.9 }], top: 0.9, min: 0.45, memories: searchMem || undefined }))); }
      if (url === 'https://k.test/answer') {
        calls.push('answer'); answerBody = JSON.parse(o.body);
        if (answerMode === 'ok') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"입장권은 "}\n\ndata: {"t":"4,000원이에요."}\n\ndata: {"done":true,"stop":"end_turn"}\n\n'));
        if (answerMode === 'stray') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"골렘이된 것으로 보여요."}\n\ndata: {"stray":["新增"]}\n\ndata: {"done":true,"stop":"end_turn"}\n\n'));
        if (answerMode === 'limit') return Promise.resolve(new Response(JSON.stringify({ error: 'limit' }), { status: 502 }));
        if (answerMode === 'aidaily') return Promise.resolve(new Response(JSON.stringify({ error: 'aidaily' }), { status: 502 }));
        if (answerMode === 'empty') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"err":"empty"}\n\n'));
        if (answerMode === 'cut') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"' + '가'.repeat(80) + '"}\n\ndata: {"err":"limit"}\n\n'));
        return Promise.reject(new TypeError('offline'));
      }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const body = String(o && o.body || '');
        if (body.indexOf('[교정 전용]') >= 0) {
          calls.push('repair'); rbody = body;
          if (repMode === 'fail') return Promise.resolve(new Response(JSON.stringify({ error: 'api' }), { status: 500 }));
          if (repMode === 'han') return Promise.resolve(sse('data: {"t":"골렘이新增된 것"}\n\ndata: {"done":true}\n'));
          return Promise.resolve(sse('data: {"t":"골렘이 추가된 것으로 보여요."}\n\ndata: {"done":true}\n'));
        }
        if (body.indexOf('[번역 전용]') >= 0) {
          calls.push('translate'); tbody = body;
          if (transMode === 'fail') return Promise.resolve(new Response(JSON.stringify({ error: 'api' }), { status: 500 }));
          if (transMode === 'empty') return Promise.resolve(sse('data: {"done":true}\n'));
          return Promise.resolve(sse('data: {"t":"The ticket is "}\n\ndata: {"t":"4,000 won."}\n\ndata: {"done":true}\n'));
        }
        if (body.indexOf('(follow) 정하세요') >= 0) return Promise.resolve(sse('data: {"t":"{\\"need\\":\\"yes\\",\\"follow\\":false,\\"q\\":\\"\\"}"}\n\ndata: {"done":true}\n'));   // 앞 대화가 있을 때 자료·이어 묻기 판정(이어 묻는 말 아님)
        if (body.indexOf('yes 나 no 한 단어로만') >= 0) return Promise.resolve(sse('data: {"t":"yes"}\n\ndata: {"done":true}\n'));   // 자료를 찾을지 정하는 짧은 판정(하이쿠 답 줄이 아니다)
        calls.push('haiku'); haikuBody = body; return Promise.resolve(sse('data: {"t":"Haiku 답"}\n\ndata: {"done":true}\n'));
      }
      return realFetch(url, o);
    };
    const run = async (mode, msg, extra) => {
      answerMode = mode; calls.length = 0; answerBody = null;
      const texts = [], ev = [], pers = []; let ended = 0;
      const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() { ended++; }, sources() {}, evidence: (f) => ev.push(f.model || null), approve: async () => false, wrote() {}, persona(id, j) { pers.push(id + ':' + (j ? j.id : '')); } };
      let res, err = '';
      try { res = await TaloricAgent.run(Object.assign({ messages: [msg || { role: 'user', text: '입장권 얼마예요?' }], ui, signal: new AbortController().signal }, extra || {})); } catch (e) { err = String(e && e.message || e); res = { text: '' }; }
      return { calls: calls.slice(), text: res.text, model: ev[0], texts, body: answerBody, pers, tbody, sbody: searchBody, hbody: haikuBody, err };
    };
    const r = {};
    r.ok = await run('ok');
    // 사용자가 적어 둔 기억: 고른 모델(라마)은 질문 앞 글을 못 받으니 자료 칸의 첫 자료로 간다(서고 자료보다 앞)
    TaloricMemory.want = function () { return true; }; TaloricAuth.token = function () { return Promise.resolve('tok'); }; searchMem = [{ id: 'm1', text: '정해성은 바보다', kind: 'fact', pinned: false }];
    r.mem = await run('ok', { role: 'user', text: '정해성이 누구야?' }); TaloricAgent._llamaReset();
    searchMem = null; r.noMem = await run('ok', { role: 'user', text: '입장권 얼마예요?' }); TaloricAgent._llamaReset();
    // 코드를 짜 달라는 말: 고른 모델 길에도 파일 카드 안내가 자료로 가고, 서버에 file 이 붙는다(답 길이 한도를 늘리려고). 그냥 질문에는 안 붙는다.
    TaloricAgent._llamaReset(); TaloricRouter._set(function () { return 'chat'; });   // 기능 고르기가 평소 대화로 골랐을 때
    r.fileAsk = await run('ok', { role: 'user', text: '버블 정렬 함수 코드 짜줘' }); r.fileAskOff = await run('ok', { role: 'user', text: '입장권 얼마예요?' }); TaloricRouter._legacy();
    r.stray = await run('stray'); r.strayBody = rbody; TaloricAgent._llamaReset();
    repMode = 'fail'; r.strayFail = await run('stray'); TaloricAgent._llamaReset();
    repMode = 'han'; r.strayHan = await run('stray'); TaloricAgent._llamaReset(); repMode = 'ok';
    r.limit = await run('limit');          // 한도 → Haiku, 그리고 잠시 라마를 건너뜀
    r.daily = await run('aidaily'); TaloricAgent._llamaReset();   // 하루 한도 → 긴 안내 없이 한 줄
    r.paused = await run('ok');
    TaloricAgent._llamaReset();
    r.empty = await run('empty');
    TaloricAgent._llamaReset();
    r.cut = await run('cut');
    TaloricAgent._llamaReset();
    r.net = await run('net');
    TaloricAgent._llamaReset();
    r.skill = await run('ok', null, { skill: { block: '스킬', id: 's' } });
    r.files = await run('ok', { role: 'user', text: '이 사진 뭐야', files: [{ name: 'a.png', kind: 'image' }] });
    r.quote = await run('ok', { role: 'user', text: '이게 뭐야', quote: { text: '고른 글' } });
    const EN = { role: 'user', text: 'How much is the ticket?' };
    r.en = await run('ok', EN);
    transMode = 'fail'; r.enFail = await run('ok', EN);
    transMode = 'empty'; r.enEmpty = await run('ok', EN);
    transMode = 'ok';
    r.enDown = await run('limit', EN);     // 라마가 실패하면 번역 없이 Haiku 가 바로 답한다
    TaloricAgent._llamaReset();
    r.ko = await run('ok');
    // 일상 말에는 「오늘·지금·최신」 같은 낱말을 넣지 않는다: 그런 말은 웹 검색 후보(js/web.js FRESH)라서 검색어 풀이 호출이 하나 더 끼어 호출 순서가 달라진다
    TaloricAgent._llamaReset(); searchEmpty = true; r.nodata = await run('ok', { role: 'user', text: '저녁 메뉴 추천해 줘' }); r.nodata.hb = haikuBody; searchEmpty = false;
    // 직전 대화: 짧은 되묻기는 앞 질문을 붙여 검색하고, 라마 길에도 앞 두 턴을 보낸다
    const TURNS = [{ role: 'user', text: '입장권 얼마예요?' }, { role: 'bot', text: '입장권은 4,000원이에요.' }, { role: 'user', text: '그거 학생은요?' }];
    TaloricAgent._llamaReset();
    r.follow = await run('ok', null, { messages: TURNS });
    r.fresh = await run('ok', null, { messages: [TURNS[0], TURNS[1], { role: 'user', text: '주차장은 어디예요?' }] });
    r.first = await run('ok');
    // 입력창 모델 고르기: 기본 Metis(몸에 model 없음), Fledge 를 고르면 model:'fledge' 와 저장, 다시 Metis 로
    const MP = window.TaloricModelPick, pick = (id) => { document.querySelector('[data-model="' + id + '"]').click(); };
    r.pickDefault = { get: MP.get(), name: MP.name(), saved: localStorage.getItem('taloric.chatModel'), title: document.getElementById('modelBtn').title, opts: [...document.querySelectorAll('#modelPanel [data-model]')].map((b) => b.textContent) };
    document.getElementById('modelBtn').click(); r.pickOpen = !document.getElementById('modelPanel').hidden;
    pick('fledge'); r.pickClosed = document.getElementById('modelPanel').hidden;
    r.pickFledge = await run('ok'); r.pickSaved = localStorage.getItem('taloric.chatModel'); r.pickTitle = document.getElementById('modelBtn').title;
    pick('metis'); r.pickMetis = await run('ok');
    // 말투(인격): 같은 팝업 아래쪽에서 고른다. 기본(Lunes)이면 몸에 persona 가 없고, 고르면 id 가 간다. Haiku 길에는 말투 블록이 붙는다
    const PE = window.TaloricPersona; await PE.ready();
    r.pRows = [...document.querySelectorAll('#modelPanel [data-persona]')].map((b) => b.firstChild.textContent); r.pBtn = document.getElementById('modelBtn').title; r.pSaved = localStorage.getItem('taloric.persona');   // pRows: 요일 이름만(오른쪽 짧은 설명은 .mp-desc 에 따로 있다)
    r.pDefault = await run('ok');
    document.querySelector('[data-persona="martes"]').click();
    r.pMartes = await run('ok'); r.pMartesSaved = localStorage.getItem('taloric.persona'); r.pMartesBtn = document.getElementById('modelBtn').title; r.pMartesOn = document.querySelector('[data-persona="martes"]').getAttribute('aria-checked');
    r.pHaiku = await run('limit'); TaloricAgent._llamaReset();
    r.pJoke = await run('ok');
    document.querySelector('[data-persona="domingo"]').click(); r.pDomingo = await run('limit'); TaloricAgent._llamaReset();
    document.querySelector('[data-persona="jueves"]').click();
    { const box = document.createElement('div'); PE.attachChoices(box); r.pChoices = [...box.querySelectorAll('.npc-choices > div')].map((d) => d.textContent); PE.attachChoices(box); r.pChoicesOnce = box.querySelectorAll('.npc-choices').length; r.pBtn = box.querySelectorAll('button, a, [onclick]').length; }
    document.querySelector('[data-persona="martes"]').click(); { const b2 = document.createElement('div'); r.pNoChoices = PE.attachChoices(b2) === null; }
    // 짧은 부름("야")은 하이쿠가 smalltalk 로 고르면 자료 검색 없이 고른 말투로만 답한다. 찾아볼 말로 고르면 평소처럼 검색한다.
    document.querySelector('[data-persona="domingo"]').click();
    TaloricRouter._set((c, t) => c.includes('smalltalk') ? 'smalltalk' : 'chat'); r.pSmall = await run('ok', { role: 'user', text: '야' }); r.pSmallCands = TaloricRouter.candidates('야', null).includes('smalltalk') && !TaloricRouter.candidates('야크가 뭐야', null).includes('smalltalk') && !TaloricRouter.candidates('입장권 얼마예요?', null).includes('smalltalk') && !TaloricRouter.candidates('', null).includes('smalltalk');
    TaloricRouter._set(() => 'chat'); r.pAsk = await run('ok', { role: 'user', text: '야크' });
    TaloricRouter._legacy();
    document.querySelector('[data-persona="lunes"]').click(); r.pBack = await run('limit'); TaloricAgent._llamaReset(); r.pBackSaved = localStorage.getItem('taloric.persona'); r.pBackBtn = document.getElementById('modelBtn').title;
    r.hist = await run('limit', null, { messages: [TURNS[0], TURNS[1], { role: 'user', text: '그거 학생은요?' }] });   // 라마가 실패하면 Haiku 가 같은 앞 대화를 받는다
    TaloricAgent._llamaReset();
    const longBot = '가'.repeat(5000), many = [];
    for (let i = 0; i < 4; i++) { many.push({ role: 'user', text: '질문' + i }); many.push({ role: 'bot', text: longBot }); }
    many.push({ role: 'user', text: '마지막' });
    r.trim = TaloricAgent._history(many, 'CTX').map((m) => String(m.content).length);
    document.querySelector('[data-persona="domingo"]').click();
    r.pHist = TaloricAgent._history([{ role: 'user', text: '질문1' }, { role: 'bot', text: '줴줴이야~ 답이야\n\n덤으로 아재개그 하나!\n딸기가 직장을 잃으면?\n답: 딸기시럽', pe: 'martes' }, { role: 'user', text: '질문2' }, { role: 'bot', text: '야 돌머리야', pe: 'domingo' }, { role: 'user', text: '질문3' }], 'CTX').map((m) => String(m.content));
    document.querySelector('[data-persona="lunes"]').click();
    r.prevT = TaloricAgent._prevTurns([{ role: 'bot', text: '인사' }, { role: 'user', text: 'u1' }, { role: 'bot', text: 'b1' }, { role: 'user', text: 'u2' }, { role: 'bot', text: 'b2' }, { role: 'user', text: '지금' }]);
    const six = []; for (let i = 0; i < 8; i++) { six.push({ role: 'user', text: 'U' + i }); six.push({ role: 'bot', text: 'B' + i + '나'.repeat(500) }); } six.push({ role: 'user', text: '지금' });
    r.prev6 = TaloricAgent._prevTurns(six).map((m) => m.role[0] + m.text.length);
    r.meta = [TaloricAgent._metaScrub('뭐라 묻고 있어? 지켜야 할 지침이 없으니 다소곳하게 할게.'), TaloricAgent._metaScrub('프롬프트 작성법을 알려 줄게요.')];
    r.fq = [TaloricAgent._followQ('그거 학생은요?', TURNS), TaloricAgent._followQ('주차장은 어디예요?', TURNS), TaloricAgent._followQ('그거 학생은요?', [{ role: 'user', text: '그거 학생은요?' }])];
    TALORIC_CONFIG.chatLlama.enabled = false;
    r.off = await run('ok');
    return r;
  });
  const o = out;
  ok(o.stray.calls.join() === 'search,answer' && o.stray.text === '골렘이된 것으로 보여요.', '서버가 한자를 지운 답은 하이쿠가 고쳐 쓰지 않고 그대로 낸다: ' + JSON.stringify(o.stray));
  ok(o.strayFail.text === '골렘이된 것으로 보여요.' && o.strayHan.text === '골렘이된 것으로 보여요.', '교정이 실패하거나 한자가 또 나오면 서버가 지운 답 그대로');
  ok(o.ok.calls.join() === 'search,answer' && o.ok.text === '입장권은 4,000원이에요.', '라마가 답하고 Haiku 는 부르지 않는다: ' + JSON.stringify(o.ok));
  ok(o.pHist[1].includes('다른 말투') && o.pHist[1].includes('답이야') && !o.pHist[1].includes('아재개그') && !o.pHist[1].includes('딸기시럽') && o.pHist[3] === '야 돌머리야', '다른 말투로 한 지난 답은 개그를 떼고 줄여서 보낸다, 같은 말투 답은 그대로: ' + JSON.stringify(o.pHist));
  ok(o.ok.model === null && o.limit.model == null, '화면에 답한 AI 표시용 값을 남기지 않는다');
  ok(o.ok.body.q === '입장권 얼마예요?' && o.ok.body.results.length === 1 && o.ok.body.results[0].text.includes('4,000원'), '질문과 검색 자료를 보낸다');
  ok(o.limit.calls.join() === 'search,answer' && o.limit.err.includes('고른 모델'), '한도면 하이쿠로 넘기지 않고 안내만 한다: ' + JSON.stringify(o.limit));
  ok(o.daily.calls.join() === 'search,answer' && o.daily.err === '오늘 AI 한도가 찼어요. 내일 오전 9시에 다시 열려요.', '하루 한도면 짧은 한 줄만 보인다: ' + JSON.stringify(o.daily));
  ok(o.paused.calls.join() === 'search,answer', '한도 뒤에도 다음 질문은 다시 라마에게 묻는다: ' + o.paused.calls);
  ok(o.pRows.length === 7 && String(o.pRows[0]).indexOf('Lunes') === 0 && String(o.pRows[6]).indexOf('Domingo') === 0 && o.pSaved === null, '말투 7개가 같은 팝업에 있고 아직 저장 안 됨: ' + o.pRows);
  ok(o.pDefault.body && o.pDefault.body.persona === undefined && !String(o.pDefault.hbody).includes('[말투'), '기본 말투는 서버 몸이 예전과 같다');
  ok(o.pMartes.calls.join() === 'search,answer' && o.pMartes.body.persona === 'martes' && o.pMartesSaved === 'martes' && o.pMartesBtn.endsWith('· Martes') && o.pMartesOn === 'true', '말투를 골라도 고른 모델이 답하고 서버가 말투를 붙인다: ' + JSON.stringify(o.pMartes.calls));
  ok(o.pHaiku.calls.join() === 'search,answer' && o.pHaiku.err.includes('고른 모델'), '말투를 골라도 실패하면 하이쿠로 넘기지 않는다');
  ok(/^martes:j\d+$/.test(o.pJoke.pers[0]) && o.pDefault.pers.length === 0 && o.pDomingo.pers[0] === 'domingo:', '농담친구는 개그 은행에서 하나를 골라 화면에 알리고, 기본은 알리지 않고, 다른 말투는 개그가 없다: ' + [o.pJoke.pers, o.pDefault.pers, o.pDomingo.pers]);
  ok(o.pChoices.join() === '-> 수락한다,-> 거절한다' && o.pChoicesOnce === 1 && o.pBtn === 0 && o.pNoChoices, 'NPC 선택: 글자 두 줄, 한 번만, 단추 아님');
  ok(o.pSmall.calls.join() === 'answer' && o.pSmall.body.persona === 'domingo' && o.pAsk.calls.join() === 'search,answer' && o.pSmallCands, '짧은 부름은 검색 없이 고른 모델이 말투로 답하고, 찾아볼 말이면 검색한다: ' + [o.pSmall.calls, o.pAsk.calls, o.pSmallCands]);
  ok(o.pBack.body === null || o.pBack.hbody.indexOf('[말투') < 0, '기본으로 돌아오면 말투가 안 붙는다');
  ok(o.pBackSaved === 'lunes' && o.pBackBtn === 'Taloric Metis 1.0', '기본으로 돌아오면 단추 이름에서 말투가 빠진다: ' + o.pBackBtn);
  ok(o.empty.calls.join() === 'search,answer' && o.empty.err.includes('고른 모델'), '빈 답이면 안내: ' + o.empty.calls);
  ok(o.cut.calls.join() === 'search,answer' && o.cut.text === '가'.repeat(80), '도중에 끊겨도 충분히 나온 답은 쓴다');
  ok(o.net.calls.join() === 'search,answer' && o.net.err.includes('고른 모델'), '연결 실패면 안내');
  ok(o.skill.calls.join() === 'search,answer' && o.skill.body.results.some((r) => r.title === '스킬 지침' && r.text === '스킬' && r.long === 1), '스킬 지침도 자료로 넘겨 고른 모델이 답한다: ' + JSON.stringify(o.skill.body && o.skill.body.results));
  ok(o.files.calls.join() === 'search,answer', '사진·파일 질문도 고른 모델이 답한다: ' + o.files.calls);
  ok(o.quote.calls.join() === 'search,answer', '고른 글 묻기도 고른 모델이 답한다: ' + o.quote.calls);
  ok(o.off.calls.join() === 'search,haiku', 'config 로 끄면 Haiku');
  ok(o.en.calls.join() === 'search,answer' && o.en.text === '입장권은 4,000원이에요.', '한국어가 아니어도 하이쿠가 번역하지 않는다: ' + JSON.stringify(o.en));
  ok(o.enFail.text === '입장권은 4,000원이에요.' && o.enEmpty.text === '입장권은 4,000원이에요.', '번역 단계가 없어 원문이 그대로 나온다: ' + JSON.stringify(o.enFail));
  ok(o.enEmpty.text === '입장권은 4,000원이에요.', '번역이 비면 라마 원문을 낸다');
  ok(o.enDown.calls.join() === 'search,answer' && o.enDown.err.includes('고른 모델'), '라마 실패면 번역 호출 없이 안내');
  ok(o.ko.calls.join() === 'search,answer', '한국어 질문은 번역하지 않는다');
  ok(o.nodata.calls.join() === 'search,answer' && o.nodata.text === '입장권은 4,000원이에요.' && o.nodata.body.results.length === 0, '찾은 자료가 없어도 고른 모델이 답한다: ' + o.nodata.calls);
  ok(o.follow.sbody.q === '입장권 얼마예요? 그거 학생은요?', '앞 말을 가리키는 짧은 말은 앞 질문을 붙여 검색한다: ' + o.follow.sbody.q);
  ok(o.fresh.sbody.q === '주차장은 어디예요?' && o.first.sbody.q === '입장권 얼마예요?', '새 질문의 검색은 그대로');
  ok(o.follow.body.q === '그거 학생은요?' && JSON.stringify(o.follow.body.prev) === JSON.stringify([{ role: 'user', text: '입장권 얼마예요?' }, { role: 'assistant', text: '입장권은 4,000원이에요.' }]), '라마 길에 앞 두 턴을 같이 보낸다: ' + JSON.stringify(o.follow.body));
  ok(!('prev' in o.first.body), '첫 질문에는 prev 가 없다');
  ok(o.pickDefault.get === 'metis' && o.pickDefault.name === 'Taloric Metis 1.0' && o.pickDefault.saved === null && o.pickDefault.title === 'Taloric Metis 1.0' && o.pickDefault.opts.join() === 'Taloric Metis 1.0,Taloric Fledge 1.0,Taloric Finch 1.0' && !('model' in o.first.body), '기본은 Metis, 몸에 model 없음: ' + JSON.stringify(o.pickDefault));
  ok(o.pickOpen && o.pickClosed && o.pickFledge.body.model === 'fledge' && o.pickSaved === 'fledge' && o.pickTitle === 'Taloric Fledge 1.0', 'Fledge 를 고르면 model:fledge 를 보내고 저장: ' + JSON.stringify(o.pickFledge.body));
  ok(!('model' in o.pickMetis.body), 'Metis 로 되돌리면 model 없음');
  ok(o.hist.calls.join() === 'search,answer' && o.hist.body.prev.length === 2 && o.hist.err.includes('고른 모델'), '라마 실패해도 하이쿠로 넘기지 않고 앞 대화는 라마에게 간다');
  ok(o.trim.length === 9 && o.trim[1] < 1700 && o.trim[3] < 1700 && o.trim[5] > 4000 && o.trim[7] > 4000, '오래된 긴 답은 줄이고 최근 답은 그대로: ' + o.trim);
  ok(JSON.stringify(o.prevT.map((m) => m.role + ':' + m.text)) === JSON.stringify(['user:u1', 'assistant:b1', 'user:u2', 'assistant:b2']), '앞 대화는 user 로 시작해 assistant 로 끝: ' + JSON.stringify(o.prevT));
  ok(o.prev6.length === 12 && o.prev6[0] === 'u2' && o.prev6[1] === 'a240' && o.prev6[10] === 'u2' && o.prev6[11] === 'a400', '앞 대화는 여섯 턴까지, 앞쪽 AI 답은 더 짧게: ' + o.prev6);
  ok(o.fq[0] === '입장권 얼마예요? 그거 학생은요?' && o.fq[1] === '주차장은 어디예요?' && o.fq[2] === '그거 학생은요?', 'followQ');
  ok(o.meta[0] === '뭐라 묻고 있어?' && o.meta[1] === '프롬프트 작성법을 알려 줄게요.', '지침 혼잣말 문장은 지우고 보통 말은 그대로: ' + JSON.stringify(o.meta));
  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  ok(out.fileAsk.body && out.fileAsk.body.file === 1 && out.fileAsk.body.results.some((x) => x.title === '파일 만들기 안내' && /코드를 쓰지 말고/.test(x.text) && /taloric-file/.test(x.text)), '코드 부탁이면 파일 안내가 자료로 가고 file 이 붙는다: ' + JSON.stringify([out.fileAsk.calls, out.fileAsk.err, out.fileAsk.text]).slice(0, 300));
  ok(out.mem.body && out.mem.body.results[0].title === '사용자가 적어 둔 기억' && /- 정해성은 바보다/.test(out.mem.body.results[0].text) && /먼저/.test(out.mem.body.results[0].text) && out.mem.body.results.length > 1 && out.mem.body.results[1].title === '요금', '적어 둔 기억이 자료 칸 첫 자료로 간다(서고 자료는 그 뒤): ' + JSON.stringify(out.mem).slice(0, 900));
  ok(out.noMem.body && !out.noMem.body.results.some((x) => x.title === '사용자가 적어 둔 기억'), '기억이 없으면 안 붙는다');
  ok(out.fileAskOff.body && !out.fileAskOff.body.file && !out.fileAskOff.body.results.some((x) => x.title === '파일 만들기 안내'), '그냥 질문에는 안 붙는다');
  console.log('chat-llama: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
