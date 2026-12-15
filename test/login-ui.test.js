'use strict';
// 실행: node test/login-ui.test.js   (Playwright 크롬이 있어야 한다)
// 통합 로그인 창: 버튼 하나, 반반 창(아이디·비밀번호 칸이 바로, 또는 Google), 포커스 가두기·Esc·바깥 누르기, 폰 전체 화면, 새 탭 로그인(켜졌을 때)과 돌아온 표 처리, 예전 방식 대체를 진짜 화면에서 본다.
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
const KEY = 'sb-kebsbuvuutilitwlvxzv-auth-token';
const SESSION = { access_token: 'tok.en.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '11111111-1111-4111-8111-111111111111', email: 't@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: { full_name: '테스터' }, created_at: '2026-01-01T00:00:00Z' } };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async (opts, init) => {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (route) => {
      const u = route.request().url();
      if (/\/auth\/v1\/verify/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SESSION) });
      route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });
    if (init) await page.addInitScript(init);
    await page.goto(url + (opts && opts.hash ? opts.hash : ''));
    await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });
    return page;
  };

  // ---- 로그인 전: 버튼 하나 ----
  const page = await open({ viewport: { width: 1100, height: 800 } });
  ok(await page.locator('#sideLogin').isVisible() && await page.locator('#sideWho').isHidden(), '로그인 전: 사이드바에 로그인 버튼');
  ok(await page.locator('#topLogin').isHidden(), '컴퓨터 화면에서는 위쪽 로그인 버튼이 없다');
  await page.click('#sideLogin');
  ok(await page.locator('.lg-sheet').isVisible() && await page.getAttribute('.lg-sheet', 'role') === 'dialog' && await page.getAttribute('.lg-sheet', 'aria-modal') === 'true', '로그인 창이 뜬다(dialog, aria-modal)');
  ok(await page.locator('.lg-side').isVisible() && await page.getAttribute('.lg-side', 'aria-hidden') === 'true' && /TALORIC:/.test(await page.textContent('.lg-side')), '왼쪽 초록 판: 캐릭터와 이름(꾸밈)');
  ok(await page.locator('#lgId').isVisible() && await page.locator('#lgPw').isVisible() && /Frenchfries777 계정/.test(await page.textContent('.lg-ffhead')), 'Frenchfries777 아이디·비밀번호 칸이 바로 보인다');
  const names = await page.$$eval('.lg-m .lg-nm', (b) => b.map((x) => x.textContent));
  ok(names.join('|') === 'Google로 계속하기' && await page.textContent('.lg-or') === '또는', '그 아래 또는 Google');
  ok(await page.locator('.lg-ffhead svg').count() === 1 && await page.locator('.lg-m svg').count() === 1, '각자의 로고');
  ok(await page.locator('.lg-btn:text-is("뒤로")').count() === 0, '다음 화면이 없으니 뒤로 버튼도 없다');
  const txt = await page.textContent('.lg-sheet');
  ok(!/생년월일|닉네임과 사진|브라우저에만/.test(txt), '없애기로 한 설명 문구가 없다');
  ok(await page.evaluate(() => document.getElementById('app').hasAttribute('inert')), '뒤 화면은 눌러지지 않는다');
  ok(await page.evaluate(() => document.activeElement.id === 'lgId'), '포커스는 아이디 칸에 간다');
  // 포커스 가두기
  for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
  ok(await page.evaluate(() => !!document.activeElement.closest('.lg-sheet')), 'Tab 이 창 안에서만 돈다');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Shift+Tab');
  ok(await page.evaluate(() => !!document.activeElement.closest('.lg-sheet')), 'Shift+Tab 도 창 안');
  await page.keyboard.press('Escape');
  ok(await page.locator('.lg-sheet').count() === 0 && await page.evaluate(() => !document.getElementById('app').hasAttribute('inert')), 'Esc 로 닫히고 뒤 화면이 돌아온다');
  ok(await page.evaluate(() => document.activeElement.id === 'sideLogin'), '닫으면 눌렀던 버튼으로 포커스');
  await page.click('#sideLogin'); await page.mouse.click(5, 5);
  ok(await page.locator('.lg-sheet').count() === 0, '바깥을 누르면 닫힘');
  await page.click('#sideLogin'); await page.click('.lg-later button');
  ok(await page.locator('.lg-sheet').count() === 0, '[나중에 할게요]로 닫힘');
  // 이유 한 줄
  await page.evaluate(() => TaloricLogin.open({ reason: '프로젝트는 로그인하면 쓸 수 있어요.' }));
  ok(/프로젝트는 로그인하면 쓸 수 있어요\./.test(await page.textContent('.lg-reason')) && await page.getAttribute('.lg-sheet', 'aria-describedby') === 'lgReason', '이유 한 줄');
  await page.keyboard.press('Escape');

  // ---- 설정 안의 계정 칸: 로그인 버튼 하나 ----
  await page.click('#settingsBtn'); await page.click('#tab-g-account');
  ok(await page.locator('#loginBtn').isVisible() && await page.locator('#ffBtn').count() === 0 && await page.locator('#ffForm').count() === 0, '설정 계정 칸에는 로그인 버튼 하나뿐');
  await page.click('#loginBtn');
  ok(await page.locator('.lg-sheet').isVisible(), '설정에서도 같은 로그인 창');
  await page.keyboard.press('Escape');
  ok(await page.locator('.lg-sheet').count() === 0 && await page.locator('#settingsModal').isVisible(), 'Esc 는 로그인 창만 닫고 설정 창은 그대로');
  await page.keyboard.press('Escape');
  ok(await page.locator('#settingsModal').isHidden(), '한 번 더 누르면 설정 창이 닫힘');

  // ---- Frenchfries777: 새 탭 로그인이 꺼져 있으면(기본) 창 안에서 아이디·비밀번호 ----
  await page.click('#sideLogin');
  ok(await page.locator('#lgFF').count() === 0, '새 탭 로그인이 꺼져 있으면 Frenchfries777 버튼 없이 바로 입력');
  await page.fill('#lgId', 'x'); await page.fill('#lgPw', 'y'); await page.click('#lgGo');
  await page.waitForFunction(() => /맞지 않아요|확인|못했어요|너무 많아요/.test(document.querySelector('.lg-msg').textContent));
  ok(true, '틀리면 한국어 안내');
  ok(await page.locator('#lgGoogle').isVisible(), 'Google 버튼은 그대로');
  await page.keyboard.press('Escape');

  // ---- 새 탭 로그인(켜 두면) ----
  const p2 = await open({ viewport: { width: 1100, height: 800 } });
  await p2.evaluate(() => { window.TALORIC_CONFIG.login.ffNewTab = true; window.__opened = []; window.open = (u) => { window.__opened.push(u); return {}; }; });
  await p2.click('#sideLogin'); await p2.click('#lgFF');
  const opened = await p2.evaluate(() => window.__opened);
  ok(opened.length === 1 && /^https:\/\/frenchfries777\.com\/log-in\/\?sso=1&st=[0-9a-f]{24}&next=/.test(opened[0]) && decodeURIComponent(opened[0].split('next=')[1]) === url, '새 탭 주소: 로그인 페이지, 확인값, 돌아올 주소');
  ok(await p2.locator('.lg-wait').isVisible() && /새 탭에서 로그인하는 중/.test(await p2.textContent('.lg-wait')), '기다리는 화면');
  ok(await p2.evaluate(() => /^[0-9a-f]{24}\|\d+$/.test(localStorage.getItem('taloric.v1.ssoSt'))), '확인값을 저장해 둔다');
  await p2.click('#lgReopen');
  ok(await p2.evaluate(() => window.__opened.length) === 2, '새 탭 다시 열기');
  // 다른 탭에서 로그인이 끝나면 이 창이 저절로 닫힌다
  await p2.evaluate((a) => { localStorage.setItem(a[0], JSON.stringify(a[1])); }, [KEY, SESSION]);
  await p2.waitForFunction(() => !document.querySelector('.lg-sheet'), null, { timeout: 8000 });
  ok(await p2.locator('#sideWho').isVisible() && await p2.locator('#sideLogin').isHidden(), '로그인이 끝나면 창이 닫히고 사이드바가 바뀐다');
  // 팝업이 막히면 안내
  const p3 = await open({ viewport: { width: 1100, height: 800 } });
  await p3.evaluate(() => { window.TALORIC_CONFIG.login.ffNewTab = true; window.open = () => null; });
  await p3.click('#sideLogin'); await p3.click('#lgFF');
  ok(/팝업 차단/.test(await p3.textContent('.lg-msg')) && await p3.locator('#lgGoogle').isVisible(), '팝업이 막히면 안내하고 창은 그대로');

  // ---- 새 탭에서 돌아온 표(#ffsso=) ----
  const st = 'abcdef0123456789abcdef01';
  const mk = async (hash, seed) => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (route) => route.request().url().includes('/auth/v1/verify') ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SESSION) }) : route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
    await page.goto(url); await page.evaluate((s) => { if (s) localStorage.setItem('taloric.v1.ssoSt', s); }, seed);
    await page.goto('about:blank'); await page.goto(url + hash);
    return page;
  };
  const good = await mk('#ffsso=TOKENTOKEN123&st=' + st, st + '|' + Date.now());
  await good.waitForFunction(() => !document.getElementById('sideWho').hidden, null, { timeout: 8000 });
  ok(await good.evaluate(() => !location.hash && localStorage.getItem('taloric.v1.ssoSt') === null), '맞는 확인값이면 로그인되고 표는 주소에서 지워진다');
  const bad = await mk('#ffsso=TOKENTOKEN123&st=' + st, 'ffffffffffffffffffffffff|' + Date.now());
  await bad.waitForTimeout(1200);
  ok(await bad.locator('#sideLogin').isVisible() && await bad.evaluate(() => !location.hash), '확인값이 다르면(남이 만든 링크) 로그인되지 않고 주소만 정리');
  const none = await mk('#ffsso=TOKENTOKEN123&st=' + st, '');
  await none.waitForTimeout(1200);
  ok(await none.locator('#sideLogin').isVisible(), '확인값을 저장해 둔 적 없으면 로그인되지 않는다');
  const old = await mk('#ffsso=TOKENTOKEN123&st=' + st, st + '|' + (Date.now() - 11 * 60 * 1000));
  await old.waitForTimeout(1200);
  ok(await old.locator('#sideLogin').isVisible(), '10분이 지난 확인값은 쓰지 않는다');
  const zero = await mk('#ffsso=0&st=' + st, st + '|' + Date.now());
  await zero.waitForTimeout(1200);
  ok(await zero.locator('#sideLogin').isVisible() && await zero.evaluate(() => !location.hash), '표가 0 이면 로그인 안 된 채로');

  // ---- 폰 ----
  const ph = await open({ viewport: { width: 390, height: 780 } });
  ok(await ph.locator('#topLogin').isVisible(), '폰: 위쪽 로그인 버튼');
  await ph.click('#topLogin');
  ok(await ph.evaluate(() => { const r = document.querySelector('.lg-sheet').getBoundingClientRect(); return r.width >= 389 && r.height >= 779; }), '폰: 전체 화면');
  ok(await ph.evaluate(() => { const a = document.querySelector('.lg-side').getBoundingClientRect(), b = document.querySelector('.lg-main').getBoundingClientRect(); return a.height < 120 && b.top >= a.bottom - 1; }), '폰: 초록 판은 위쪽 얇은 띠');
  ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '폰: 가로 스크롤 없음');
  await ph.keyboard.press('Escape');

  // ---- 밝은 테마 ----
  const lt = await open({ viewport: { width: 1100, height: 800 } });
  await lt.evaluate(() => TaloricTheme.setTheme('light'));
  await lt.click('#sideLogin');
  ok(await lt.evaluate(() => getComputedStyle(document.querySelector('.lg-sheet')).backgroundColor === 'rgb(255, 255, 255)'), '밝은 테마: 흰 바탕');

  assert.deepStrictEqual(errors, [], '콘솔 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('login-ui browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
