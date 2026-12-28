// 실행: node worker/knowledge/clip.test.mjs   (바깥에 접속하지 않는다) /clip 길: 출처, 로그인, 한도, 주소 검사, robots, 바이트 그대로 넘기기
import assert from 'node:assert';
import { clipApi, NOTEPIA_ORIGIN } from './clip.js';
import worker from './worker.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const euckr = new Uint8Array([0x3c, 0x70, 0x3e, 0xb0, 0xa1, 0x3c, 0x2f, 0x70, 0x3e]);   // <p>가</p>
const html = (b, h = {}) => () => new Response(b, { headers: { 'content-type': 'text/html; charset=euc-kr', ...h } });
const pages = {
  'https://good.example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /secret'),
  'https://good.example.com/a': html(euckr), 'https://good.example.com/secret': html('x'),
  'https://good.example.com/moved': () => new Response(null, { status: 302, headers: { location: '/a' } }),
  'https://good.example.com/in': () => new Response(null, { status: 302, headers: { location: 'https://private.example.com/a' } }),
  'https://good.example.com/feed': () => new Response('{}', { headers: { 'content-type': 'application/json' } }),
  'https://good.example.com/member': () => new Response('no', { status: 403 }),
  'https://good.example.com/big': html(new Uint8Array(3_500_000).fill(97))
};
const seen = [], fake = async (u) => { seen.push(String(u)); if (!pages[u]) throw new Error('no ' + u); return pages[u](); };
const deps = (uid) => ({ fetch: fake, resolve: async (h) => (h === 'private.example.com' ? ['10.0.0.5'] : ['93.184.216.34']), authUser: async () => uid });
const req = (url, o = {}) => new Request('https://w.test/clip', { method: o.method || 'POST', headers: { origin: o.origin || NOTEPIA_ORIGIN, 'content-type': 'application/json' }, body: o.method ? undefined : JSON.stringify({ url }) });
let k = 0; const env = { SUPABASE_URL: 'https://x.supabase.co' };
const call = (url, o = {}) => clipApi(req(url, o), { ...env, ...o.env }, deps(o.uid === undefined ? 'u' + k++ : o.uid));
const why = async (...a) => { const r = await call(...a); return [r.status, (await r.json()).error]; };

let r = await call('http://good.example.com/a#part');
eq(r.status, 200); eq(new Uint8Array(await r.arrayBuffer()), euckr, '글자 모양을 바꾸지 않는다'); eq(r.headers.get('x-page-type'), 'text/html; charset=euc-kr'); eq(r.headers.get('x-page-url'), 'https://good.example.com/a', 'http 는 https 로, # 뒤는 뗀다');
eq(r.headers.get('content-type'), 'application/octet-stream', '여기서 남의 HTML 이 열리지 않는다'); eq(r.headers.get('access-control-allow-origin'), NOTEPIA_ORIGIN);
eq((await call('https://good.example.com/moved')).headers.get('x-page-url'), 'https://good.example.com/a', '이동한 주소');
eq((await (await call('https://good.example.com/big')).arrayBuffer()).byteLength, 3_000_000, '큰 페이지는 앞부분만');
eq(await why('https://good.example.com/secret'), [422, 'robots']); eq(await why('https://good.example.com/in'), [422, 'blocked'], '사설 주소로 이동');
eq(await why('https://good.example.com/feed'), [422, 'type']); eq(await why('https://good.example.com/member'), [422, 'denied']);
for (const u of ['https://127.0.0.1/', 'https://localhost/', 'file:///etc/passwd', '', null]) eq(await why(u), [422, 'blocked'], String(u));
ok(!seen.some((u) => /private\.example\.com\/|secret$/.test(u)), '거절한 주소는 요청도 안 보낸다');
eq(await why('https://good.example.com/a', { uid: null }), [401, 'login']); eq(await why('https://good.example.com/a', { env: { CLIP: 'off' } }), [503, 'off']);
eq(await why('https://good.example.com/a', { origin: 'https://evil.example.com' }), [403, 'origin']);
let last; for (let i = 0; i < 11; i++) last = await call('https://good.example.com/a', { uid: 'same' }); eq(last.status, 429, '한 사람 분당 10번');
// worker.js 를 거치는 길: 다른 길의 출처 목록에 Notepia 가 없어도 /clip 은 열리고, 나머지는 그대로 막힌다
r = await worker.fetch(req('', { method: 'OPTIONS' }), env, {}); eq(r.status, 204); eq(r.headers.get('access-control-allow-origin'), NOTEPIA_ORIGIN);
r = await worker.fetch(req('https://good.example.com/a'), env, {}); eq(r.status, 401, '토큰이 없으면 로그인 필요');
r = await worker.fetch(new Request('https://w.test/webread', { method: 'OPTIONS', headers: { origin: NOTEPIA_ORIGIN } }), env, {}); eq(r.status, 403);
console.log('clip: ' + n + ' checks ok');
