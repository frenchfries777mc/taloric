'use strict';
// 실행: node test/asof-browser.test.js   (Playwright 크롬 필요. 서버는 가짜) 그때 기준으로 답하기: 시점을 읽어 시점 표현을 뺀 질문으로 찾고, 라마 없이 규칙을 붙여 답하며, 시점 뒤 연도가 나오면 고쳐 쓰게 한다. 시점 지정이 없으면 평소와 같다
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
  await page.addInitScript(() => { window.__TALORIC_OWN_LEGACY = true; }); await page.goto('http://localhost:' + srv.address().port + '/');
  const out = await page.evaluate(async () => {
    const calls = []; let ans = [], abodies = [], script = [], bodies = [], searchQ = [];
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { calls.push('search'); searchQ.push(JSON.parse(o.body).q); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '정글', url: 'https://ko.wikipedia.org/wiki/x', category: '위키', text: '정글 설명', score: 0.9 }], top: 0.9, min: 0.4 }))); }
      if (url === 'https://k.test/answer') { calls.push('answer'); abodies.push(String(o && o.body || '')); const t = ans.length ? ans.shift() : '라마 답'; return Promise.resolve(sse('data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n')); }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const body = String(o && o.body || '');
        if (body.indexOf('yes 나 no 한 단어로만') >= 0) return Promise.resolve(sse('data: {"t":"yes"}\n\ndata: {"done":true}\n'));   // 자료를 찾을지 정하는 판정(js/knowledge.js)과 라마 답 전의 자료 적합 확인(js/agent.js)은 답하는 호출이 아니라서 세지도, 준비한 답을 쓰지도 않는다
        calls.push('haiku'); bodies.push(body);
        const t = script.shift() || '기본 답';
        return Promise.resolve(sse('data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n'));
      }
      return realFetch(url, o);
    };
    TaloricKnowledge._judge(() => true);
    const run = async (route, text, replies, answers) => {
      ans = (answers || []).slice(); abodies = [];
      TaloricRouter._set(() => route);
      calls.length = 0; bodies = []; searchQ = []; script = replies.slice();
      const texts = [];
      const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() {}, sources() {}, evidence() {}, approve: async () => false, wrote() {}, persona() {} };
      const res = await TaloricAgent.run({ messages: [{ role: 'user', text }], ui, signal: new AbortController().signal });
      return { calls: calls.slice(), text: res.text, last: texts[texts.length - 1], bodies: bodies.slice(), abodies: abodies.slice(), searchQ: searchQ.slice() };
    };
    const T = '2015년 기준으로 롤 정글 알려 줘', J = '{"asof":true,"until":"2015","question":"롤 정글 설명"}';
    const r = {};
    r.good = await run('asof', T, [J], ['그때 정글은 이랬어요.']);
    r.fix = await run('asof', T, [J], ['2018년에 바뀌었어요.', '2015년 기준으로 이랬어요.']);
    r.stuck = await run('asof', T, [J], ['시절이 좋았어요. 2019년에 바뀌었어요.', '그래도 2019년에 바뀌었어요. 그때는 이랬어요.']);
    r.noyear = await run('asof', T, ['{"asof":false}', '평소 답']);
    r.garbled = await run('asof', T, ['모르겠어요', '평소 답']);
    r.chat = await run('chat', T, ['평소 답']);
    return r;
  });
  ok(out.good.calls.join() === 'haiku,search,answer' && out.good.text === '그때 정글은 이랬어요.', '시점 읽기(하이쿠 판정), 검색, 답은 고른 모델 한 번: ' + out.good.calls);
  ok(out.good.searchQ[0] === '롤 정글 설명', '시점 표현을 뺀 질문으로 찾음: ' + out.good.searchQ);
  ok(/\[시점 지정\]/.test(out.good.abodies[0]) && /2015년 기준/.test(out.good.abodies[0]), '규칙이 붙음');
  ok(out.fix.calls.join() === 'haiku,search,answer,answer' && out.fix.text === '2015년 기준으로 이랬어요.' && out.fix.last === '2015년 기준으로 이랬어요.' && /시점 점검/.test(out.fix.abodies[1]), '뒤의 연도가 나오면 한 번 고쳐 쓴다: ' + out.fix.calls);
  ok(out.stuck.text === '그때는 이랬어요.' && !/2019/.test(out.stuck.last), '그래도 남으면 그 문장을 뺀다: ' + out.stuck.text);
  ok(out.noyear.calls.join() === 'haiku,search,answer' && out.noyear.searchQ[0] === '2015년 기준으로 롤 정글 알려 줘' && out.noyear.text === '라마 답', '시점이 아니라고 하면 평소와 같다(라마 길): ' + out.noyear.calls);
  ok(out.garbled.calls.join() === 'haiku,search,answer' && out.garbled.text === '라마 답', '못 읽으면 평소와 같다: ' + out.garbled.calls);
  ok(out.chat.calls.join() === 'search,answer' && out.chat.text === '라마 답', '라우터가 chat 이면 시점 읽기도 없다: ' + out.chat.calls);
  ok(errors.length === 0, errors.join('|'));
  await browser.close(); srv.close();
  console.log('asof-browser.test.js: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
