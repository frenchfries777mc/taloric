'use strict';
// 실행: node test/i18n-browser.test.js   (Playwright 크롬 필요. 브라우저 언어에 따른 화면 언어, 설정에서 바꾸기와 되돌리기, 대화 글은 그대로, 글자가 넘치지 않는지)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('i18n-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  // 자동화 브라우저는 기본이 한국어라서(js/i18n.js), 브라우저 언어를 따르는지 보려고 webdriver 표시를 끈다
  async function open(locale, opts) {
    opts = opts || {};
    const ctx = await browser.newContext({ locale, viewport: opts.phone ? { width: 390, height: 800 } : { width: 1100, height: 800 } });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript((stored) => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      try { localStorage.setItem('taloric.v1.intent', '0'); sessionStorage.setItem('taloric.v1.landingDismissed', '1'); if (stored) localStorage.setItem('taloric.lang', stored); } catch (e) { /* 무시 */ }
    }, opts.stored || '');
    await page.goto(url + (opts.page || '')); await page.waitForTimeout(400);
    return { ctx, page, errors };
  }
  const nav = (page) => page.evaluate(() => [...document.querySelectorAll('#sideNav .nm')].map((x) => x.textContent).join('|'));

  // 1) 브라우저 언어를 따른다
  const EXP = { 'en-US': ['en', 'New chat|Projects|Skills|AI meeting|Watch & schedules'], 'fr-FR': ['fr', 'Nouveau chat|Projets|Compétences|Réunion IA|Veille et planning'], 'ja-JP': ['ja', '新しいチャット|プロジェクト|スキル|AI会議|監視と予約'], 'es-ES': ['es', 'Nuevo chat|Proyectos|Habilidades|Reunión de IA|Vigilancia'], 'ko-KR': ['ko', '새 대화|프로젝트|스킬|AI 회의|감시와 예약'], 'de-DE': ['en', 'New chat|Projects|Skills|AI meeting|Watch & schedules'] };
  for (const loc of Object.keys(EXP)) {
    const { ctx, page, errors } = await open(loc);
    ok(await page.evaluate(() => document.documentElement.lang) === EXP[loc][0], loc + ' html lang');
    ok(await nav(page) === EXP[loc][1], loc + ' 사이드바 글: ' + await nav(page));
    ok(errors.length === 0, loc + ' 오류: ' + errors.join('|'));
    await ctx.close();
  }
  // 자동화 브라우저(webdriver)는 고른 값이 없으면 한국어
  { const ctx = await browser.newContext({ locale: 'en-US' }); const page = await ctx.newPage(); await page.addInitScript(() => { try { sessionStorage.setItem('taloric.v1.landingDismissed', '1'); } catch (e) { /* */ } }); await page.goto(url); await page.waitForTimeout(300); ok(await nav(page) === EXP['ko-KR'][1], '자동화 브라우저는 한국어'); await ctx.close(); }

  // 2) 입력창 안내, 기다림 글, 단추 안/밖 같은 한국어, 대화 글은 그대로
  {
    const { ctx, page } = await open('en-US');
    ok(await page.locator('#input').getAttribute('placeholder') === 'Type a message', '입력창 안내');
    ok(await page.locator('#sendBtn').getAttribute('aria-label') === 'Ask by voice', '보내기 단추 이름(입력이 비면 마이크)');
    const out = await page.evaluate(() => {
      const mk = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = t; document.body.appendChild(e); return e; };
      const a = mk('button', 'btn', '연결'), b = mk('h3', '', '연결'), msg = mk('div', 'msg bot', ''), bub = document.createElement('div'); bub.className = 'bubble'; bub.textContent = '삭제?'; msg.appendChild(bub);
      const lbl = document.createElement('div'); lbl.className = 'typing'; const tb = document.createElement('div'); tb.className = 'bubble'; tb.setAttribute('data-label', '생각하는 중…'); lbl.appendChild(tb); document.body.appendChild(lbl);
      const ta = document.createElement('textarea'); ta.value = '삭제?'; document.body.appendChild(ta);
      return new Promise((res) => setTimeout(() => res({ btn: a.textContent, h: b.textContent, bubble: bub.textContent, label: tb.getAttribute('data-label'), ta: ta.value }), 50));
    });
    ok(out.btn === 'Connect' && out.h === 'Connections', '단추와 제목은 뜻이 다르게: ' + JSON.stringify(out));
    ok(out.bubble === '삭제?' && out.ta === '삭제?', '대화 말풍선과 입력칸은 번역하지 않는다');
    ok(out.label === 'Thinking…', '기다리는 말풍선의 글');
    await ctx.close();
  }

  // 3) 설정 > 화면에서 바꾸기(바로 바뀐다)와 한국어로 되돌리기(원래 글 그대로)
  {
    const { ctx, page } = await open('en-US');
    const koCtx = await open('ko-KR');
    await koCtx.page.click('#settingsBtn'); await koCtx.page.waitForTimeout(150);
    const koText = await koCtx.page.evaluate(() => { const h = document.getElementById('emptyHello'); return h && h.innerText ? document.body.innerText.replace(h.innerText, '') : document.body.innerText; });   // 빈 화면 인사(#emptyHello)는 열 때마다 바뀌는 말이라 빼고 비교한다(언어 바꾸기와 상관없다)
      // 한국어 기준(설정 창을 열어 둔 상태)
    await page.click('#settingsBtn'); await page.waitForTimeout(150);
    ok(await page.locator('input[name="lang"][value="en"]').isChecked(), '지금 언어가 체크돼 있다');
    await page.locator('label.seg-opt:has(input[name="lang"][value="fr"])').click(); await page.waitForTimeout(250);
    ok(await nav(page) === EXP['fr-FR'][1] && await page.evaluate(() => localStorage.getItem('taloric.lang')) === 'fr' && await page.evaluate(() => document.documentElement.lang) === 'fr', '프랑스어로 바로 바뀌고 저장된다');
    await page.locator('label.seg-opt:has(input[name="lang"][value="ja"])').click(); await page.waitForTimeout(250);
    ok(await nav(page) === EXP['ja-JP'][1], '일본어로 바뀐다(프랑스어를 거쳐도 한국어 원문에서 번역)');
    await page.locator('label.seg-opt:has(input[name="lang"][value="ko"])').click(); await page.waitForTimeout(250);
    const back = await page.evaluate(() => { const h = document.getElementById('emptyHello'); return h && h.innerText ? document.body.innerText.replace(h.innerText, '') : document.body.innerText; });
    ok(back === koText, '한국어로 되돌리면 처음 한국어 화면과 글자가 똑같다');
    await page.reload(); await page.waitForTimeout(300);
    ok(await nav(page) === EXP['ko-KR'][1], '고른 언어는 새로 고쳐도 남는다(브라우저가 영어여도)');
    await ctx.close(); await koCtx.ctx.close();
  }
  // 고른 값이 브라우저 언어보다 앞선다
  { const { ctx, page } = await open('en-US', { stored: 'ja' }); ok(await nav(page) === EXP['ja-JP'][1], '저장된 언어가 먼저'); await ctx.close(); }

  // 4) 연결 화면
  {
    const { ctx, page } = await open('fr-FR', { page: 'connect.html' });
    await page.waitForTimeout(500);
    const t = await page.evaluate(() => ({ h1: document.querySelector('h1').textContent, btn: [...document.querySelectorAll('.rows .btn')].map((b) => b.textContent)[0], title: document.title }));
    ok(t.h1 === 'Connexions' && t.btn === 'Connecter' && t.title === 'Taloric', '연결 화면: ' + JSON.stringify(t));
    await ctx.close();
  }

  // 5) 긴 글(프랑스어, 스페인어, 영어)이 단추를 넘치게 하지 않는다: 사이드바 메뉴, 설정 단추와 탭, 로그인 창, 입력창
  for (const [loc, phone] of [['fr-FR', false], ['es-ES', false], ['fr-FR', true], ['ja-JP', true], ['en-US', true]]) {
    const { ctx, page } = await open(loc, { phone });
    if (phone) { await page.click('#burger'); await page.waitForTimeout(250); }
    const over = async (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => (e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 30)), sel);
    let bad = await over('#sideNav .ni, #sideNav .nm, #sideLogin, .history p');
    // 글자가 사이드바 오른쪽 끝(자물쇠 칸 포함)을 넘으면 안 된다
    bad = await page.evaluate(() => { const sb = document.getElementById('sidebar').getBoundingClientRect(); return [...document.querySelectorAll('#sideNav .ni, #sideLogin, .history .conv-open')].filter((e) => e.offsetParent).map((e) => { const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(); return [e.textContent.trim().slice(0, 24), Math.round(q.right - sb.right)]; }).filter((x) => x[1] > -4).map((x) => x.join('@')); });
    ok(bad.length === 0, loc + (phone ? ' 폰' : '') + ' 사이드바 글이 끝을 넘어요: ' + bad);
    ok(bad.length === 0, loc + (phone ? ' 폰' : '') + ' 사이드바가 넘쳐요: ' + bad);
    await page.click('#settingsBtn'); await page.waitForTimeout(250);
    bad = await over('.seg-opt span, #settingsCard .btn, #settingsCard h4, .set-field legend');
    ok(bad.length === 0, loc + (phone ? ' 폰' : '') + ' 설정이 넘쳐요: ' + bad);
    const tabs = await page.$$('#settingsTabs [role=tab]'); await tabs[0].click(); await page.waitForTimeout(200);
    bad = await over('#settingsCard .row .btn, #settingsCard .row b');
    ok(bad.length === 0, loc + (phone ? ' 폰' : '') + ' 계정 줄이 넘쳐요: ' + bad);
    // 계정 줄의 단추는 폭이 같다(80px, 인터페이스 규칙)
    const w = await page.evaluate(() => [...document.querySelectorAll('#settingsCard .row > .btn')].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().width)));
    ok(w.length > 0 && w.every((x) => x === w[0]), loc + ' 설정 줄 단추 폭이 달라요: ' + w);
    await page.click('#settingsClose'); await page.waitForTimeout(150);
    if (phone) { await page.click('#burger'); await page.waitForTimeout(250); }
    await page.click('#projNav'); await page.waitForTimeout(400);
    bad = await over('.lg-btn, .lg-wt, .lg-ws, .lg-top h2');
    ok(bad.length === 0, loc + (phone ? ' 폰' : '') + ' 로그인 창이 넘쳐요: ' + bad);
    await ctx.close();
  }
  await browser.close(); srv.close();
  console.log('i18n-browser: ' + n + ' 확인 통과');
})().catch((e) => { console.error(e); process.exit(1); });
