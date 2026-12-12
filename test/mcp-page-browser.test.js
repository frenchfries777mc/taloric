'use strict';
// 실행: node test/mcp-page-browser.test.js   (Playwright 크롬 필요) 연결 화면의 「내 MCP 서버」 줄: 붙이기 창(토큰은 가려진 칸, 비워도 됨), 붙인 서버의 줄(이름·도구 수), 빈 줄은 하나만, 해제.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('mcp-page: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const AUTH = 'window.TaloricAuth={_l:[],_s:{signedIn:true},init:function(){},state:function(){return this._s},onChange:function(f){this._l.push(f)},token:function(){return Promise.resolve("tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaa")}};';
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), errors = [];
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 } });
  const st = { conn: [], adds: [], removes: [] };
  await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: AUTH }));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', async (r) => {
    const q = r.request(), u = new URL(q.url()), J = (o, s) => r.fulfill({ status: s || 200, headers: H, contentType: 'application/json', body: JSON.stringify(o) });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const b = q.postData() ? JSON.parse(q.postData()) : {};
    if (u.pathname === '/github/status') return J({ configured: true, linked: false });
    if (u.pathname === '/connections/list') return J({ items: st.conn, available: [] });
    if (u.pathname === '/connections/mcpadd') {
      st.adds.push(b);
      if (/bad/.test(b.url)) return J({ error: 'url' }, 400);
      st.conn.push({ service: 'mcp' + (st.conn.length + 1), label: '내 재고 서버', linked_at: 'x', meta: { host: 'tools.mymcp.dev', tools: 2 } });
      return J({ ok: true, service: 'mcp1', label: '내 재고 서버', host: 'tools.mymcp.dev', tools: 2 });
    }
    if (u.pathname === '/connections/remove') { st.removes.push(b.service); st.conn = st.conn.filter((c) => c.service !== b.service); return J({ ok: true }); }
    return J({}, 404);
  });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + 'connect.html'); await page.waitForSelector('[data-id="mcp1"]');
  const rowsMcp = async () => page.$$eval('.row[data-id^="mcp"]', (rs) => rs.map((r) => ({ id: r.dataset.id, name: r.querySelector('b').textContent, sub: r.querySelector('.t span').textContent, btn: r.querySelector('button').textContent })));
  let rows = await rowsMcp();
  ok(rows.length === 1 && rows[0].id === 'mcp1' && rows[0].name === '내 MCP 서버' && rows[0].btn === '연결', '아무것도 안 붙였으면 빈 줄 하나만');
  await page.click('[data-id="mcp1"] button');
  ok(await page.isVisible('#dlg') && (await page.$eval('#dlgTitle', (e) => e.textContent)) === 'MCP 서버 연결', '붙이기 창');
  ok((await page.$eval('#fKey', (e) => e.type)) === 'text' && (await page.$eval('#fModel', (e) => e.type)) === 'password', '주소는 보이고 토큰은 가려진다');
  await page.click('#dlgGo'); ok(/주소|키/.test(await page.$eval('#dlgErr', (e) => e.textContent)) && st.adds.length === 0, '주소가 비면 보내지 않는다');
  await page.fill('#fKey', 'https://bad.example/mcp'); await page.click('#dlgGo'); await page.waitForFunction(() => /https/.test(document.getElementById('dlgErr').textContent));
  ok(st.adds.length === 1 && st.adds[0].token === '', '토큰을 비워도 보낸다, 막힌 주소는 안내');
  await page.fill('#fKey', 'https://tools.mymcp.dev/mcp'); await page.fill('#fModel', 'secret-token-123'); await page.click('#dlgGo');
  await page.waitForFunction(() => document.getElementById('dlgBack').hidden);
  ok(st.adds[1].url === 'https://tools.mymcp.dev/mcp' && st.adds[1].token === 'secret-token-123', '주소와 토큰을 서버로');
  ok((await page.$eval('#fKey', (e) => e.value)) === '' && (await page.$eval('#fModel', (e) => e.value)) === '', '창을 닫으면 칸을 비운다');
  await page.waitForFunction(() => document.querySelectorAll('.row[data-id^="mcp"]').length === 2);
  rows = await rowsMcp();
  ok(rows[0].name === '내 재고 서버' && /연결됨/.test(rows[0].sub) && /도구 2개/.test(rows[0].sub) && /tools\.mymcp\.dev/.test(rows[0].sub) && rows[0].btn === '해제' && rows[1].id === 'mcp2' && rows[1].btn === '연결', '붙인 서버 줄과 다음 빈 줄');
  ok(!(await page.content()).includes('secret-token-123'), '토큰이 화면에 남지 않는다');
  ok((await page.$$eval('#rows .row .btn', (bs) => new Set(bs.map((b) => Math.round(b.getBoundingClientRect().height))).size)) === 1, '단추 크기가 같다');
  await page.click('[data-id="mcp1"] button'); await page.waitForFunction(() => document.querySelectorAll('.row[data-id^="mcp"]').length === 1);
  ok(st.removes[0] === 'mcp1' && (await rowsMcp())[0].id === 'mcp1', '해제');

  // 말로 쓸 때 뜨는 확인 카드(js/mcp.js build): 허용을 누르기 전에는 실행 요청이 없고, 취소하면 끝, 허용하면 한 번만 실행하고 결과와 정리를 보여 준다
  const p2 = await ctx.newPage(); p2.on('pageerror', (e) => errors.push(String(e)));
  await p2.goto(base + 'offline.html');
  await p2.addScriptTag({ url: base + 'js/ops.js' }); await p2.addScriptTag({ url: base + 'js/mcp.js' });
  await p2.addStyleTag({ url: base + 'css/calc.css' });
  const mk = async (resultJ) => p2.evaluate((rj) => {
    const O = window.TaloricOps; window.__posts = []; window.__ai = [];
    O.post = (path, body) => { window.__posts.push([path, body]); return Promise.resolve({ s: 200, j: rj }); };
    O.ai = (t) => { window.__ai.push(t); return Promise.resolve('재고는 7개예요.'); };
    document.body.textContent = '';
    const b = window.TaloricMcp.build({ svc: 'mcp', type: 'mcpplan', plan_id: 'p1', hash: 'h1', server: '내 재고 서버', host: 'tools.mymcp.dev', tool: 'get_stock', desc: '재고', args: { sku: 'A-1' }, destructive: false, q: 'A-1 재고 알려 줘' }, O);
    document.body.appendChild(b.el); return true;
  }, resultJ);
  await mk({ ok: true, text: '재고 A-1 = 7', cut: false });
  ok(/내 재고 서버/.test(await p2.textContent('.gh-card')) && /A-1/.test(await p2.textContent('.gh-prompt')), '카드에 서버·도구·넘기는 값이 그대로 보인다');
  ok((await p2.evaluate(() => window.__posts.length)) === 0, '카드를 띄운 것만으로는 아무것도 보내지 않는다');
  await p2.click('.gh-btns .btn:not(.pri)');
  ok((await p2.evaluate(() => window.__posts.length)) === 0 && /취소/.test(await p2.textContent('.gh-card')) && (await p2.$$('.gh-btns')).length === 0, '취소하면 실행 요청이 없다');
  await mk({ ok: true, text: '재고 A-1 = 7', cut: false });
  await p2.click('.gh-btns .btn.pri'); await p2.waitForFunction(() => /재고는 7개예요/.test(document.body.textContent));
  const posts = await p2.evaluate(() => window.__posts);
  ok(posts.length === 1 && posts[0][0] === 'mcprun' && posts[0][1].plan_id === 'p1' && posts[0][1].hash === 'h1', '허용을 누르면 계획 번호와 지문만 보내 한 번 실행');
  ok(/재고 A-1 = 7/.test(await p2.textContent('.gh-card')) && /자료일 뿐/.test(await p2.evaluate(() => window.__ai[0])), '결과를 보여 주고 정리 요청은 결과를 자료로 다룬다');
  await mk({ ok: true, isError: true, text: 'boom' });
  await p2.click('.gh-btns .btn.pri'); await p2.waitForFunction(() => /오류/.test(document.body.textContent));
  ok((await p2.evaluate(() => window.__ai.length)) === 0, '오류 결과는 AI 로 정리하지 않는다');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('mcp-page-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
