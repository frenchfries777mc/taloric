'use strict';
// 실행: node test/ext-browser.test.js   (Playwright 크롬 필요, 바깥에 접속하지 않는다)
// 진짜 크롬에 extension/ 을 올리고(가짜 사이트 shop.test, other.test 는 내 컴퓨터로 연결) Taloric 페이지 → 다리 → 배경 → 대상 탭 전체를 시험한다.
// 확장의 표시줄은 닫힌 shadow DOM 이라 단추는 좌표로 누른다(진짜 사용자 클릭과 같은 isTrusted 이벤트).
const https = require('https'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), cp = require('child_process');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('ext-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taloric-ext-'));
cp.execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem'), '-days', '2', '-subj', '/CN=test', '-addext', 'subjectAltName=DNS:taloric.frenchfries777.com,DNS:shop.test,DNS:other.test'], { stdio: 'ignore' });
// 시험용 확장 사본: 가짜 사이트에 미리 권한을 준다(진짜 확장은 허용 창에서 크롬이 묻는다)
const extDir = path.join(tmp, 'ext'); fs.mkdirSync(extDir);
fs.readdirSync(path.join(ROOT, 'extension')).forEach((f) => fs.copyFileSync(path.join(ROOT, 'extension', f), path.join(extDir, f)));
const mf = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8')); mf.host_permissions = ['https://shop.test/*', 'https://other.test/*']; fs.writeFileSync(path.join(extDir, 'manifest.json'), JSON.stringify(mf));

