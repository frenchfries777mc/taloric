'use strict';
// 실행: node test/api-page.test.js   (Playwright 크롬이 있어야 한다)
// API 키 페이지(api.html): 로그인 전/후 화면, 키 목록, 새 키 만들기(한 번만 보임), 폐기(두 번 눌러야), 3개 꽉 참, 키 이름은 글자로만, 폰 폭, 설정에서 들어오는 줄.
// 서버(/apikeys)와 로그인은 가짜로 바꿔 끼운다. 스크린샷을 남기려면 SHOTS=폴더 를 붙인다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('api-page: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_AUTH = (signedIn) => 'window.TaloricAuth={_l:[],_s:{signedIn:' + signedIn + '},init:function(){},state:function(){return this._s},onChange:function(f){this._l.push(f)},token:function(){return Promise.resolve(' + (signedIn ? '"tok"' : '""') + ')}};';
const ago = (m) => new Date(Date.now() - m * 60000).toISOString();

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async ({ signedIn, keys, viewport }) => {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1100, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.replace(/\/$/, '') }).catch(() => {});
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    const st = { keys: keys.slice(), calls: [], seq: keys.length };
    await page.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH(signedIn) }));
    await page.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', async (r) => {
      const q = r.request(), u = new URL(q.url()), m = q.method();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      st.calls.push({ m, path: u.pathname, body: q.postData() ? JSON.parse(q.postData()) : null, auth: q.headers().authorization });
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const json = (o, s) => r.fulfill({ status: s || 200, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
      if (u.pathname === '/apikeys' && m === 'GET') return json({ keys: st.keys, max: 3, usage: { today: 18, limit: 45, per_minute: 12 } });
      if (u.pathname === '/apikeys' && m === 'POST') {
        const b = JSON.parse(q.postData()); st.seq++;
        const row = { id: '00000000-0000-0000-0000-00000000000' + st.seq, name: b.name, prefix: 'tlrc_NEW' + st.seq, created_at: new Date().toISOString(), expires_at: b.days ? new Date(Date.now() + b.days * 86400000).toISOString() : null, last_used_at: null };
        st.keys.push(row); return json({ ...row, key: 'tlrc_' + 'Q'.repeat(32) }, 201);
      }
      if (/^\/apikeys\//.test(u.pathname) && m === 'DELETE') { const id = u.pathname.split('/')[2]; st.keys = st.keys.filter((k) => k.id !== id); return json({ ok: true }); }
      return json({ error: 'nf' }, 404);
    });
    await page.goto(url + 'api.html');
    return { page, st, ctx };
  };
  const rowsOf = (p) => p.evaluate(() => [...document.querySelectorAll('#keysBody tr')].map((tr) => [...tr.children].map((td) => td.textContent)));
  const K = (i, name, extra) => ({ id: '00000000-0000-0000-0000-00000000000' + i, name, prefix: 'tlrc_AB' + i + 'x', created_at: ago(5000), expires_at: null, last_used_at: ago(2), ...(extra || {}) });

  // 1) 로그인 전
  {
    const { page, ctx } = await open({ signedIn: false, keys: [] });
    ok(await page.isVisible('#loginBtn') && !(await page.isVisible('#newKey')) && !(await page.isVisible('#keysBox')), '로그인 전: 로그인 버튼만');
    ok((await page.textContent('#snip')).includes('/v1/ask') && (await page.textContent('#snip')).includes('Bearer tlrc_'), '코드 예시는 로그인 전에도 보인다');
    ok((await page.textContent('#baseUrl')).endsWith('/v1'), '기본 주소');
    await page.click('#lang [data-l="js"]');
    ok((await page.textContent('#snip')).includes('fetch('), '언어 탭: JavaScript');
    await page.click('#lang [data-l="py"]');
    ok((await page.textContent('#snip')).includes('requests.post'), '언어 탭: Python');
    await ctx.close();
  }

  // 2) 로그인 후
  {
    const { page, st, ctx } = await open({ signedIn: true, keys: [K(1, '내 스크립트', { expires_at: new Date(Date.now() + 20 * 86400000).toISOString() }), K(2, '<img src=x onerror="window.__xss=1">')] });
    await page.waitForSelector('#keysBody tr');
    const rows = await rowsOf(page);
    ok(rows.length === 2 && rows[0][0] === '내 스크립트' && rows[0][1] === 'tlrc_AB1x…' && /^\d{4}-\d\d-\d\d$/.test(rows[0][2]) && rows[0][3] === '2분 전' && rows[1][2] === '없음', '키 표: 이름, 앞자리, 만료, 마지막 사용: ' + JSON.stringify(rows));
    ok((await page.textContent('#sumLine')) === '키 2/3 · 오늘 18/45 · 분당 12', '요약 줄: ' + (await page.textContent('#sumLine')));
    ok(!(await page.evaluate(() => window.__xss)) && (await page.locator('#keysBody img').count()) === 0, '키 이름은 글자로만 들어간다');
    ok(st.calls.some((c) => c.m === 'GET' && c.auth === 'Bearer tok'), '로그인 토큰을 붙여 부른다');
    ok(!(await page.isVisible('#loginBtn')) && await page.isEnabled('#newKey'), '로그인 후: 새 키 버튼');

    // 새 키 창: 이름이 비면 막는다
    await page.click('#newKey');
    ok(await page.isVisible('#dlgMake') && await page.evaluate(() => document.activeElement.id) === 'kName', '창이 열리고 이름 칸에 포커스');
    ok((await page.$$eval('#kDays option', (o) => o.map((x) => x.textContent))).join() === '7일,30일,90일,없음' && (await page.inputValue('#kDays')) === '30', '만료는 7일/30일/90일/없음 선택 목록, 기본 30일');
    ok((await page.locator('.ap-dlg input[type=range]').count()) === 0, '한도를 정하는 칸은 없다');
    await page.click('#dlgCreate');
    ok(await page.isVisible('#dlgErr') && st.calls.filter((c) => c.m === 'POST').length === 0, '이름이 비면 서버에 안 보낸다');
    await page.fill('#kName', '디스코드 봇'); await page.selectOption('#kDays', '90');
    await page.click('#dlgCreate');
    await page.waitForSelector('#dlgShow:not([hidden])');
    const post = st.calls.find((c) => c.m === 'POST');
    ok(post.body.name === '디스코드 봇' && post.body.days === 90, '이름과 만료일(90)을 보낸다');
    ok((await page.textContent('#shownKey')) === 'tlrc_' + 'Q'.repeat(32) && (await page.textContent('#shownName')) === '디스코드 봇', '새 키가 한 번 보인다');
    await page.click('#copyKey');
    await page.waitForFunction(() => document.getElementById('copyKey').textContent === '복사됨', null, { timeout: 3000 });
    n++;   // 복사 버튼이 복사됨으로 바뀐다
    await page.mouse.click(5, 5);   // 키가 보이는 동안 바깥을 눌러도 닫히지 않는다
    ok(await page.isVisible('#dlgShow'), '바깥을 눌러도 키 창은 그대로');
    await page.click('#dlgDone');
    ok(!(await page.isVisible('#dlgBack')) && (await page.textContent('#shownKey')) === '', '닫으면 키 원문이 화면에서 지워진다');
    ok(!(await page.content()).includes('Q'.repeat(32)), '페이지 어디에도 키 원문이 남지 않는다');
    const rows2 = await rowsOf(page);
    ok(rows2.length === 3 && rows2[2][0] === '디스코드 봇' && rows2[2][1].startsWith('tlrc_NEW'), '목록에 새 키');
    ok(!(await page.isEnabled('#newKey')), '3개가 되면 새 키 버튼이 잠긴다');

    // 폐기: 두 번 눌러야 한다
    const del = page.locator('#keysBody tr').nth(0).locator('button');
    await del.click();
    ok((await del.textContent()) === '확인' && st.calls.filter((c) => c.m === 'DELETE').length === 0, '첫 번째 누름은 확인만');
    await del.click();
    await page.waitForFunction(() => document.querySelectorAll('#keysBody tr').length === 2);
    ok(st.calls.filter((c) => c.m === 'DELETE').length === 1 && !(await rowsOf(page)).some((r) => r[0] === '내 스크립트'), '두 번째 누르면 폐기되어 목록에서 빠진다');
    ok(await page.isEnabled('#newKey'), '한 자리가 나면 다시 열린다');
    if (process.env.SHOTS) {
      fs.mkdirSync(process.env.SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.SHOTS, 'page-dark.png'), fullPage: true });
      await page.click('#newKey'); await page.fill('#kName', '내 스크립트');
      await page.screenshot({ path: path.join(process.env.SHOTS, 'dialog-dark.png') });
    }
    await ctx.close();
  }

  // 3) 만료된 키 표시, 폰 폭
  {
    const { page, ctx } = await open({ signedIn: true, keys: [K(1, '옛 키', { expires_at: ago(60) })], viewport: { width: 390, height: 800 } });
    await page.waitForSelector('#keysBody tr');
    ok((await page.textContent('#sumLine')).startsWith('키 0/3'), '만료된 키는 개수에 안 든다');
    ok((await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)), '폰 폭: 가로로 넘치지 않는다');
    ok(!(await page.isVisible('#keysBody tr td.wide')), '폰에서는 만료·마지막 사용 칸을 접는다');
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'page-phone-dark.png'), fullPage: true });
    await ctx.close();
  }

  // 4) 설정에서 들어오는 줄
  {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } }), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url);
    await page.click('#settingsBtn'); await page.click('#tab-g-account');
    const a = page.locator('#apiOpen');
    ok(await a.isVisible() && (await a.getAttribute('href')) === 'api.html', '설정 > 계정에 API 키 줄이 있고 api.html 로 간다');
    await ctx.close();
  }

  await browser.close(); srv.close();
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  console.log('api-page.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
