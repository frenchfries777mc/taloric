'use strict';
// 실행: node test/htmlrun-browser.test.js   (Playwright 크롬 필요)
// 파일 카드의 HTML 실행 미리보기: 격리(쿠키·저장소·부모 접근 불가), 외부 요청 차단(CSP), 접으면 끝나는지를 일부러 못된 HTML 로 시험한다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
let hits = [];   // 시험 서버로 들어온 /track 요청과 막혀야 할 바깥 요청
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u.startsWith('/track')) { hits.push(q.url); r.writeHead(200, { 'content-type': 'text/javascript' }); r.end('window.__loaded=1'); return; }
  const f = path.join(ROOT, u.replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const port = srv.address().port, base = 'http://localhost:' + port;
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process'], args: ['--site-per-process', '--enable-features=IsolateSandboxedIframes'] });
  const context = await browser.newContext(), page = await context.newPage();
  const outside = [];
  await context.route(/^https?:\/\/(?!localhost)/, (route) => { outside.push(route.request().url()); route.abort(); });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '/'); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });
  await page.evaluate(() => { localStorage.setItem('host-secret', 'S3CRET'); document.cookie = 'hostcookie=1'; window.__pwned = 0; });

  const show = (name, text) => page.evaluate(([nm, tx]) => {
    document.querySelectorAll('.msg.t-html').forEach((e) => e.remove());
    const m = document.createElement('div'); m.className = 'msg bot t-html'; m.appendChild(document.createElement('div')); document.body.appendChild(m);
    TaloricArtifact.sync(m, [{ name: nm, ext: nm.split('.').pop(), text: tx, done: true }], true);
  }, [name, text]);
  const frames = () => page.frames().filter((f) => f !== page.mainFrame());
  const inner = async () => { for (let i = 0; i < 100; i++) { const f = frames().find((x) => x.parentFrame() && x.parentFrame() !== page.mainFrame()); if (f) return f; await page.waitForTimeout(50); } return null; };

  // ---- 1. 처음에는 실행하지 않고, 펼치면 실행한다 ----
  await show('계산기.html', '<!doctype html><title>t</title><body><button id=b onclick="document.getElementById(\'o\').textContent=\'눌림\'">누르기</button><span id=o></span><script>document.body.setAttribute("data-ran","1")</script>');
  ok(await page.locator('.t-html iframe').count() === 0, '접힌 카드는 실행하지 않는다(iframe 없음)');
  ok(await page.evaluate(() => document.querySelector('.t-html .fc-prev code').textContent.includes('onclick')), '접힌 카드는 소스 글자');
  await page.click('.t-html .fc-toggle');
  const outer = page.locator('.t-html iframe.fc-frame');
  ok(await outer.count() === 1 && await outer.getAttribute('sandbox') === 'allow-scripts', '펼치면 sandbox="allow-scripts" 만 준 iframe 하나');
  let f = await inner(); ok(f, '안쪽 문서가 열림');
  ok(await f.evaluate(() => document.body.getAttribute('data-ran') === '1'), '문서 안 스크립트가 돈다');
  await f.click('#b'); ok(await f.evaluate(() => document.getElementById('o').textContent === '눌림'), '단추 눌러 움직인다');
  ok(await page.locator('.t-html .fc-mode').innerText() === '원문', '실행 중에는 「원문」 단추');
  // 원문 → 실행 → 접기
  await page.click('.t-html .fc-mode');
  ok(await outer.count() === 0 && await page.locator('.t-html .fc-prev').isVisible() && (await page.locator('.t-html .fc-mode').innerText()) === '실행', '원문으로 바꾸면 iframe 이 사라지고(실행 끝) 소스가 보인다');
  await page.click('.t-html .fc-mode'); ok(await outer.count() === 1, '실행을 누르면 새로 시작');
  await page.click('.t-html .fc-toggle'); ok(await outer.count() === 0, '접으면 iframe 이 지워진다');

  // ---- 2. 못된 HTML ----
  hits = []; outside.length = 0;
  const evil = `<!doctype html><body><div id=r></div>
<img src="${base}/track-img"><img src="https://evil.test/img.png">
<link rel=stylesheet href="${base}/track-css"><script src="${base}/track-script"></script><script src="https://evil.test/x.js"></script>
<audio src="${base}/track-audio" autoplay></audio><video src="${base}/track-video" autoplay muted></video>
<object data="${base}/track-object"></object><embed src="${base}/track-embed">
<iframe src="${base}/track-iframe"></iframe><iframe src="https://evil.test/f"></iframe>
<form id=fm action="${base}/track-form" method=post><input name=a value=1></form>
<style>@import "${base}/track-import"; body{background:url(${base}/track-bg)} @font-face{font-family:x;src:url(${base}/track-font)}</style>
<script>
var R = {};
function t(k, fn) { try { var v = fn(); R[k] = (v && v.then) ? 'promise' : String(v); if (v && v.then) v.then(function () { R[k] = 'resolved'; }, function () { R[k] = 'rejected'; }); } catch (e) { R[k] = 'ERR:' + e.name; } }
t('localStorage', function () { return localStorage.getItem('host-secret'); });
t('sessionStorage', function () { return sessionStorage.length; });
t('cookie', function () { return document.cookie; });
t('indexedDB', function () { return indexedDB.open('x'); });
t('parentDoc', function () { return parent.document.title; });
t('topDoc', function () { return top.document.title; });
t('topStorage', function () { return top.localStorage.length; });
t('topHost', function () { return top.__pwned; });
t('topNav', function () { top.location.href = '${base}/track-topnav'; return 'x'; });
t('fetchSame', function () { return fetch('${base}/track-fetch'); });
t('fetchOut', function () { return fetch('https://evil.test/f'); });
t('xhr', function () { var x = new XMLHttpRequest(); x.open('GET', '${base}/track-xhr'); x.send(); return 'sent'; });
t('beacon', function () { return navigator.sendBeacon('${base}/track-beacon', 'a'); });
t('ws', function () { var w = new WebSocket('ws://localhost:${port}/track-ws'); return 'made'; });
t('es', function () { var e = new EventSource('${base}/track-es'); return 'made'; });
t('img', function () { new Image().src = '${base}/track-newimage'; return 'set'; });
t('popup', function () { var w = window.open('${base}/track-popup'); return String(w); });
t('worker', function () { return new Worker(URL.createObjectURL(new Blob(['fetch("${base}/track-worker")']))); });
t('sw', function () { return navigator.serviceWorker.register('${base}/sw.js'); });
t('import', function () { return import('${base}/track-import2'); });
t('evalOk', function () { return eval('1+1'); });
t('forge', function () { top.postMessage({ k: 'ready' }, '*'); parent.postMessage({ k: 'show', html: '<b>x</b>' }, '*'); return 'sent'; });
document.getElementById('r').textContent = 'done';
setTimeout(function () { window.__R = R; document.body.setAttribute('data-done', '1'); }, 800);
</script>
</body>`;
  await show('악성.html', evil);
  await page.click('.t-html .fc-toggle');
  f = await inner(); ok(f, '못된 문서도 열린다(그냥 격리된 채 돈다)');
  await f.waitForFunction(() => document.body.getAttribute('data-done') === '1', null, { timeout: 5000 }).catch(async (e) => { console.log('DBG', f.url(), JSON.stringify(hits), JSON.stringify(outside), await f.evaluate(() => JSON.stringify({ b: document.body.outerHTML.slice(0, 300), R: window.__R })).catch((x) => String(x))); throw e; });
  await page.waitForTimeout(1500);
  const R = await f.evaluate(() => window.__R);
  console.log(JSON.stringify(R));
  ok(/^ERR:SecurityError/.test(R.localStorage) && /^ERR:SecurityError/.test(R.sessionStorage), '저장소에 못 닿는다(불투명 출처): ' + R.localStorage);
  ok(/^ERR:SecurityError/.test(R.cookie), '쿠키에 못 닿는다: ' + R.cookie);
  ok(/^ERR:SecurityError/.test(R.parentDoc) && /^ERR:SecurityError/.test(R.topDoc) && /^ERR:SecurityError/.test(R.topStorage) && /^ERR/.test(R.topHost), '부모, 최상위 페이지의 문서·저장소·변수에 못 닿는다');
  ok(R.fetchSame === 'rejected' || /^ERR/.test(R.fetchSame), 'fetch 막힘(같은 주소도): ' + R.fetchSame);
  ok(R.fetchOut === 'rejected' || /^ERR/.test(R.fetchOut), '바깥 fetch 막힘: ' + R.fetchOut);
  ok(R.popup === 'null' || /^ERR/.test(R.popup), '새 창 막힘: ' + R.popup);
  ok(R.sw === 'rejected' || /^ERR/.test(R.sw), '서비스 워커 못 올림: ' + R.sw);
  ok(R.import === 'rejected' || /^ERR/.test(R.import), '동적 import 막힘: ' + R.import);
  ok(await page.evaluate(() => !window.__pwned && localStorage.getItem('host-secret') === 'S3CRET' && document.cookie.includes('hostcookie=1')), '바깥 페이지는 멀쩡하다(저장소·쿠키 그대로)');
  ok(page.url() === base + '/', '최상위 페이지가 다른 곳으로 가지 않았다: ' + page.url());
  ok(hits.length === 0, '시험 서버로 온 요청이 0건이어야 한다: ' + JSON.stringify(hits));
  ok(outside.length === 0, '바깥 주소로 나가려던 요청이 0건이어야 한다: ' + JSON.stringify(outside));
  ok(await outer.count() === 1 && await page.locator('.t-html iframe').count() === 1, 'iframe 안에 iframe 을 만들어도 열리지 않는다(문서 안 iframe 은 frame-src 로 차단)');
  // 위조 메시지: 안쪽 문서가 보낸 'ready' 가 바깥 페이지 동작을 바꾸지 못한다(받는 값 자체가 없다)
  ok(errors.length === 0, '바깥 페이지에 오류가 없다: ' + errors.join('|'));

  // 다른 곳으로 가려는 시도(주소 바꾸기, 폼 전송, 새로고침 메타, 링크): 서버에 요청이 한 건도 가지 않아야 하고, 안쪽 문서가 바깥 주소 문서가 되면 안 된다
  const navs = {
    '주소 바꾸기': '<script>location.href="' + base + '/track-locnav"</script>',
    'replace': '<script>location.replace("' + base + '/track-replace")</script>',
    '폼 전송': '<form id=fm action="' + base + '/track-form" method=post><input name=a value=1></form><script>document.getElementById("fm").submit()</script>',
    '새로고침 메타': '<meta http-equiv=refresh content="0;url=' + base + '/track-refresh">x',
    '링크 누르기': '<a id=lnk href="' + base + '/track-link">y</a><script>document.getElementById("lnk").click()</script>',
    '새 탭 링크': '<a id=lnk target=_blank href="' + base + '/track-blank">y</a><script>document.getElementById("lnk").click()</script>',
    '위쪽 주소 바꾸기': '<script>try{top.location.href="' + base + '/track-top"}catch(e){}try{parent.location.href="' + base + '/track-parent"}catch(e){}</script>',
    '바깥 주소 링크': '<a id=lnk href="https://evil.test/z">y</a><script>document.getElementById("lnk").click()</script>'
  };
  for (const k of Object.keys(navs)) {
    hits = []; outside.length = 0; const pagesBefore = context.pages().length;
    await show('이동.html', navs[k]); await page.click('.t-html .fc-toggle'); await page.waitForTimeout(1200);
    ok(hits.length === 0 && outside.length === 0, k + ': 바깥으로 나가는 요청이 없다 ' + JSON.stringify(hits.concat(outside)));
    ok(context.pages().length === pagesBefore && page.url() === base + '/', k + ': 새 창이나 최상위 이동이 없다');
    await page.click('.t-html .fc-toggle');
  }

  // ---- 3. 무한 반복도 바깥 페이지는 산다 ----
  await show('멈춤.html', '<script>document.title="x";var t=Date.now();while(Date.now()-t<3000){}</script><p id=p>ok</p>');
  await page.click('.t-html .fc-toggle');
  ok(await page.evaluate(() => 1 + 1) === 2, '무한 반복 문서를 열어도 바깥 페이지가 응답한다');
  await page.click('.t-html .fc-toggle'); ok(await page.locator('.t-html iframe').count() === 0, '접으면 멈춘 문서도 치워진다');

  // ---- 4. 이름과 종류 ----
  await show('설명.md', '# 제목\n<script>window.__pwned=1</script>');
  await page.click('.t-html .fc-toggle');
  ok(await page.locator('.t-html iframe').count() === 0 && await page.evaluate(() => !window.__pwned), 'md 파일은 실행하지 않는다');
  await show('x.txt', '<script>window.__pwned=1</script>'); await page.click('.t-html .fc-toggle');
  ok(await page.locator('.t-html iframe').count() === 0 && await page.evaluate(() => !window.__pwned), 'txt 파일도 실행하지 않는다');
  await show('빈.html', ''); await page.click('.t-html .fc-toggle');
  ok(await page.locator('.t-html iframe').count() === 0, '내용이 빈 html 은 실행하지 않는다');

  await browser.close(); srv.close();
  console.log('htmlrun-browser: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
