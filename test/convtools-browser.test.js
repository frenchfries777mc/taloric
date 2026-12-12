'use strict';
// 실행: node test/convtools-browser.test.js   (Playwright 크롬 필요. 대화 검색칸, 두 번 눌러 이름 바꾸기, 오른쪽 클릭 메뉴, 내보내기 내려받기, 마지막 답 다시 만들기)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('convtools-browser: Playwright 없음, 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const now = Date.now();
const mk = (i, title, body) => ({ id: 'c' + i, title, updated: now - i * 1000, messages: [{ role: 'user', text: body || title + ' 질문', ts: now - i * 1000 }, { role: 'bot', text: (body || title) + ' 답', ts: now - i * 1000 + 1 }] });

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((data) => { try { localStorage.setItem('taloric.v1.intent', '0'); if (!localStorage.getItem('taloric.v1.convos')) localStorage.setItem('taloric.v1.convos', JSON.stringify(data)); } catch (e) { /* */ } },
    [mk(1, '레드스톤 타이머'), mk(2, '파이썬 반복문'), mk(3, '임진왜란', '조선 시대에 거북선이 활약했어요'), mk(4, '요리 질문'), mk(5, '날씨')]);
  await page.goto(url);
  await page.waitForSelector('#history .conv-open');

  // 대화 5개: 검색칸이 보인다. 4개로 줄이면 사라진다는 건 단위로 보지 않고, 칸이 보이는지와 검색만 본다
  ok(await page.locator('#convSearch').isVisible(), '대화 5개 이상이면 검색칸');
  await page.fill('#convSearch', '거북선');
  ok(await page.locator('#history .conv-open').count() === 1 && /임진왜란/.test(await page.locator('#history .conv-open').textContent()) && await page.locator('.conv-snip').count() === 1, '대화 안 글로 찾고 조각을 보임');
  await page.fill('#convSearch', '없는말없는말');
  ok(/찾은 대화가 없어요/.test(await page.locator('#history').textContent()), '결과 없음');
  await page.press('#convSearch', 'Escape');
  ok(await page.locator('#history .conv-open').count() === 5 && await page.inputValue('#convSearch') === '', 'Esc 로 비움');
  await page.fill('#convSearch', '파이썬');
  ok(await page.locator('#history .conv-open').count() === 1, '제목으로 찾기');
  await page.fill('#convSearch', '');

  // 두 번 눌러 이름 바꾸기
  await page.locator('#history .conv-open', { hasText: '날씨' }).dblclick();
  ok(await page.locator('.cv-rename').count() === 1, '이름 입력칸');
  await page.fill('.cv-rename', '서울 날씨 정리');
  await page.press('.cv-rename', 'Enter');
  ok(await page.locator('#history .conv-open', { hasText: '서울 날씨 정리' }).count() === 1 && await page.locator('.cv-rename').count() === 0, '새 이름');
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos')).some((c) => c.title === '서울 날씨 정리')), '저장됨');
  // Esc 는 취소
  await page.locator('#history .conv-open', { hasText: '요리' }).dblclick();
  await page.fill('.cv-rename', '바뀌면 안 됨'); await page.press('.cv-rename', 'Escape');
  ok(await page.locator('#history .conv-open', { hasText: '요리 질문' }).count() === 1, 'Esc 는 취소');

  // 오른쪽 클릭 메뉴: 이름 바꾸기, 내보내기
  await page.locator('#history .conv-open', { hasText: '임진왜란' }).click({ button: 'right' });
  ok(await page.locator('.cv-menu .cv-mi').count() === 2, '메뉴 단추 둘');
  const box = await page.locator('.cv-mi').first().boundingBox();
  ok(box.height >= 40, '메뉴 단추 높이 ' + box.height);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.cv-mi', { hasText: '내보내기' }).click()]);
  // (이 시험용 크롬은 한글 파일 이름을 'download' 로 보여 준다. 이름 만들기는 test/convtools.test.js 가 본다)
  const txt = fs.readFileSync(await dl.path(), 'utf8');
  ok(txt.startsWith('# 임진왜란') && txt.includes('거북선') && txt.includes('### Taloric'), '내려받은 글');
  ok(await page.locator('.cv-menu').count() === 0, '메뉴 닫힘');

  // 다시 만들기: 마지막 답에만. 평가 줄은 로그인이 필요하니 줄 그리기를 가로채서 컨텍스트를 받는다
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('taloric.v1.convos'));
    raw.find((c) => c.id === 'c1').messages[1].id = 'ans-test-1'; raw.find((c) => c.id === 'c1').messages[1].fb = { vote: 0, cite: [], state: 'ok', top: 0.5, min: 0.3 };
    localStorage.setItem('taloric.v1.convos', JSON.stringify(raw));
  });
  await page.reload(); await page.waitForSelector('#history .conv-open');
  await page.evaluate(() => { window.__calls = []; window.TaloricFeedback = { render(node, msg, ctx) { window.__calls.push({ msg, ctx }); const box = document.createElement('div'); box.className = 'fb'; node.appendChild(box); window.TaloricConvTools.regenAttach(box, msg, ctx); return box; }, sanitize: (x) => x, retract: () => Promise.resolve() }; });
  await page.locator('#history .conv-open', { hasText: '레드스톤' }).click();
  ok(await page.locator('.fb-btn.regen').count() === 1, '마지막 답에 다시 만들기 단추');
  const rb = await page.locator('.fb-btn.regen').boundingBox();
  ok(rb.width >= 30 && rb.height >= 30, '단추 크기 ' + rb.width + 'x' + rb.height);
  await page.evaluate(() => { document.getElementById('input').value = '쓰던 글'; });
  const before = await page.evaluate(() => window.__calls[0].msg.text);
  await page.locator('.fb-btn.regen').click();
  await page.waitForFunction(() => { const c = JSON.parse(localStorage.getItem('taloric.v1.convos') || '[]').find((x) => x.id === 'c1'); return c && c.messages.length >= 1 && !c.messages.some((m) => m.id === 'ans-test-1') && document.querySelectorAll('#thread .msg.user').length === 1; }, null, { timeout: 8000 });
  ok(await page.inputValue('#input') === '쓰던 글', '쓰던 입력칸 글은 그대로');
  const convo = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos')).find((c) => c.id === 'c1').messages.map((m) => m.role + ':' + m.text));
  ok(convo[0] === 'user:레드스톤 타이머 질문' && convo.filter((t) => t.startsWith('user:')).length === 1 && !convo.includes('bot:' + before), '옛 답과 질문을 빼고 같은 질문을 한 번 다시 보냄: ' + JSON.stringify(convo));
  ok(await page.locator('.fb-btn.regen').count() === 0, '새 답이 오기 전에는 단추가 없다')

  ok(errors.length === 0, '오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('convtools-browser.test.js OK', n);
})().catch((e) => { console.error(e); process.exit(1); });
