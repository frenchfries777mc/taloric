'use strict';
// 실행: node test/evidence-hover-browser.test.js   (Playwright 크롬 필요. 답 속 문장에 마우스를 올리면 근거 원문 카드가 뜨고, 벗어나면 닫힌다. 서버와 AI 는 쓰지 않는다)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('evidence-hover-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const SHOTS = process.env.SHOTS;

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), errors = [];
  for (const [name, vp, mobile] of [['desk', { width: 900, height: 700 }, false], ['phone', { width: 390, height: 760 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile }), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base);
    await page.waitForFunction(() => window.TaloricEvidence && window.TaloricMarkdown);
    const res = await page.evaluate(() => {
      const m = document.createElement('div'); m.className = 'msg bot'; const b = document.createElement('div'); b.className = 'bubble'; m.appendChild(b);
      window.TaloricMarkdown.render(b, '방향키로 **캐릭터를** 움직이고 스페이스바로 점프해요.\n\n그리고 전혀 다른 이야기도 해요.');
      document.body.appendChild(m); document.body.style.padding = '60px 12px';
      const ev = { state: 'ok', top: 0.9, min: 0.8, sent: 1, items: [{ rank: 1, id: 'a', title: '스틱시움 시작하기', heading: '조작', kind: 'game', score: 0.9, snippet: '방향키로 캐릭터를 움직이고 스페이스바로 점프해요.', sent: true, said: ['방향키로 캐릭터를 움직이고 스페이스바로 점프해요.'] }] };
      window.TaloricEvidence.render(m, ev);
      return { spans: m.querySelectorAll('.ev-s').length, text: b.textContent };
    });
    ok(res.spans >= 2, name + ': 굵은 글씨를 가로지르는 문장도 감싼다 ' + res.spans);
    ok(/전혀 다른 이야기/.test(res.text) && !/\*\*/.test(res.text), name + ': 글은 그대로');
    const first = page.locator('.ev-s').first();
    if (mobile) await first.tap(); else await first.hover();
    await page.waitForSelector('.ev-pop');
    const pop = await page.locator('.ev-pop').innerText();
    ok(/스틱시움 시작하기 › 조작/.test(pop) && /점프해요/.test(pop), name + ': 카드에 제목과 원문 ' + pop);
    const box = await page.locator('.ev-pop').boundingBox();
    ok(box.x >= 0 && box.x + box.width <= vp.width, name + ': 카드가 화면 안');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'ev-hover-' + name + '.png') }); }
    if (mobile) await first.tap(); else await page.mouse.move(5, 5);
    await page.waitForFunction(() => !document.querySelector('.ev-pop'));
    ok(true, name + ': 벗어나면 닫힘');
    ok(await page.locator('.ev-s').filter({ hasText: '전혀 다른' }).count() === 0, name + ': 근거 없는 문장은 표시 안 함');
    await ctx.close();
  }
  await browser.close(); srv.close();
  const bad = errors.filter((e) => !/Failed to load resource|ERR_|supabase|favicon/i.test(e));
  ok(!bad.length, '콘솔 오류 없음: ' + bad.join(' | '));
  console.log('evidence-hover-browser: ' + n + ' 통과');
})().catch((e) => { console.error(e); process.exit(1); });
