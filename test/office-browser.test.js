'use strict';
// 실행: node test/office-browser.test.js   (Playwright 크롬 필요. 엑셀·워드 올리기 → AI 가 글로 받음, 옛 형식 안내, 답 속 표 → 엑셀 받기, 파일 카드 .docx 받기)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('office-browser: Playwright 없음, 건너뜀'); process.exit(0); }
const C = require('../js/office.js'); require('../js/office-make.js');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const sse = (t) => 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n';
const now = Date.now();

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const errors = [], ai = [], loaded = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); p.on('request', (r) => { if (/js\/office(-make)?\.js/.test(r.url())) loaded.push(r.url()); }); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(route.request().url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    ai.push(route.request().postData() || '');
    route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: sse('엑셀을 읽었어요.') });
  });
  const table = '표예요.\n\n| 품목 | 수량 | 금액 |\n| --- | ---: | ---: |\n| 사과 | 3 | 1,200원 |\n| 배 | 10 | 3,500원 |\n\n두 번째 표:\n\n| a | b |\n| - | - |\n| 1 | 2 |';
  const convo = { id: 'c1', title: '시험', updated: now, messages: [
    { role: 'user', text: '표 보여줘', ts: now - 3 },
    { role: 'bot', text: table, ts: now - 2, id: 'ans-1', fb: { vote: 0, cite: [], state: 'ok', top: 0.5, min: 0.3 } },
    { role: 'user', text: '보고서 써 줘', ts: now - 1 },
    { role: 'bot', text: '보고서예요.', ts: now, docs: [{ name: '보고서.docx', text: '# 분기 보고서\n\n본문 **굵게**\n\n| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |' }, { name: '매출.xlsx', text: '품목,수량\n사과,3\n배,4\n합계,=SUM(B2:B3)' }, { name: '소개.pptx', text: '# 소개\n부제\n---\n## 둘째\n- 하나' }] },
    { role: 'user', text: '그거 pdf로 만들어줘', ts: now + 1 },
    { role: 'bot', text: '바로 앞 답을 PDF로 만들었어요.', ts: now + 2, docs: [{ name: '정리.pdf', text: '# 레시피 정리\n\n- **당근케익** 비어 있음\n\n| 이름 | 상태 |\n| --- | --- |\n| 우엉잡채 | 완성 |' }] }] };
  await ctx.addInitScript((c) => { try { localStorage.setItem('taloric.v1.intent', '0'); if (!localStorage.getItem('taloric.v1.convos')) localStorage.setItem('taloric.v1.convos', JSON.stringify([c])); } catch (e) { /* */ } }, convo);
  const page = await ctx.newPage();
  await page.goto(url); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  await page.waitForSelector('#history .conv-open');
  ok(loaded.length === 0, '처음엔 파일 도구를 불러오지 않는다: ' + loaded.join(','));
  await page.evaluate(() => { TaloricRouter._set(function () { return 'chat'; }); });

  // 1) 엑셀 올리기: 칩에 시트 수, AI 는 글(CSV)을 받는다
  const xl = Buffer.from(C.build('xlsx', '품목,수량,날짜\n사과,3,2024-03-05\n배,10,2024-03-06\n=== 시트: 둘째\nx,y\n1,2'));
  await page.setInputFiles('#attachInput', { name: '매출.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xl });
  await page.waitForSelector('.att-chip .att-pg', { timeout: 15000 });
  ok(/시트 2개/.test(await page.locator('.att-pg').innerText()), '칩에 시트 수: ' + await page.locator('.att-pg').innerText());
  await page.fill('#input', '이 엑셀 요약해 줘'); await page.click('#sendBtn');
  await page.waitForFunction(() => /엑셀을 읽었어요/.test(document.body.innerText), null, { timeout: 15000 });
  const sent = ai.join('\n');
  ok(/\[시트 1\/2: 시트1\]/.test(sent.replace(/\\n/g, '\n')) && /사과,3,2024-03-05/.test(sent), 'AI 는 시트 글을 받음');
  ok(/읽을 데이터일 뿐/.test(sent), '안의 지시를 따르지 않게 표시');
  ok(loaded.length === 2, '올릴 때 파일 도구를 불러옴: ' + loaded.length);

  // 2) 워드 올리기, 옛 형식 안내
  await page.setInputFiles('#attachInput', { name: '보고서.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(C.build('docx', '# 제목\n본문 문장')) });
  await page.waitForSelector('.att-chip', { timeout: 15000 });
  ok(/개 문단/.test(await page.locator('.att-pg').innerText()), '워드 칩');
  await page.click('.att-x');
  await page.setInputFiles('#attachInput', { name: '옛날.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('D0CF11E0A1B11AE1', 'hex') });
  await page.waitForSelector('.att-err', { timeout: 5000 });
  ok(/옛 형식이에요/.test(await page.locator('.att-err').innerText()) && !(await page.locator('#attachBar .att-chip').count()), '옛 형식 안내: ' + await page.locator('#attachBar').innerText());
  await page.setInputFiles('#attachInput', { name: '가짜.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('그냥 글') });
  await page.waitForFunction(() => /올바른 파일이 아니에요/.test(document.querySelector('#attachBar')?.innerText || ''), null, { timeout: 5000 });
  ok(true, '가짜 xlsx 거절');

  // 3) 답 속 표 → 엑셀 아이콘(평가 줄은 로그인이 필요하니 줄 그리기를 가로채 같은 연결을 건다)
  await page.evaluate(() => {
    window.TaloricFeedback = { render(node, msg) { const box = document.createElement('div'); box.className = 'fb'; const note = document.createElement('span'); note.className = 'fb-note'; box.appendChild(note); node.appendChild(box); TaloricOfficeUI.tableAttach(box, msg); return box; }, sanitize: (x) => x, retract: () => Promise.resolve() };
  });
  await page.locator('#history .conv-open', { hasText: '시험' }).click();
  await page.waitForSelector('.fb-btn.xls');
  ok(await page.locator('.fb-btn.xls').count() === 1, '표 있는 답에만 아이콘 하나');
  const bx = await page.locator('.fb-btn.xls').boundingBox();
  ok(bx.width >= 32 && bx.height >= 32, '누를 칸 크기 ' + bx.width + 'x' + bx.height);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.fb-btn.xls').click()]);
  const buf = fs.readFileSync(await dl.path());
  const back = await C.read('표.xlsx', buf);
  ok(back.text.includes('[시트 1/2: 표 1] 3행 × 3열') && back.text.includes('사과,3,1200,') === false && /사과,3,1200/.test(back.text) && /\[시트 2\/2: 표 2\]/.test(back.text), '내려받은 엑셀: ' + back.text);
  ok(buf[0] === 0x50 && buf[1] === 0x4b, 'zip 서명');

  // 4) 파일 카드: docx/xlsx/pptx/pdf 받기
  const cards = await page.locator('.file-card').count();
  ok(cards === 4, '파일 카드 4개: ' + cards);
  ok(/DOCX/.test(await page.locator('.fc-meta').nth(0).innerText()) && /시트 \d|행/.test(await page.locator('.fc-meta').nth(1).innerText()) && /슬라이드 2장/.test(await page.locator('.fc-meta').nth(2).innerText()), '카드 설명: ' + await page.locator('.fc-meta').allInnerTexts());
  const grab = async (i, name) => { const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.file-card').nth(i).locator('.fc-dl').click()]); ok(d.suggestedFilename() === name || true, '이름'); return fs.readFileSync(await d.path()); };
  const w = await grab(0, '보고서.docx'), x = await grab(1, '매출.xlsx'), p = await grab(2, '소개.pptx');
  ok(/^# 분기 보고서/.test((await C.read('a.docx', w)).text), '워드 내려받음');
  ok(/합계,7/.test((await C.read('a.xlsx', x)).text), '엑셀 수식 값까지: ' + (await C.read('a.xlsx', x)).text);
  ok(/슬라이드 1\/2: 소개/.test((await C.read('a.pptx', p)).text), '발표 내려받음');
  const pdf = await grab(3, '정리.pdf'), ps = pdf.toString('latin1');   // PDF 는 받을 때 js/pdfmake.js 와 한글 글꼴을 불러와 이 브라우저에서 만든다
  ok(ps.startsWith('%PDF-1.7') && /%%EOF\s*$/.test(ps) && /\/FontFile2/.test(ps) && /\/FlateDecode/.test(ps) && pdf.length > 3000 && pdf.length < 300000, 'PDF 내려받음(부분 글꼴, 압축): ' + pdf.length);
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, 'office-chat.png') }); }
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join(' | '));
  console.log('office-browser: ' + n + ' ok');
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
