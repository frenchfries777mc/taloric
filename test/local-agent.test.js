'use strict';
// 실행: node test/local-agent.test.js   (Playwright 크롬 필요. 서버와 모델은 가짜로 바꿔 끼워 연결만 시험한다)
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
    const calls = [], texts = [];
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      if (String(url) === 'https://k.test/judge') { calls.push('server'); return Promise.resolve(new Response(JSON.stringify({ text: '로또 번호' }), { status: 200 })); }   // 질문 풀이는 고른 모델(/judge)이 한다
      if (String(url).startsWith('https://k.test')) { calls.push('search:' + JSON.parse(o.body).q); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: 't', url: 'https://frenchfries777.com/a', text: '본문', score: 1 }] }), { status: 200 })); }
      if (String(url) === window.TALORIC_CONFIG.agentUrl) { calls.push('server'); return Promise.resolve(new Response('data: {"t":"로또 번호"}\n\ndata: {"done":true}\n', { status: 200 })); }
      return realFetch(url, o);
    };
    let sent = null;
    TaloricLocal.wanted = () => true;
    TaloricLocal.transport = (msgs, onText) => { sent = JSON.parse(JSON.stringify(msgs)); onText('로컬 답'); return Promise.resolve({ text: '로컬 답', tools: [], stop: 'end_turn' }); };
    const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() {}, sources() {}, approve: async () => false, wrote() {} };
    const res = await TaloricAgent.run({ messages: [{ role: 'user', text: '로또 어떻게 해요?' }], ui, signal: new AbortController().signal });
    return { calls, res, sentLast: JSON.stringify(sent[sent.length - 1].content).slice(0, 400), texts };
  });
  ok(out.calls[0] === 'server', '질문 풀이는 고른 모델(/judge): ' + out.calls);
  ok(out.calls[1] === 'search:로또 번호', '다듬은 검색어로 검색: ' + out.calls);
  ok(out.calls.length === 2, '답은 서버로 가지 않는다');
  ok(out.res.text === '로컬 답' && out.texts.includes('로컬 답'), '로컬 모델 답');
  ok(/자료/.test(out.sentLast), '검색 자료가 로컬 모델에 전달됨: ' + out.sentLast);
  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('local-agent: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
