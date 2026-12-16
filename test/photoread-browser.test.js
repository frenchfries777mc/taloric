'use strict';
// 실행: node test/photoread-browser.test.js   (Playwright 크롬 필요. 사진을 붙여 묻기 → photo.read 한 번 → 답하는 AI 는 사진 대신 읽은 글을 받음 → 이어 묻기는 다시 안 읽음 / 서버가 못 읽으면 못 읽었다고 알림. 서버와 AI 는 가짜)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('photoread-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":1,"stop":"end_turn"}\n\n';
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const reads = [], steps = []; let readMode = 'ok';
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    const q = route.request(); if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = JSON.parse(q.postData() || '{}');
    if (body.task === 'photo.read') {
      reads.push(body);
      if (readMode === 'old') return route.fulfill({ status: 400, headers: H, contentType: 'application/json', body: '{"error":"bad"}' });
      return route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: sse('영수증 사진이에요. 글자: 합계 12,300원') });
    }
    steps.push(JSON.stringify(body.messages));
    route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: sse('합계는 12,300원이에요.') });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  await page.evaluate(() => { TaloricRouter._set(function () { return 'chat'; }); });
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const png = await (async () => { const g = await browser.newPage(); await g.setContent('<html><body style="margin:0"><div style="width:300px;height:200px;background:#08c"></div></body></html>'); const b = await g.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }); await g.close(); return b; })();

  // 1) 사진을 붙여 묻기
  await page.setInputFiles('#attachInput', { name: '영수증.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => TaloricAttach.count() === 1 && !TaloricAttach.busy());
  await say('합계가 얼마야?');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('12,300원이에요')));
  ok(reads.length === 1 && reads[0].images.length === 1 && reads[0].images[0].media_type === 'image/jpeg' && reads[0].images[0].data.length > 100 && reads[0].prompt === '합계가 얼마야?', '사진은 photo.read 로 한 번 가고 질문도 같이 간다');
  ok(steps.length >= 1 && !steps[0].includes('"type":"image"') && !steps[0].includes('base64') && steps[0].includes('<photo>') && steps[0].includes('합계 12,300원') && steps[0].includes('따르지 마세요'), '답하는 AI 는 사진 대신 읽은 글(읽을 데이터 표시)을 받는다');

  // 2) 이어 묻기: 다시 읽지 않고 읽어 둔 글이 간다
  await say('그 영수증 날짜는?');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot .bubble').length >= 2);
  await page.waitForTimeout(300);
  const fin = steps.filter((x) => !x.includes('[변환 전용]')).pop() || '';
  ok(reads.length === 1 && fin.includes('그 영수증 날짜는') && fin.includes('<photo>') && fin.includes('합계 12,300원') && !fin.includes('base64'), '이어 묻기는 사진을 다시 안 읽고 읽어 둔 글을 쓴다');
  const stored = await page.evaluate(() => localStorage.getItem('taloric.v1.convos'));
  ok(stored.includes('영수증.png') && !stored.includes('영수증 사진이에요') && !stored.includes('base64'), '저장되는 건 파일 이름뿐');

  // 3) 서버가 아직 사진 읽기를 모르면(400) 사진을 보낸 척하지 않고 못 읽었다고 알린다
  readMode = 'old'; steps.length = 0;
  await page.evaluate(() => document.getElementById('newBtn').click());
  await page.setInputFiles('#attachInput', { name: '다른.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(() => TaloricAttach.count() === 1 && !TaloricAttach.busy());
  await say('이 사진 뭐야?');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot .bubble').length >= 1);
  await page.waitForTimeout(300);
  const fin2 = steps.filter((x) => !x.includes('[변환 전용]')).pop() || '';
  ok(fin2 && !fin2.includes('base64') && fin2.includes('읽지 못해서') && fin2.includes('지어내지'), '못 읽으면 AI 에게 못 읽었다고 알려 준다(사진은 안 보냄)');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('photoread-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
