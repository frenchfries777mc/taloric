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
      const a = mk('스틱시움의 **칸**은 독침대롱을 쓰는 캐릭터예요.\n\n칸은 독두꺼비 함정과 심장 공양 같은 스킬을 쓰고, 기사단 이야기와는 상관이 없어요. 칸의 평균 피해는 `기사` 코드와 [기사 링크](https://frenchfries777.com/)에는 안 붙어요.', ['wiki/stickseum/start']);
      const b = mk('비콘폴에서 가죽 각반을 만들려면 재료가 필요해요.\n\n- 가죽 각반 재료는 두 개예요.\n- 시작섬에서 모아요.', ['gamesrc/beaconfall/items']);
      const c = mk('기사는 어디서나 쓰는 말이에요. 기사는 두 번 나와요.', ['wp/기사']);
      const d = mk('칸, 기사, 사무라이, 로빈 후드는 모두 스틱시움 캐릭터예요.', ['wiki/stickseum/a']);
      const e = mk('로빈 후드와 방패병은 한 게임에만 나와요. 사무라이와 기사는 두 게임에 모두 나와요.', ['wiki/stickseum/a', 'gamesrc/seumarena/b']);
      const f = mk('시작섬은 비콘폴의 첫 섬이에요.\n\n시작섬에는 나무와 돌이 있어요. 시작섬에서 시작해요.', ['gamesrc/beaconfall/islands']);
      const g = mk('하늘 요새는 하늘 수호자가 지키는 곳이에요.\n\n하늘 요새 안쪽은 넓어요.', ['gamesrc/beaconfall/sky']);
      await new Promise((r) => setTimeout(r, 900));
      const info = (m) => Array.from(m.querySelectorAll(':scope > .bubble figure.art-fig')).map((x) => ({ cap: x.querySelector('figcaption').textContent, prev: x.previousElementSibling && x.previousElementSibling.nodeName, cls: x.className, w: x.querySelector('img').naturalWidth, r: x.querySelector('img').getBoundingClientRect().width, imgs: x.querySelectorAll('img').length }));
      return { a: info(a), b: info(b), c: info(c), d: info(d), e: info(e), f: info(f), g: info(g), small: document.querySelectorAll('button.art').length, text: a.querySelector('.bubble').textContent.indexOf('칸은 독침대롱') >= 0 };
    });
    if (name === 'dark') {
      ok(res.a.length === 1 && res.a[0].cap === '칸 · 스틱시움' && res.a[0].prev === 'P' && res.a[0].w > 0 && res.a[0].r >= 150, '스틱시움 답: 칸 큰 그림 한 장, 첫 문단 아래: ' + JSON.stringify(res.a));
      ok(res.b.length === 1 && res.b[0].cap === '가죽 각반 · 비콘폴' && res.b[0].prev === 'P', '비콘폴 답: 중심 한 장: ' + JSON.stringify(res.b));
      ok(res.c.length === 0, '게임 자료가 아니면 안 붙음');
      ok(res.d.length === 0, '대상이 4개 이상이면 안 붙음');
      ok(res.e.length === 0, '비슷하게 나온 대상이 둘이면 안 붙음: ' + JSON.stringify(res.e));
      ok(res.f.length === 1 && res.f[0].cls.indexOf('scene') >= 0 && res.f[0].cap === '시작섬 · 비콘폴' && res.f[0].r > 200, '섬 풍경은 큰 가로 그림: ' + JSON.stringify(res.f));
      ok(res.f[0].imgs === 2 && res.f[0].cls.indexOf('pair') >= 0, '섬은 지도와 사진 두 장: ' + JSON.stringify(res.f));
      ok(res.g.length === 1 && res.g[0].cap === '하늘 요새 · 비콘폴' && res.g[0].imgs === 1 && res.g[0].w > 0, '하늘 요새 사진 한 장: ' + JSON.stringify(res.g));
      ok(res.small === 0 && res.text, '이름 앞 작은 그림은 없고 글자는 그대로');
    }
    if (SHOTS) { await page.evaluate(() => { Array.from(document.body.children).forEach((c) => { if (!c.classList.contains('msg')) c.style.display = 'none'; }); document.body.style.background = getComputedStyle(document.documentElement).getPropertyValue('--bg') || ''; document.querySelectorAll('.msg').forEach((m, i) => { if (i === 2 || i === 3 || i === 4) m.style.display = 'none'; }); }); }
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'art-answers-' + name + '.png'), fullPage: true }); }
    await ctx.close();
  }
  await browser.close(); srv.close();
  const bad = errors.filter((e) => !/Failed to load resource.*(supabase|workers\.dev|frenchfries777)|net::ERR|favicon|CORS/i.test(e));
  ok(bad.length === 0, '화면 오류 없음: ' + bad.join(' | '));
  console.log('art-browser: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
