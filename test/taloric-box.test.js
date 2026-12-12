'use strict';
// 실행: node test/taloric-box.test.js   (순수 함수는 바로, 화면은 Playwright 크롬이 있을 때만. 서버는 가짜)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const B = require(path.join(__dirname, '..', 'embed', 'taloric-box.js'));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const mem = (o) => ({ get length() { return Object.keys(o).length; }, key: (i) => Object.keys(o)[i], getItem: (k) => (k in o ? o[k] : null) });
const tok = 'a'.repeat(30) + '.' + 'b'.repeat(30);
ok(B.findToken(mem({ 'sb-kebsbuvuutilitwlvxzv-auth-token': JSON.stringify({ access_token: tok, expires_at: 2000 }) }), 1000) === tok, 'Supabase 세션에서 토큰');
ok(B.findToken(mem({ 'sb-x-auth-token': JSON.stringify({ access_token: tok, expires_at: 1000 }) }), 1000) === '', '만료된 토큰은 건너뜀');
ok(B.findToken(mem({ 'sb-x-auth-token': 'not json', other: tok }), 1000) === '', '망가진 값·다른 키 무시');
ok(B.findToken(mem({ 'sb-x-auth-token': JSON.stringify({ currentSession: { access_token: tok } }) }), 1000) === tok, '옛 세션 모양도 읽음');

const page = B.pageInfo({ origin: 'https://games.frenchfries777.com', pathname: '/play/' }, '  스틱시움  ');
let b = B.buildBody('체력?', '스틱시움', { 체력: 12, 페이지: '내가 정함' }, page);
ok(b.q === '체력?' && b.tool === '스틱시움' && b.context.체력 === 12 && b.context.페이지 === '내가 정함' && b.context.주소 === 'https://games.frenchfries777.com/play/', '페이지가 준 값이 자동 값을 이긴다');
b = B.buildBody('가'.repeat(5000), '', '문장 정보', null);
ok(b.q.length === 4000 && b.context.정보 === '문장 정보' && !('tool' in b), '질문 4000자, 글 context');
ok(B.errText('daily_limit').indexOf('다 썼어요') >= 0 && B.errText('x').indexOf('답할 수 없어요') >= 0, '오류 글');

const SITE = (extra) => '<!doctype html><meta charset="utf-8"><title>스틱시움</title><body><p>게임</p><script src="/embed/taloric-box.js" data-api="http://localhost:1" data-tool="스틱시움" ' + (extra || '') + ' defer></script><script>window.addEventListener("DOMContentLoaded",function(){TaloricBox.setContext(function(){return {체력:12}})})</script></body>';
let chromium = null; try { chromium = require('playwright').chromium; } catch (e) { /* 크롬이 없으면 화면 시험은 건너뛴다 */ }
if (!chromium) { console.log('taloric-box.test.js: ' + n + '개 통과 (화면 시험은 Playwright 가 없어 건너뜀)'); process.exit(0); }
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/s.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(SITE()); return; }
  if (u === '/embed/taloric-box.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(fs.readFileSync(path.join(__dirname, '..', 'embed', 'taloric-box.js'))); return; }
  r.writeHead(404); r.end();
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const asks = [], errors = [];
  await ctx.route('http://localhost:1/**', (route) => {
    const u = route.request().url(), h = route.request().headers(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/usage/.test(u)) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ usage: { signedIn: true, pct: 70 } }) });
    asks.push({ auth: h.authorization || '', body: JSON.parse(route.request().postData() || '{}') });
    route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ answer: '체력은 12예요.', sources: [{ title: '요금', url: 'https://frenchfries777.com/x' }, { title: '나쁨', url: 'https://evil.com/x' }], usage: { signedIn: true, pct: 69 } }) });
  });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e)));
  await p.addInitScript((t) => { try { localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: t, expires_at: 99999999999 })); } catch (e) { /* 무시 */ } }, tok);
  await p.goto(base + '/s.html');
  const fab = p.locator('.fab'); await fab.waitFor({ timeout: 3000 });
  ok(asks.length === 0, '열기 전에는 AI 를 부르지 않는다');
  await fab.click();
  await p.locator('.hd span').filter({ hasText: '70%' }).waitFor({ timeout: 3000 });
  ok(asks.length === 0, '열어도 질문은 안 간다(남은 양만 본다)');
  await p.locator('textarea').fill('내 체력 몇이야?'); await p.locator('.row button').click();
  await p.locator('.out').filter({ hasText: '체력은 12예요.' }).waitFor({ timeout: 3000 });
  ok(asks.length === 1 && asks[0].auth === 'Bearer ' + tok, '로그인 토큰을 붙여 보낸다');
  ok(asks[0].body.tool === '스틱시움' && asks[0].body.context.체력 === 12 && asks[0].body.context.주소 === base + '/s.html' && !/\?/.test(asks[0].body.context.주소), 'context 와 페이지 정보');
  ok(await p.locator('.out a').count() === 1, '허용된 출처 링크만 보인다');
  ok((await p.locator('.hd span').innerText()) === '오늘 69% 남음', '남은 양 갱신');
  await p.evaluate(() => TaloricBox.setEnabled(false)); ok(!(await p.locator('.fab').isVisible()), '끄면 사라진다');
  ok(errors.length === 0, '오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('taloric-box.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
