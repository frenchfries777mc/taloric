'use strict';
// 실행: node test/mcp-connect.test.js   (Playwright 크롬이 있어야 한다)
// 서고 MCP 허용 화면(mcp-connect.html): 로그인 전엔 로그인 단추만, 로그인하면 앱 이름(글자로만)과 허용, 허용하면 Worker 가 준 주소로 돌아간다, 요청이 깨졌으면 알림.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('mcp-connect: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_AUTH = (signedIn) => 'window.TaloricAuth={_l:[],_s:{signedIn:' + signedIn + '},init:function(){},state:function(){return this._s},onChange:function(f){this._l.push(f)},token:function(){return Promise.resolve(' + (signedIn ? '"tok"' : '""') + ')}};';
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/mcp-connect.html';
  const browser = await chromium.launch(), errors = [];
  const open = async (signedIn, query, hostile) => {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    const calls = [];
    await page.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH(signedIn) }));
    await page.route('https://app.test/**', (r) => r.fulfill({ contentType: 'text/html', body: 'back' }));
    await page.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (r) => {
      const q = r.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const b = JSON.parse(q.postData()); calls.push({ auth: q.headers().authorization, body: b });
      const j = b.confirm ? { redirect: 'https://app.test/cb?code=C1&state=' + b.state } : { client: hostile ? '<img src=x onerror=window.__x=1>' : 'Claude', host: 'app.test' };
      r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(j) });
    });
    await page.goto(url + query);
    return { page, calls };
  };
  const Q = '?client_id=cid&redirect_uri=' + encodeURIComponent('https://app.test/cb') + '&response_type=code&state=S1&code_challenge=' + 'a'.repeat(43) + '&code_challenge_method=S256';
  let { page } = await open(false, Q);
  await page.waitForSelector('#loginBtn:not([hidden])');
  ok(await page.locator('#yes').isHidden(), '로그인 전에는 허용 단추가 없다');
  ok(!/client_id|code_challenge/.test(page.url()), '주소에서 요청 값을 지운다');
  let r = await open(true, Q); page = r.page;
  await page.waitForSelector('#yes:not([hidden])');
  ok((await page.textContent('#who')) === 'Claude' && (await page.textContent('#host')) === 'app.test', '앱 이름과 돌아갈 곳');
  ok(r.calls[0].auth === 'Bearer tok' && r.calls[0].body.confirm === false && r.calls[0].body.client_id === 'cid', '먼저 확인만 한다');
  const sizes = await page.evaluate(() => ['no', 'yes'].map((i) => document.getElementById(i).getBoundingClientRect().height));
  ok(sizes[0] === sizes[1], '단추 높이가 같다');
  await Promise.all([page.waitForURL('https://app.test/cb**'), page.click('#yes')]);
  ok(page.url() === 'https://app.test/cb?code=C1&state=S1' && r.calls[1].body.confirm === true, '허용하면 서버가 준 주소로 돌아간다');
  r = await open(true, Q, true); page = r.page;
  await page.waitForSelector('#yes:not([hidden])');
  ok(!(await page.evaluate(() => window.__x)) && (await page.locator('#who img').count()) === 0, '앱 이름은 글자로만 넣는다');
  ({ page } = await open(true, '?x=1')); await page.waitForSelector('#err:not([hidden])'); ok(await page.locator('#yes').isHidden(), '요청이 깨졌으면 허용 못 한다');
  ok(!errors.length, '화면 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('mcp-connect.test.js: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
