'use strict';
// 실행: node test/panel-hide-failed.test.js   (Playwright 크롬 필요. AI 회의에서 답 못 한 AI 는 탭으로 보이지 않는다)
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
    TALORIC_CONFIG.knowledgeUrl = 'https://k.test'; TALORIC_CONFIG.panel = { enabled: true };
    try { localStorage.setItem('taloric.v1.panel.consent', '1'); } catch (e) { /* 이 탭에서는 동작 */ }
    TaloricAuth.token = () => Promise.resolve('tok');
    const lines = [{ meta: { results: [], seats: [{ id: 'gemma', label: 'Gemma 4' }, { id: 'metis', label: 'Taloric Metis 1.0' }, { id: 'llm7', label: 'LLM7' }, { id: 'gemini', label: 'Gemini' }] } },
      { id: 'gemma', ok: true, text: '젬마 답' }, { id: 'metis', err: 'limit' }, { id: 'llm7', err: 'fail' }, { id: 'gemini', err: 'private' }, { done: 1 }];
    window.fetch = () => Promise.resolve(new Response(lines.map((l) => JSON.stringify(l)).join('\n') + '\n', { status: 200, headers: { 'content-type': 'application/x-ndjson' } }));
    const host = document.createElement('div'); document.body.appendChild(host);
    TaloricPanel.attach(host, { q: '아이디어 줘', answer: '답' });
    host.querySelector('.panel-btn').click();
    await new Promise((r) => setTimeout(r, 600));
    const tabs = [...host.querySelectorAll('.panel-tab')].map((b) => b.textContent.replace(/^[✓…–✕]\s*/, '').trim());
    [...host.querySelectorAll('.panel-tab')].find((b) => /Gemma/.test(b.textContent)).click();
    return { tabs, text: host.querySelector('.panel-body').textContent };
  });
  ok(out.tabs.join() === '종합,Claude,Gemma 4', '답한 AI 만 탭으로: ' + out.tabs);
  ok(!/한도 도달|못 답했어요|개인정보처럼|빈 답|taloric|LLM7|Gemini/.test(out.text), '오류 문구와 못 답한 AI 이름이 없다: ' + out.text.slice(0, 120));
  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('panel-hide-failed: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
