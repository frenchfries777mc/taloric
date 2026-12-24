'use strict';
// 실행: node test/aiguard-browser.test.js   (Playwright 크롬 필요. 서버는 가짜로 바꿔 끼워 라마 → Haiku 넘김만 시험한다)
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
  await page.addInitScript(() => { window.__TALORIC_OWN_LEGACY = true; }); await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js
  const out = await page.evaluate(async () => {
    const sse = (s) => new Response(s, { status: 200 });
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    window.TaloricAuth.token = () => Promise.resolve('tok');
    let aux = 'ok', auxBodies = [], haiku = 0, kind = 'refusal-text';
    const J = (o, s) => Promise.resolve(new Response(JSON.stringify(o), { status: s || 200 }));
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') return J({ results: [], top: 0, min: 0 });
      if (url === 'https://k.test/connections/list') return J({ items: [{ service: 'supabase', meta: { projects: [{ name: 'shop', ref: 'abc' }] } }] });
      if (url === 'https://k.test/connections/sqlplan') return J({ status: 'rows', project: 'shop', cols: ['n'], rows: [[1]], more: 0 });
      if (url === 'https://k.test/connections/sqlschema') return J({ schema: 'users(id)' });
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const body = String(o && o.body || '');
        if (body.indexOf('[변환 전용]') >= 0) {
          auxBodies.push(body);
          if (aux === 'refusal-text') return Promise.resolve(sse('data: {"t":"죄송합니다. 이 요청은 도와드릴 수 없습니다."}\n\ndata: {"done":true,"stop":"end_turn"}\n\n'));
          if (aux === 'stop') return Promise.resolve(sse('data: {"t":"SELECT 1"}\n\ndata: {"done":true,"stop":"refusal"}\n\n'));
          if (aux === 'err') return Promise.resolve(sse('data: {"err":"refusal"}\n\n'));
          if (aux === 'empty') return Promise.resolve(sse('data: {"done":true}\n\n'));
          if (aux === 'malformed') return Promise.resolve(sse('data: {"t":"{\\"sql\\": "}\n\ndata: {"done":true}\n\n'));
          if (aux === 'sql') return Promise.resolve(sse('data: {"t":"{\\"sql\\":\\"SELECT 1 LIMIT 50\\",\\"undo\\":\\"\\"}"}\n\ndata: {"done":true}\n\n'));
          return Promise.resolve(sse('data: {"t":"ok text"}\n\ndata: {"done":true}\n\n'));
        }
        haiku++; return Promise.resolve(sse('data: {"t":"평소 채팅 답"}\n\ndata: {"done":true}\n\n'));
      }
      return realFetch(url, o);
    };
    const run = async (mode, text) => {
      aux = mode; haiku = 0; auxBodies = [];
      const texts = [];
      const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() {}, sources() {}, evidence() {}, approve: async () => false, wrote() {}, delegate() {} };
      const res = await TaloricAgent.run({ messages: [{ role: 'user', text }], ui, signal: new AbortController().signal });
      return { text: res.text, haiku, texts, aux: auxBodies.length };
    };
    const r = {};
    for (const m of ['refusal-text', 'stop', 'err', 'empty', 'malformed']) {
      r['complete_' + m] = await (async () => { aux = m; return { a: await TaloricAgent.complete('아무 글'), b: await TaloricAgent.completeLong('아무 글') }; })();
      r['sql_' + m] = await run(m, '어제 가입한 사람 몇 명이야 (Supabase)');
    }
    aux = 'ok'; r.complete_ok = await TaloricAgent.complete('아무 글');
    r.sql_ok = await run('sql', '어제 가입한 사람 몇 명이야 (Supabase)');
    r.wrapped = (() => { aux = 'ok'; return null; })();
    await TaloricAgent.complete('이 글에서 값을 뽑아 줘'); r.body = auxBodies[auxBodies.length - 1] || '';
    return r;
  });
  for (const m of ['refusal-text', 'stop', 'err', 'empty', 'malformed']) {
    const want = m === 'malformed' ? '{"sql": ' : '';   // 깨진 글은 부르는 쪽이 해석하고 못 읽으면 평소 채팅으로 넘어간다
    ok(out['complete_' + m].a === want && out['complete_' + m].b === want, '보조 호출(' + m + '): 거절·빈 글은 빈 글로: ' + JSON.stringify(out['complete_' + m]));
    ok(out['sql_' + m].haiku === 1 && out['sql_' + m].text === '평소 채팅 답', '말로 시키기 AI(' + m + ')가 막아도 평소 채팅이 답한다: ' + JSON.stringify(out['sql_' + m]));
    ok(!out['sql_' + m].texts.some((t) => /죄송|바꾸지 못했|도와드릴/.test(t)), '막은 문장이 사용자에게 보이지 않는다(' + m + ')');
  }
  ok(out.complete_ok === 'ok text', '정상 글은 그대로');
  ok(out.sql_ok.haiku === 0 && out.sql_ok.aux === 1, '정상이면 평소처럼 SQL 길로 간다(평소 채팅 호출 없음)');
  ok(out.body.indexOf('[변환 전용]') >= 0 && out.body.indexOf('거절하지 마세요') >= 0 && out.body.indexOf('이 글에서 값을 뽑아 줘') >= 0, '보조 호출에는 분류 전용 안내가 붙고 사용자의 글도 그대로 들어간다');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('aiguard-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
