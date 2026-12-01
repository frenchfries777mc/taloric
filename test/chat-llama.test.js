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
  const out = await page.evaluate(async () => {
    const calls = [], log = {};
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    let haikuBody = '', searchEmpty = false, answerMode = 'ok', answerBody = null, transMode = 'ok', tbody = '';
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { calls.push('search'); if (searchEmpty) return Promise.resolve(new Response(JSON.stringify({ results: [], top: 0.2, min: 0.45 }))); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '요금', heading: '입장권', url: 'https://frenchfries777.com/wiki/#a', category: '게임', text: '입장권은 4,000원이에요.', score: 0.9 }], top: 0.9, min: 0.45 }))); }
      if (url === 'https://k.test/answer') {
        calls.push('answer'); answerBody = JSON.parse(o.body);
        if (answerMode === 'ok') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"입장권은 "}\n\ndata: {"t":"4,000원이에요."}\n\ndata: {"done":true,"stop":"end_turn"}\n\n'));
        if (answerMode === 'limit') return Promise.resolve(new Response(JSON.stringify({ error: 'limit' }), { status: 502 }));
        if (answerMode === 'empty') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"err":"empty"}\n\n'));
        if (answerMode === 'cut') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"' + '가'.repeat(80) + '"}\n\ndata: {"err":"limit"}\n\n'));
        return Promise.reject(new TypeError('offline'));
      }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const body = String(o && o.body || '');
        if (body.indexOf('[번역 전용]') >= 0) {
          calls.push('translate'); tbody = body;
          if (transMode === 'fail') return Promise.resolve(new Response(JSON.stringify({ error: 'api' }), { status: 500 }));
          if (transMode === 'empty') return Promise.resolve(sse('data: {"done":true}\n'));
          return Promise.resolve(sse('data: {"t":"The ticket is "}\n\ndata: {"t":"4,000 won."}\n\ndata: {"done":true}\n'));
        }
        calls.push('haiku'); haikuBody = body; return Promise.resolve(sse('data: {"t":"Haiku 답"}\n\ndata: {"done":true}\n'));
      }
      return realFetch(url, o);
    };
    const run = async (mode, msg, extra) => {
      answerMode = mode; calls.length = 0; answerBody = null;
      const texts = [], ev = []; let ended = 0;
      const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() { ended++; }, sources() {}, evidence: (f) => ev.push(f.model || null), approve: async () => false, wrote() {} };
      const res = await TaloricAgent.run(Object.assign({ messages: [msg || { role: 'user', text: '입장권 얼마예요?' }], ui, signal: new AbortController().signal }, extra || {}));
      return { calls: calls.slice(), text: res.text, model: ev[0], texts, body: answerBody, tbody };
    };
    const r = {};
    r.ok = await run('ok');
    r.limit = await run('limit');          // 한도 → Haiku, 그리고 잠시 라마를 건너뜀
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
    TaloricAgent._llamaReset(); searchEmpty = true; r.nodata = await run('ok', { role: 'user', text: '오늘 저녁 추천' }); r.nodata.hb = haikuBody; searchEmpty = false;
    TALORIC_CONFIG.chatLlama.enabled = false;
    r.off = await run('ok');
    return r;
  });
  const o = out;
  ok(o.ok.calls.join() === 'search,answer' && o.ok.text === '입장권은 4,000원이에요.', '라마가 답하고 Haiku 는 부르지 않는다: ' + JSON.stringify(o.ok));
  ok(o.ok.model === null && o.limit.model === null, '화면에 답한 AI 표시용 값을 남기지 않는다');
  ok(o.ok.body.q === '입장권 얼마예요?' && o.ok.body.results.length === 1 && o.ok.body.results[0].text.includes('4,000원'), '질문과 검색 자료를 보낸다');
  ok(o.limit.calls.join() === 'search,answer,haiku' && o.limit.text === 'Haiku 답', '한도면 Haiku 가 답한다: ' + JSON.stringify(o.limit));
  ok(o.paused.calls.join() === 'search,haiku', '한도 뒤에는 잠시 라마를 건너뛴다: ' + o.paused.calls);
  ok(o.empty.calls.join() === 'search,answer,haiku' && o.empty.text === 'Haiku 답', '빈 답이면 Haiku: ' + o.empty.calls);
  ok(o.cut.calls.join() === 'search,answer' && o.cut.text === '가'.repeat(80), '도중에 끊겨도 충분히 나온 답은 쓴다');
  ok(o.net.calls.join() === 'search,answer,haiku', '연결 실패면 Haiku');
  ok(o.skill.calls.join() === 'search,haiku', '스킬은 Haiku');
  ok(o.files.calls.join() === 'search,haiku', '사진·파일은 Haiku');
  ok(o.quote.calls.join() === 'search,haiku', '고른 글 묻기는 Haiku');
  ok(o.off.calls.join() === 'search,haiku', 'config 로 끄면 Haiku');
  ok(o.en.calls.join() === 'search,answer,translate' && o.en.text === 'The ticket is 4,000 won.', '한국어가 아니면 Haiku 가 라마 답을 번역한다: ' + JSON.stringify(o.en));
  ok(o.en.tbody.includes('입장권은 4,000원이에요.') && o.en.tbody.includes('How much is the ticket?') && o.en.tbody.includes('번역'), '번역 요청에 질문과 라마 답이 들어간다');
  ok(!o.en.texts.some((t) => t.includes('입장권')), '번역 전 라마 원문은 화면에 보이지 않는다: ' + JSON.stringify(o.en.texts));
  ok(o.enFail.text === '입장권은 4,000원이에요.' && o.enFail.texts[o.enFail.texts.length - 1] === '입장권은 4,000원이에요.', '번역이 실패하면 라마 원문을 낸다');
  ok(o.enEmpty.text === '입장권은 4,000원이에요.', '번역이 비면 라마 원문을 낸다');
  ok(o.enDown.calls.join() === 'search,answer,haiku' && o.enDown.text === 'Haiku 답', '라마 실패면 번역 호출 없이 Haiku 가 답한다');
  ok(o.ko.calls.join() === 'search,answer', '한국어 질문은 번역하지 않는다');
  ok(o.nodata.calls.join() === 'search,haiku' && o.nodata.text === 'Haiku 답', '찾은 자료가 없으면 자료로만 답하는 라마가 아니라 Haiku 가 답한다("찾은 자료가 없어서 할 수 없다" 거절 방지): ' + o.nodata.calls);
  ok(o.nodata.hb.includes('사이트 자료가 필요 없는 일이면') && o.nodata.hb.includes('거절하지 말고') && !o.nodata.hb.includes('모른다고 답하세요'), 'Haiku 에게 일상 질문은 바로 답하고 사실 질문은 아는 범위에서 답하게 한다');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('chat-llama: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
