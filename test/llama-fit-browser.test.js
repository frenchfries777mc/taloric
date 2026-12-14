'use strict';
// 실행: node test/llama-fit-browser.test.js   (Playwright 크롬 필요. 서버는 가짜) 라마가 답하기 전에 하이쿠가 「찾은 자료가 질문과 맞는지」 보고, 안 맞으면 Haiku 가 답하는지 본다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });
  const out = await page.evaluate(async () => {
    const calls = []; let fit = 'yes', fitBody = '';
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const sse = (s) => new Response(s, { status: 200 });
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') { calls.push('search'); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '내 이름 아시죠', heading: '노래', url: 'https://ko.wikipedia.org/wiki/a', category: '위키', text: '장민호의 노래입니다.', score: 0.9 }], top: 0.9, min: 0.45 }))); }
      if (url === 'https://k.test/answer') { calls.push('answer'); return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"라마 답"}\n\ndata: {"done":true}\n\n')); }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const body = String(o && o.body || '');
        if (body.indexOf('이 자료가 질문의 답을 직접 담고 있을 것 같은지') >= 0) { fitBody = body; return Promise.resolve(sse('data: {"t":"' + fit + '"}\n\ndata: {"done":true}\n')); }
        if (body.indexOf('yes 나 no 한 단어로만') >= 0) return Promise.resolve(sse('data: {"t":"yes"}\n\ndata: {"done":true}\n'));
        calls.push('haiku'); return Promise.resolve(sse('data: {"t":"Haiku 답"}\n\ndata: {"done":true}\n'));
      }
      return Promise.reject(new TypeError('offline'));
    };
    const run = async (f) => { fit = f; calls.length = 0; TaloricAgent._llamaReset(); const t = []; const ui = { wait() {}, stream: (x) => t.push(x), endBubble() {}, sources() {}, evidence() {}, approve: async () => false, wrote() {}, persona() {} }; const res = await TaloricAgent.run({ messages: [{ role: 'user', text: '내 이름이 뭐야' }], ui, signal: new AbortController().signal }); return { calls: calls.slice(), text: res.text }; };
    const rr = { yes: await run('yes'), no: await run('no'), odd: await run('글쎄요'), fitBody }; rr.dbg = fitBody.slice(0, 300); return rr;
  });
  ok(out.yes.calls.join() === 'search,answer' && out.yes.text === '라마 답', '자료가 맞는다고 하면 라마가 답한다: ' + JSON.stringify(out.yes));
  ok(out.no.calls.join() === 'search,haiku' && out.no.text === 'Haiku 답', '자료가 안 맞는다고 하면 Haiku 가 답한다: ' + JSON.stringify(out.no));
  ok(out.odd.calls.join() === 'search,answer', '애매한 답은 예전처럼 라마가 답한다');
  const pc = await page.evaluate(() => { const PE = TaloricPersona; PE.set('jueves'); const a = document.createElement('div'); a.textContent = '허허, 고맙다네.\n-> 수락한다\n-> 거절한다'; const b = document.createElement('div'); b.textContent = '허허, 고맙다네.'; const r = [PE.attachChoices(a) === null, !!PE.attachChoices(b)]; PE.set('lunes'); return r; });
  ok(pc[0] && pc[1], '모델이 「수락한다/거절한다」를 직접 썼으면 화면이 또 붙이지 않고, 안 썼으면 붙인다: ' + pc);
  ok(out.fitBody.includes('내 이름 아시죠') && out.fitBody.includes('내 이름이 뭐야'), '판정 글에 질문과 자료 제목이 들어간다');
  await browser.close(); srv.close();
  console.log('llama-fit-browser.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