const posted = [];   // 가짜 사이트가 받은 폼
const SHOP = `<!doctype html><meta charset=utf-8><title>가게</title><body>
<h1>가게 홈</h1>
<input id=q placeholder="검색어"><button id=go onclick="document.getElementById('res').textContent='결과: '+document.getElementById('q').value">검색</button>
<div id=res></div>
<a id=next href="/page2">다음 쪽</a>
<a id=out href="https://other.test:PORT/">다른 가게</a>
<form method=post action="/buy"><input name=item value=water><button id=buy type=submit>주문하기</button></form>
<form method=get action="/search"><input name=s id=s2><button id=s2go type=submit>찾기</button></form>
<input type=password id=pw placeholder="비밀번호">
<select id=sel><option>빨강</option><option>파랑</option></select>
<button id=del onclick="window.__deleted=1">삭제</button>
<button id=plain onclick="window.__plain=(window.__plain||0)+1">장바구니 담기</button>
<div style="height:2000px"></div><button id=far onclick="window.__far=1">맨 아래 단추</button></body>`;
function site(port) {
  return https.createServer({ key: fs.readFileSync(path.join(tmp, 'k.pem')), cert: fs.readFileSync(path.join(tmp, 'c.pem')) }, (q, r) => {
    const host = (q.headers.host || '').split(':')[0], u = q.url.split('?')[0];
    if (host === 'taloric.frenchfries777.com') {
      const f = path.join(ROOT, u === '/' ? 'test/ext-page.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); return r.end(fs.readFileSync(f));
    }
    if (u === '/buy' && q.method === 'POST') { posted.push('buy'); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end('<title>주문됨</title>주문됨'); }
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (u === '/page2') return r.end('<!doctype html><meta charset=utf-8><title>두번째</title><h1>두번째 쪽</h1><a href="/">홈</a>');
    if (u === '/search') return r.end('<!doctype html><meta charset=utf-8><title>검색됨</title><h1>검색 결과 쪽</h1>');
    if (host === 'other.test') return r.end('<!doctype html><meta charset=utf-8><title>다른</title><h1>다른 사이트</h1>');
    r.end(SHOP.replace('PORT', String(port)));
  });
}
(async () => {
  const srv = site(0); await new Promise((r) => srv.listen(0, r)); const port = srv.address().port;
  // 한 서버가 모든 호스트 이름을 받는다. PORT 는 다른 가게 링크용
  srv.removeAllListeners('request'); const s2 = site(port); srv.on('request', (q, r) => s2.emit('request', q, r));
  const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    headless: true, ignoreHTTPSErrors: true, channel: 'chromium',
    args: ['--headless=new', '--disable-extensions-except=' + extDir, '--load-extension=' + extDir, '--host-resolver-rules=MAP *.test 127.0.0.1, MAP taloric.frenchfries777.com 127.0.0.1', '--ignore-certificate-errors', '--no-proxy-server']
  });
  const errors = [];
  const T = 'https://taloric.frenchfries777.com:' + port + '/', SH = 'https://shop.test:' + port + '/';
  const tal = await ctx.newPage(); tal.on('pageerror', (e) => errors.push(String(e)));
  await tal.goto(T); await tal.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
  const call = (op, args) => tal.evaluate(([o, a]) => TaloricBrowse.call(o, a, 60000), [op, args]);
  const ping = await call('ping'); ok(ping.ok && ping.v === '1.0.0', '확장이 답한다'); ok(Array.isArray(ping.hosts));

  // 보이는 표시줄의 단추를 누르는 도우미: 대상 탭 화면 크기에서 좌표를 계산한다
  async function press(page, idx, count) {
    const vp = await page.evaluate(() => [innerWidth, innerHeight]);
    const barW = Math.min(560, vp[0] - 24), left = (vp[0] - barW) / 2;
    await page.mouse.click(left + 1 + 12 + idx * 104 + 48, vp[1] - 18 - 1 - 10 - 17);
  }
  const shop = async () => ctx.pages().filter((p) => /^https:\/\/shop\.test/.test(p.url()))[0];

  const allowPage = async () => { for (let i = 0; i < 100; i++) { const p = ctx.pages().filter((x) => /allow\.html/.test(x.url()))[0]; if (p) return p; await new Promise((r) => setTimeout(r, 100)); } return null; };
  // 1. 새 사이트는 허용 창에서 사용자가 눌러야 한다: 취소하면 아무것도 안 된다
  let begun = call('begin', { goal: '시험', url: SH });
  let ap = await allowPage(); ok(ap, '새 사이트는 허용 창이 먼저 뜬다');
  ok((await ap.textContent('#host')) === 'shop.test' && /시험/.test(await ap.textContent('#goal')), '허용 창이 사이트와 할 일을 보여 준다');
  await ap.click('#no');
  let b = await begun; eq([b.ok, b.err], [false, 'denied'], '취소하면 시작 안 된다');
  ok(!(await shop()), '취소하면 사이트 탭도 안 열린다');
  eq((await call('ping')).hosts, [], '허용 목록은 그대로 비어 있다');
  const noSid = await call('snap', { sid: 'x' }); eq(noSid.err, 'stopped', '시작 안 한 일은 화면을 못 읽는다');

  // 2. 허용하고 시작: 허용 창의 승인이 시작 승인을 겸한다
  begun = call('begin', { goal: '검색하기', url: SH });
  ap = await allowPage(); await ap.click('#ok');
  b = await begun; ok(b.ok && b.sid, '허용하면 시작: ' + JSON.stringify(b));
  eq((await call('ping')).hosts, ['shop.test'], '허용 목록에 들어간다');
  let sp = await shop(); ok(sp, '대상 탭이 열렸다');
  const sid = b.sid;
  let sn = await call('snap', { sid }); ok(sn.ok, '화면 읽기'); const els = sn.snap.els;
  const find = (k, t) => els.filter((e) => e.k === k && e.t.indexOf(t) >= 0)[0];
  ok(find('text', '검색어') && find('button', '검색') && find('link', '다음') && find('secret', '비밀번호'), '요소를 읽는다: ' + JSON.stringify(els.map((e) => e.k + ':' + e.t)));
  ok(find('link', '다른 가게').h.indexOf('other.test') === 0, '다른 사이트 링크는 주소를 보여 준다');
  let r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'type', n: find('text', '검색어').n, text: '생수' }, say: '검색어 입력' });
  ok(r.ok, '입력: ' + JSON.stringify(r)); eq(await sp.inputValue('#q'), '생수');
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: find('button', '검색').n }, say: '검색 누르기' });
  ok(r.ok, '클릭'); eq(await sp.textContent('#res'), '결과: 생수');
  // 같은 화면 번호로 또 하면 낡은 화면
  sn = await call('snap', { sid });
  r = await call('act', { sid, sn: sn.snap.sn - 1, a: { do: 'click', n: 0 } }); eq(r.err, 'stale', '낡은 화면 번호는 거절');

  // 3. 비밀 칸은 입력 거절
  sn = await call('snap', { sid }); const pw = sn.snap.els.filter((e) => e.k === 'secret')[0];
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'type', n: pw.n, text: '비번123' } }); eq([r.ok, r.err], [false, 'secret'], '비밀번호 칸에는 쓰지 않는다');
  eq(await sp.inputValue('#pw'), '', '값이 비어 있다');

  // 4. 위험한 동작(삭제 단추)은 승인이 있어야: 건너뛰기, 그다음 허용
  sn = await call('snap', { sid }); const del = sn.snap.els.filter((e) => e.t === '삭제')[0];
  let pr = call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: del.n }, say: '삭제 누르기' });
  await new Promise((r2) => setTimeout(r2, 1500)); ok(!(await sp.evaluate(() => window.__deleted)), '승인 전에는 누르지 않았다');
  await press(sp, 1);   // 건너뛰기
  r = await pr; eq([r.ok, r.err], [false, 'skipped']); ok(!(await sp.evaluate(() => window.__deleted)), '건너뛰면 안 눌린다');
  sn = await call('snap', { sid });
  pr = call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: sn.snap.els.filter((e) => e.t === '삭제')[0].n }, say: '삭제' });
  await new Promise((r2) => setTimeout(r2, 1500)); await press(sp, 0);   // 허용
  r = await pr; ok(r.ok, '허용하면 눌린다'); ok(await sp.evaluate(() => window.__deleted === 1));

  // 5. AI 가 위험하지 않다고 해도 POST 양식 보내기는 승인 필요, AI 가 위험하다고 하면 일반 단추도 승인 필요
  sn = await call('snap', { sid });
  pr = call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: sn.snap.els.filter((e) => e.t === '주문하기')[0].n }, say: '주문' });
  await new Promise((r2) => setTimeout(r2, 1500)); eq(posted.length, 0, '주문은 승인 전에 안 나간다'); await press(sp, 1);
  r = await pr; eq(r.err, 'skipped'); eq(posted.length, 0);
  sn = await call('snap', { sid });
  pr = call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: sn.snap.els.filter((e) => e.t === '장바구니 담기')[0].n }, say: '담기', risk: true });
  await new Promise((r2) => setTimeout(r2, 1500)); eq(await sp.evaluate(() => window.__plain || 0), 0, 'AI 가 위험이라 하면 승인 전엔 안 눌린다'); await press(sp, 1);
  r = await pr; eq(r.err, 'skipped');
  sn = await call('snap', { sid });
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: sn.snap.els.filter((e) => e.t === '장바구니 담기')[0].n }, say: '담기' });
  ok(r.ok && (await sp.evaluate(() => window.__plain)) === 1, '위험하지 않은 단추는 승인 없이 한 단계씩');

  // 6. 선택칸 고르기
  sn = await call('snap', { sid });
  const sel = sn.snap.els.filter((e) => e.k === 'select')[0];
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'type', n: sel.n, text: '파랑' } }); ok(r.ok); eq(await sp.inputValue('#sel'), '파랑', '선택칸 고르기');

  // 7. 스크롤과 화면 밖 단추
  sn = await call('snap', { sid });
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'scroll', dir: 'bottom' }, say: '아래로' }); ok(r.ok && r.y > 500, '스크롤: ' + JSON.stringify(r));
  sn = await call('snap', { sid }); const far = sn.snap.els.filter((e) => e.t === '맨 아래 단추')[0]; ok(far && !far.off, '스크롤하면 보인다');
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: far.n }, say: '누르기' }); ok(r.ok && await sp.evaluate(() => window.__far === 1));

  // 8. 같은 사이트 안 이동(링크 클릭)과 다시 읽기
  await call('act', { sid, sn: (await call('snap', { sid })).snap.sn, a: { do: 'scroll', dir: 'top' } });
  sn = await call('snap', { sid });
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: sn.snap.els.filter((e) => e.k === 'link' && e.t === '다음 쪽')[0].n }, say: '다음 쪽으로' });
  ok(r.ok && /두번째/.test(r.title), '링크로 이동한 뒤 제목을 알려 준다: ' + JSON.stringify(r));
  sn = await call('snap', { sid }); ok(/두번째 쪽/.test(sn.snap.text), '이동한 화면을 다시 읽는다');
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'back' }, say: '뒤로' }); ok(r.ok && /가게/.test(r.title), '뒤로 가기: ' + JSON.stringify(r));

  // 8b. 입력칸에서 Enter: GET 양식은 승인 없이 제출되고, 검색 결과 쪽으로 간다
  sn = await call('snap', { sid });
  const sf = sn.snap.els.filter((e) => e.k === 'text' && e.n !== 0).filter((e) => !e.v && e.t !== '검색어')[0] || sn.snap.els.filter((e) => e.k === 'text')[1];
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'type', n: sf.n, text: '물' } }); ok(r.ok, 'sf 입력: ' + JSON.stringify(r) + JSON.stringify(sn.snap.els));
  sn = await call('snap', { sid });
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'key', key: 'Enter', n: sn.snap.els.filter((e) => e.k === 'text' && e.v === '물')[0].n }, say: '검색 실행' });
  ok(r.ok && /검색됨/.test(r.title), 'GET 양식 Enter 는 승인 없이 간다: ' + JSON.stringify(r));
  r = await call('act', { sid, sn: 0, a: { do: 'goto', url: SH }, say: '가게 홈으로' }); ok(r.ok && /가게/.test(r.title), '허용한 사이트 주소로 이동: ' + JSON.stringify(r));

  // 9. 허용하지 않은 주소로 goto 거절, 링크로 넘어가면 멈춤
  r = await call('act', { sid, sn: 0, a: { do: 'goto', url: 'https://evil.test:' + port + '/' } }); eq([r.ok, r.err], [false, 'not_allowed'], '허용 밖 goto 거절');
  sn = await call('snap', { sid });
  r = await call('act', { sid, sn: sn.snap.sn, a: { do: 'click', n: sn.snap.els.filter((e) => e.t === '다른 가게')[0].n }, say: '다른 가게로' });
  eq([r.ok, r.err, r.host], [false, 'left_site', 'other.test'], '허용하지 않은 사이트로 넘어가면 멈춘다');
  const after = await call('snap', { sid }); eq(after.err, 'stopped', '멈춘 일은 더 못 읽는다');

  // 10. 가운데에서 사용자가 중단(Esc)
  await sp.goto(SH); begun = call('begin', { goal: '중단 시험' }); await new Promise((r2) => setTimeout(r2, 2000));
  await ctxActivate(sp); await press(sp, 0); b = await begun; ok(b.ok, '현재 탭으로 시작(url 없이): ' + JSON.stringify(b));
  await sp.bringToFront(); await sp.keyboard.press('Escape'); await new Promise((r2) => setTimeout(r2, 600));
  sn = await call('snap', { sid: b.sid }); eq(sn.err, 'stopped', 'Esc 로 중단하면 끝난다');
  async function ctxActivate(p) { await p.bringToFront(); }

  // 11. 페이지가 낸 가짜 승인 클릭(합성 이벤트)은 안 먹는다
  await sp.goto(SH); begun = call('begin', { goal: '가짜 클릭 시험' }); await new Promise((r2) => setTimeout(r2, 2000));
  await sp.evaluate(() => { [document.documentElement.lastElementChild, document.body, document.documentElement].forEach((e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: innerWidth / 2 - 200, clientY: innerHeight - 45 }))); });
  await new Promise((r2) => setTimeout(r2, 500)); await sp.keyboard.press('Escape');   // Esc 는 중단이 아니라(아직 시작 전) 무시돼야 한다
  const still = await Promise.race([begun.then(() => 'done'), new Promise((r2) => setTimeout(() => r2('waiting'), 1500))]);
  if (still !== 'waiting') console.log('BEGIN11', JSON.stringify(await begun));
  eq(still, 'waiting', '합성 클릭과 Esc 로는 시작 승인이 안 된다');
  await press(sp, 1); b = await begun; eq(b.err, 'denied');

  eq(errors, [], '페이지 오류 없음: ' + errors.join('|'));
  await ctx.close(); srv.close();
  console.log('ext-browser.test.js: ' + n + ' 검사 통과');
})().catch((e) => { console.error(e); process.exit(1); });
