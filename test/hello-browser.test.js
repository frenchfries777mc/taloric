'use strict';
// 실행: node test/hello-browser.test.js   (Playwright 크롬이 있어야 한다)
// 빈 화면 캐릭터 밑 한 줄: 말투마다 문구, 말투를 바꾸면 바뀜, 대화가 시작되면 사라짐, 영어 화면에서도 번역
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'persona.json'), 'utf8'));
const lines = (id) => data.personas.find((p) => p.id === id).hello;
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.goto(url);
  const say = () => page.$eval('#emptyHello', (e) => e.textContent);
  await page.waitForFunction(() => document.getElementById('emptyHello').textContent);
  ok(lines('lunes').includes(await say()), '기본 문구');
  ok(await page.$eval('#emptyHello', (e) => e.getBoundingClientRect().top >= document.getElementById('emptyChar').getBoundingClientRect().bottom), '캐릭터 아래');
  for (const id of ['miercoles', 'jueves', 'domingo', 'sabado', 'martes']) {
    await page.evaluate((i) => TaloricPersona.set(i), id);
    const t = await say();
    ok((lines(id) || lines('lunes')).includes(t), id + ' 문구: ' + t);
  }
  await page.evaluate(() => { document.getElementById('empty').hidden = true; });
  ok(await page.$eval('#emptyHello', (e) => e.offsetParent === null), '대화가 시작되면 안 보임');
  await page.evaluate(() => { localStorage.setItem('taloric.lang', 'en'); localStorage.setItem('taloric.persona', 'jueves'); });
  await page.reload();
  await page.waitForFunction(() => document.getElementById('emptyHello').textContent);
  const en = await say();
  ok(!/[가-힣]/.test(en), '영어 화면 문구: ' + en);
  ok(errors.length === 0, errors.join('\n'));
  await browser.close(); srv.close();
  console.log('hello-browser.test.js ok ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
