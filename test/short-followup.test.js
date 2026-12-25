'use strict';
// 실행: node test/short-followup.test.js   (Playwright 크롬 필요. 짧은 말이 앞 질문에 끌려가지 않는지: 서고에서 그 말만으로 찾아지면 앞 대화 없이 답하고, 못 찾으면(대상 빠진 말) 바로 앞 사용자 말을 붙여 다시 찾는다)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });
  const out = await page.evaluate(async () => {
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const searches = []; let ans = null;
    const doc = (t) => ({ results: [{ title: t, heading: t, url: 'https://frenchfries777.com/wiki/#a', category: '게임', text: t + ' 설명 글이에요.', score: 0.9 }], top: 0.9, min: 0.45 });
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') {
        const b = JSON.parse(o.body); searches.push(b.q || b.query || '');
        const qq = String(b.q || b.query || '');
        return Promise.resolve(new Response(JSON.stringify(/탐정/.test(qq) ? doc('스틱세움 탐정') : { results: [], top: 0.2, min: 0.45 })));
      }
      if (url === 'https://k.test/answer') { ans = JSON.parse(o.body); return Promise.resolve(sse('data: {"model":"taloric-v2"}\n\ndata: {"t":"답이에요."}\n\ndata: {"done":true,"stop":"end_turn"}\n\n')); }
      if (url === window.TALORIC_CONFIG.agentUrl) return Promise.resolve(sse('data: {"t":"yes"}\n\ndata: {"done":true}\n'));
      return realFetch(url, o);
    };
    const M = '세움아레나에서 마스터리가 가장 높은 캐릭터 보유 플레이어는 누구야?', BOT = '[자료]에는 마스터리 정보가 없습니다.';
    const run = async (msgs) => {
      searches.length = 0; ans = null;
      const ui = { wait() {}, stream() {}, endBubble() {}, sources() {}, evidence() {}, approve: async () => false, wrote() {}, persona() {} };
      try { await TaloricAgent.run({ messages: msgs, ui, signal: new AbortController().signal }); } catch (e) { return { err: String(e) }; }
      return { searches: searches.slice(), q: ans && ans.q, prev: ans && ans.prev || [] };
    };
    const r = {};
    r.name = await run([{ role: 'user', text: M }, { role: 'bot', text: BOT }, { role: 'user', text: '스틱세움 탐정' }]);
    r.bare = await run([{ role: 'user', text: M }, { role: 'bot', text: BOT }, { role: 'user', text: '스틱세움 탐정' }, { role: 'bot', text: '탐정은 캐릭터예요.' }, { role: 'user', text: '아니 설명' }]);
    r.fresh = await run([{ role: 'user', text: '스틱세움 탐정' }]);
    return r;
  });
  assert.ok(!errors.length, errors.join('|'));
  assert.ok(!out.name.err && out.name.q === '스틱세움 탐정' && out.name.prev.length === 0, '새 대상은 앞 대화 없이: ' + JSON.stringify(out.name));
  assert.ok(!out.bare.err && /스틱세움 탐정/.test(out.bare.q) && /아니 설명/.test(out.bare.q) && !/마스터리/.test(out.bare.q) && out.bare.prev.length === 0, '대상 빠진 말은 바로 앞 말을 붙여: ' + JSON.stringify(out.bare));
  assert.ok(out.bare.searches.some((s) => /탐정/.test(s) && /설명/.test(s)), '앞 말을 붙여 다시 찾았다: ' + JSON.stringify(out.bare.searches));
  assert.ok(!out.fresh.err && out.fresh.q === '스틱세움 탐정', '첫 말은 그대로');
  console.log('short-followup.test.js 7개 통과');
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
