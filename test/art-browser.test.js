'use strict';
// 실행: node test/art-browser.test.js   (Playwright 크롬 필요. 게임 자료로 답한 글에 이름 앞 그림이 붙고, 누르면 크게 보이고, Esc 로 닫힌다. 서버와 AI 는 쓰지 않는다)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다(다크, 라이트, 폰).
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('art-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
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
  for (const [name, vp, theme] of [['dark', { width: 900, height: 700 }, 'dark'], ['light', { width: 900, height: 700 }, 'light'], ['phone', { width: 390, height: 760 }, 'dark']]) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2 }), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base);
    await page.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); }, theme);
    await page.waitForFunction(() => window.TaloricArt && window.TaloricEvidence && window.TaloricMarkdown);
    const res = await page.evaluate(async () => {
      const mk = (text, ids) => {
        const m = document.createElement('div'); m.className = 'msg bot'; const b = document.createElement('div'); b.className = 'bubble'; m.appendChild(b);
        window.TaloricMarkdown.render(b, text); document.body.appendChild(m);
        const ev = { state: 'ok', top: 0.9, min: 0.8, sent: 1, items: ids.map((id, i) => ({ rank: i + 1, id, title: '자료', kind: 'game', score: 0.9, snippet: '글', sent: true })) };
        window.TaloricEvidence.render(m, ev);
        return m;
      };
      document.body.style.padding = '12px';
      const a = mk('스틱시움에서 **칸**은 독침으로 싸워요. 기사는 칼을 쓰고 기사단은 모임이에요. 사무라이의 공격은 강하고, `기사` 코드와 [기사 링크](https://frenchfries777.com/)에는 그림이 없어요.', ['wiki/stickseum/start']);
      const b = mk('비콘폴에서 가죽 각반을 만들려면 가죽이 필요하고, 시작섬에서 모아요.', ['gamesrc/beaconfall/items']);
      const c = mk('기사는 어디서나 쓰는 말이에요.', ['wp/기사']);
      const d = mk('로빈 후드와 방패병은 한 게임에만 나와요. 사무라이와 기사는 두 게임에 모두 나와요.', ['wiki/stickseum/a', 'gamesrc/seumarena/b']);
      await new Promise((r) => setTimeout(r, 900));
      const info = (m) => Array.from(m.querySelectorAll(':scope > .bubble button.art')).map((x) => ({ label: x.getAttribute('aria-label'), next: x.nextSibling && x.nextSibling.nodeValue.slice(0, 6), w: x.querySelector('img').naturalWidth }));
      return { a: info(a), b: info(b), c: info(c), d: info(d), noText: a.querySelector('.bubble').textContent.indexOf('칸은 독침') >= 0 };
    });
    if (name === 'dark') {
      ok(res.a.length === 3 && res.a[0].label === '칸 그림 크게 보기' && res.a[1].label === '기사 그림 크게 보기' && res.a[2].label === '사무라이 그림 크게 보기', '스틱시움 답: 칸, 기사, 사무라이만(기사단·코드·링크 제외): ' + JSON.stringify(res.a));
      ok(res.a.every((x) => x.w > 0), '그림 파일이 실제로 열림');
      ok(res.b.length === 3 && res.b[0].label === '가죽 각반 그림 크게 보기' && res.b[1].label === '가죽 그림 크게 보기' && res.b[2].label === '시작섬 그림 크게 보기', '비콘폴 답: ' + JSON.stringify(res.b));
      ok(res.c.length === 0, '게임 자료가 아니면 안 붙음');
      ok(res.d.length === 2 && res.d[0].label.indexOf('로빈 후드') === 0 && res.d[1].label.indexOf('방패병') === 0, '두 게임 답: 겹치는 사무라이·기사는 빼고 로빈 후드, 방패병만: ' + JSON.stringify(res.d));
      ok(res.noText, '글자는 그대로');
      // 눌러서 크게, Esc 로 닫기
      await page.locator('button.art').first().click();
      ok(await page.locator('.art-pop').isVisible(), '누르면 크게 보임');
      ok((await page.locator('.art-pop img').getAttribute('alt')) === '칸', '큰 그림 이름');
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'art-pop-' + name + '.png') }); }
      await page.keyboard.press('Escape');
      ok(!(await page.locator('.art-pop').isVisible()), 'Esc 로 닫힘');
    }
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'art-answers-' + name + '.png'), fullPage: true }); }
    await ctx.close();
  }
  await browser.close(); srv.close();
  const bad = errors.filter((e) => !/Failed to load resource.*(supabase|workers\.dev|frenchfries777)|net::ERR|favicon|CORS/i.test(e));
  ok(bad.length === 0, '화면 오류 없음: ' + bad.join(' | '));
  console.log('art-browser: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
