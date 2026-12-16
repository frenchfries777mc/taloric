'use strict';
// 실행: node test/wordchain-browser.test.js   (Playwright 크롬 필요. 서버는 가짜) 끝말잇기 중에는 자료 검색·라마·출처 카드 없이 게임 한 수로 답하고, 규칙을 어기면 한 번 고쳐 쓰게 한다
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
    const calls = []; let script = [], bodies = [];
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { calls.push('search'); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '과일', url: 'https://ko.wikipedia.org/wiki/x', category: '위키', text: '과일의 정의', score: 0.9 }], top: 0.9, min: 0.4 }))); }
      if (url === 'https://k.test/answer') {
        calls.push('answer'); bodies.push(String(o && o.body || ''));
        const t = script.shift() || '**일기**';
        return Promise.resolve(sse('data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n'));
      }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const body = String(o && o.body || ''); calls.push('haiku');
        const t = script.shift() || '**일기**';
        return Promise.resolve(sse('data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n'));
      }
      return realFetch(url, o);
    };
    TaloricRouter._set(() => 'wordchain');
    const run = async (messages, replies) => {
      calls.length = 0; bodies = []; script = replies.slice();
      const texts = []; let sources = 0;
      const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() {}, sources() { sources++; }, evidence() {}, approve: async () => false, wrote() {}, persona() {} };
      const res = await TaloricAgent.run({ messages, ui, signal: new AbortController().signal });
      return { calls: calls.slice(), text: res.text, sources, last: texts[texts.length - 1], bodies: bodies.slice() };
    };
    const G = [{ role: 'user', text: '끝말잇기하자' }, { role: 'bot', text: '좋아요! 끝말잇기 해요.\n\n**사과**' }, { role: 'user', text: '과일' }];
    const r = {};
    r.good = await run(G, ['**일기**']);
    r.fix = await run(G, ['과일의 정의를 보니 **달콤** 이라는 단어!', '**일출**']);
    r.start = await run([{ role: 'user', text: '끝말잇기하자' }], ['**사과**']);
    r.lose = await run([G[0], G[1], { role: 'user', text: '달콤' }], ['앗, 「달콤」은 「과」로 시작하지 않아요. 제가 이겼어요!']);
    return r;
  });
  ok(out.good.calls.join() === 'answer' && out.good.text === '**일기**' && out.good.sources === 0, '검색·출처 없이 고른 모델 한 번: ' + out.good.calls);
  ok(/끝말잇기 진행 중/.test(out.good.bodies[0]) && /「일」/.test(out.good.bodies[0]), '규칙과 이을 글자가 자료로 붙음');
  ok(out.fix.calls.join() === 'answer,answer' && out.fix.text === '**일출**' && out.fix.last === '**일출**', '규칙을 어기면 한 번 고쳐 쓴다: ' + out.fix.calls);
  ok(/끝말잇기 점검/.test(out.fix.bodies[1]), '고치라는 말이 간다');
  ok(out.start.calls.join() === 'answer' && out.start.text === '**사과**', '시작하자는 말');
  ok(out.lose.calls.join() === 'answer', '사용자가 진 판은 다시 쓰지 않는다: ' + out.lose.calls);
  ok(errors.length === 0, errors.join('|'));
  await browser.close(); srv.close();
  console.log('wordchain-browser.test.js: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
