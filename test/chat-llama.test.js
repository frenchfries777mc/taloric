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
  await page.goto('http://localhost:' + srv.address().port + '/');
  const out = await page.evaluate(async () => {
    const calls = [], log = {};
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    let answerMode = 'ok', answerBody = null;
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { calls.push('search'); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '요금', heading: '입장권', url: 'https://frenchfries777.com/wiki/#a', category: '게임', text: '입장권은 4,000원이에요.', score: 0.9 }], top: 0.9, min: 0.45 }))); }
      if (url === 'https://k.test/answer') {
        calls.push('answer'); answerBody = JSON.parse(o.body);
        if (answerMode === 'ok') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"입장권은 "}\n\ndata: {"t":"4,000원이에요."}\n\ndata: {"done":true,"stop":"end_turn"}\n\n'));
        if (answerMode === 'limit') return Promise.resolve(new Response(JSON.stringify({ error: 'limit' }), { status: 502 }));
        if (answerMode === 'empty') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"err":"empty"}\n\n'));
        if (answerMode === 'cut') return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"' + '가'.repeat(80) + '"}\n\ndata: {"err":"limit"}\n\n'));
        return Promise.reject(new TypeError('offline'));
      }
      if (url === window.TALORIC_CONFIG.agentUrl) { calls.push('haiku'); return Promise.resolve(sse('data: {"t":"Haiku 답"}\n\ndata: {"done":true}\n')); }
      return realFetch(url, o);
    };
    const run = async (mode, msg, extra) => {
      answerMode = mode; calls.length = 0; answerBody = null;
      const texts = [], ev = []; let ended = 0;
      const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() { ended++; }, sources() {}, evidence: (f) => ev.push(f.model), approve: async () => false, wrote() {} };
      const res = await TaloricAgent.run(Object.assign({ messages: [msg || { role: 'user', text: '입장권 얼마예요?' }], ui, signal: new AbortController().signal }, extra || {}));
      return { calls: calls.slice(), text: res.text, model: ev[0], texts, body: answerBody };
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
    TALORIC_CONFIG.chatLlama.enabled = false;
    r.off = await run('ok');
    return r;
  });
  const o = out;
  ok(o.ok.calls.join() === 'search,answer' && o.ok.text === '입장권은 4,000원이에요.' && o.ok.model === 'taloric-v2', '라마가 답하고 Haiku 는 부르지 않는다: ' + JSON.stringify(o.ok));
  ok(o.ok.body.q === '입장권 얼마예요?' && o.ok.body.results.length === 1 && o.ok.body.results[0].text.includes('4,000원'), '질문과 검색 자료를 보낸다');
  ok(o.limit.calls.join() === 'search,answer,haiku' && o.limit.text === 'Haiku 답' && o.limit.model === 'Haiku', '한도면 Haiku 가 답한다: ' + JSON.stringify(o.limit));
  ok(o.paused.calls.join() === 'search,haiku', '한도 뒤에는 잠시 라마를 건너뛴다: ' + o.paused.calls);
  ok(o.empty.calls.join() === 'search,answer,haiku' && o.empty.text === 'Haiku 답', '빈 답이면 Haiku: ' + o.empty.calls);
  ok(o.cut.calls.join() === 'search,answer' && o.cut.text === '가'.repeat(80) && o.cut.model === 'taloric-v2', '도중에 끊겨도 충분히 나온 답은 쓴다');
  ok(o.net.calls.join() === 'search,answer,haiku', '연결 실패면 Haiku');
  ok(o.skill.calls.join() === 'search,haiku', '스킬은 Haiku');
  ok(o.files.calls.join() === 'search,haiku', '사진·파일은 Haiku');
  ok(o.quote.calls.join() === 'search,haiku', '고른 글 묻기는 Haiku');
  ok(o.off.calls.join() === 'search,haiku', 'config 로 끄면 Haiku');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('chat-llama: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
