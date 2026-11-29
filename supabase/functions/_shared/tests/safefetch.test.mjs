import test from 'node:test';
import assert from 'node:assert/strict';
import { safeFetch, decodeBody } from '../safefetch.js';
import { parseRobots, isAllowed, robotsCheck } from '../robots.js';

const enc = (s) => new TextEncoder().encode(s);
function resp(status, body, headers = {}) {
  return new Response(body, { status, headers });
}
const ok = () => ['93.184.216.34'];

test('이동할 때마다 다시 검사해서 내부 주소로 가는 이동을 막는다', async () => {
  const seen = [];
  const f = async (u) => { seen.push(u); return u.startsWith('https://a.example.com') ? resp(302, null, { location: 'http://169.254.169.254/x' }) : resp(200, 'secret'); };
  const r = await safeFetch('https://a.example.com/', { fetch: f, resolve: async () => ok() });
  assert.equal(r.ok, false);
  assert.match(r.reason, /blocked-url/);
  assert.equal(seen.length, 1);
});

test('이름은 평범한데 주소가 내부면 막는다 (DNS 확인)', async () => {
  const r = await safeFetch('https://evil.example.com/', { fetch: async () => resp(200, 'x'), resolve: async () => ['10.0.0.9'] });
  assert.equal(r.reason, 'blocked-url:private-address');
  const r2 = await safeFetch('https://evil.example.com/', { fetch: async () => resp(200, 'x'), resolve: async () => [] });
  assert.equal(r2.reason, 'dns');
});

test('이동은 3번까지, 상대 경로도 따라간다', async () => {
  let n = 0;
  const f = async (u) => { n++; return resp(301, null, { location: '/next' + n }); };
  const r = await safeFetch('https://a.example.com/', { fetch: f, resolve: async () => ok() });
  assert.equal(r.reason, 'redirects');
  assert.equal(n, 4);
  const f2 = async (u) => (u.endsWith('/final') ? resp(200, 'hello', { 'content-type': 'text/html' }) : resp(302, null, { location: '/final' }));
  const r2 = await safeFetch('https://a.example.com/', { fetch: f2, resolve: async () => ok() });
  assert.equal(r2.ok, true);
  assert.equal(r2.finalUrl, 'https://a.example.com/final');
});

test('크기 제한, 글자 형식만, 오류 상태', async () => {
  const big = 'x'.repeat(2000);
  const r = await safeFetch('https://a.example.com/', { fetch: async () => resp(200, big, { 'content-type': 'text/html' }), resolve: async () => ok(), maxBytes: 500 });
  assert.equal(r.ok, true); assert.equal(r.truncated, true); assert.equal(r.text.length, 500);
  const img = await safeFetch('https://a.example.com/', { fetch: async () => resp(200, 'PNG', { 'content-type': 'image/png' }), resolve: async () => ok() });
  assert.equal(img.reason, 'not-text');
  const nf = await safeFetch('https://a.example.com/', { fetch: async () => resp(404, 'no'), resolve: async () => ok() });
  assert.equal(nf.reason, 'http-404');
  const nm = await safeFetch('https://a.example.com/', { fetch: async () => resp(304, null), resolve: async () => ok() });
  assert.equal(nm.notModified, true);
  const net = await safeFetch('https://a.example.com/', { fetch: async () => { throw new Error('boom'); }, resolve: async () => ok() });
  assert.equal(net.reason, 'network');
});

test('쿠키와 로그인 정보는 보내지 않고 식별용 User-Agent를 쓴다', async () => {
  let init;
  await safeFetch('https://a.example.com/', { fetch: async (u, i) => { init = i; return resp(200, 'x', { 'content-type': 'text/plain' }); }, resolve: async () => ok() });
  assert.equal(init.credentials, 'omit');
  assert.equal(init.redirect, 'manual');
  assert.match(init.headers['user-agent'], /^TaloricWatcher\//);
  assert.equal(init.headers.cookie, undefined);
});

test('EUC-KR 페이지도 읽는다', () => {
  const bytes = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]);   // 한글
  assert.equal(decodeBody(bytes, 'text/html; charset=euc-kr'), '한글');
  assert.equal(decodeBody(enc('<meta charset="utf-8">안녕'), 'text/html'), '<meta charset="utf-8">안녕');
});

const ROBOTS = `
User-agent: *
Disallow: /private/
Allow: /private/ok
Disallow: /*.pdf$

User-agent: TaloricWatcher
Disallow: /secret
`;

test('robots.txt: 가장 긴 규칙이 이기고 우리 이름 그룹이 있으면 그것만 본다', () => {
  const star = parseRobots(ROBOTS);
  assert.equal(isAllowed(star, '/secret'), false);   // 우리 그룹
  assert.equal(isAllowed(star, '/private/x'), true);  // 우리 그룹은 /secret 만 막는다
  const g = parseRobots('User-agent: *\nDisallow: /private/\nAllow: /private/ok\nDisallow: /*.pdf$');
  assert.equal(isAllowed(g, '/private/x'), false);
  assert.equal(isAllowed(g, '/private/ok'), true);
  assert.equal(isAllowed(g, '/a/b.pdf'), false);
  assert.equal(isAllowed(g, '/a/b.pdf?x=1'), true);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow:'), '/anything'), true);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow: /'), '/anything'), false);
  assert.equal(isAllowed([], '/x'), true);
});

test('robots.txt 가져오기: 없으면 허용, 서버 오류면 거절, 막히면 거절', async () => {
  const mk = (status, body) => ({ fetch: async () => resp(status, body, { 'content-type': 'text/plain' }), resolve: async () => ok() });
  assert.deepEqual(await robotsCheck('https://a.example.com/p', mk(404, 'nf')), { allowed: true });
  assert.equal((await robotsCheck('https://a.example.com/p', mk(503, 'x'))).reason, 'robots-unavailable');
  assert.equal((await robotsCheck('https://a.example.com/p', mk(429, 'x'))).reason, 'robots-unavailable');
  assert.equal((await robotsCheck('https://a.example.com/p', mk(200, 'User-agent: *\nDisallow: /'))).reason, 'robots-disallowed');
  assert.equal((await robotsCheck('https://a.example.com/p', mk(200, 'User-agent: *\nDisallow: /x'))).allowed, true);
});
