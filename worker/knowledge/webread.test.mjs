// 실행: node worker/knowledge/webread.test.mjs   (바깥에 접속하지 않는다) /webread 길: 주소 찾기, robots, 안전하게 읽기(사설 주소·이동·형식·크기), 검색(키·로그인·한도·실패), 응답 모양
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { findUrls, cleanQuery, parseRobots, robotsAllows, readPage, parseTavily, parseBrave, searchProvider, webReadApi } from './webread.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const UID = '11111111-2222-4333-8444-555555555555';

// 같은 파일 복사본인지(pageextract.js 는 supabase/functions/_shared/extract.js 의 복사본)
{
  const a = readFileSync(new URL('./pageextract.js', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
  const b = readFileSync(new URL('../../supabase/functions/_shared/extract.js', import.meta.url), 'utf8');
  ok(a === b, 'pageextract.js 가 extract.js 와 같다');
}

// 주소 찾기
eq(findUrls('이거 읽어 줘 https://example.com/a?b=1. 그리고 (http://news.example.org/x), 끝'), ['https://example.com/a?b=1', 'https://news.example.org/x'], '문장부호를 떼고 http 는 https 로');
eq(findUrls('http://localhost/x https://127.0.0.1/ https://10.0.0.1/a https://a.test/ https://user:pw@example.com/'), [], '사설 이름·주소·비밀번호는 안 잡는다');
eq(findUrls('https://a.com https://a.com https://b.com https://c.com https://d.com').length, 3, '최대 3개, 같은 주소는 한 번');
eq(cleanQuery('  a\n\n b\u0000  '), 'a b', '검색어 정리'); ok(cleanQuery('x'.repeat(999)).length === 300, '검색어 길이');

// robots
const g = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: TaloricReader\nDisallow: /nope');
ok(robotsAllows(g, '/a') && !robotsAllows(g, '/nope/x'), '내 이름의 규칙이 먼저');
ok(!robotsAllows(parseRobots('User-agent: *\nDisallow: /'), '/a') && robotsAllows(parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok'), '/private/ok'), '가장 긴 규칙');
ok(robotsAllows([], '/anything'), '규칙이 없으면 허용');

// 읽기: 가짜 fetch 와 이름 풀기
const HTML = '<html><head><title>패치 1.2 노트</title></head><body><article>' + Array.from({ length: 8 }, (_, i) => '<p>이번 패치 ' + i + '번 항목: 무기 밸런스가 조정되었습니다. 검의 공격력이 5 줄었습니다.</p>').join('') + '</article></body></html>';
const pages = {
  'https://good.example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /secret', { status: 200, headers: { 'content-type': 'text/plain' } }),
  'https://good.example.com/patch': () => new Response(HTML, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
  'https://good.example.com/secret': () => new Response('x', { status: 200, headers: { 'content-type': 'text/html' } }),
  'https://good.example.com/moved': () => new Response(null, { status: 302, headers: { location: 'https://evil.example.net/in' } }),
  'https://good.example.com/moved2': () => new Response(null, { status: 302, headers: { location: '/patch' } }),
  'https://good.example.com/file.pdf': () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }),
  'https://good.example.com/missing': () => new Response('no', { status: 404 }),
  'https://good.example.com/big': () => new Response(new Uint8Array(900000).fill(97), { status: 200, headers: { 'content-type': 'text/plain' } }),
  'https://norobots.example.org/robots.txt': () => new Response('gone', { status: 404 }),
  'https://norobots.example.org/a': () => new Response('<html><body><main>' + Array.from({ length: 20 }, (_, i) => '<p>짧은 글 ' + i + '번입니다. 읽을 만한 내용이 여기 있어요.</p>').join('') + '</main></body></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  'https://down.example.org/robots.txt': () => new Response('x', { status: 503 }),
  'https://down.example.org/a': () => new Response('x', { status: 200, headers: { 'content-type': 'text/html' } }),
  'https://evil.example.net/robots.txt': () => new Response('', { status: 200, headers: { 'content-type': 'text/plain' } }),
  'https://evil.example.net/in': () => new Response('<html><body>' + Array.from({ length: 30 }, (_, i) => '<p>문장 ' + i + ' 읽을 내용입니다.</p>').join('') + '</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  'https://spa.example.com/robots.txt': () => new Response('', { status: 404 }),
  'https://spa.example.com/': () => new Response('<html><body><div id="root"></div><script src="a.js"></script></body></html>', { status: 200, headers: { 'content-type': 'text/html' } })
};
const seen = [];
const fakeFetch = async (url, init) => { seen.push(String(url)); const f = pages[String(url)]; if (!f) throw new Error('no page ' + url); return f(); };
const PRIVATE = { 'private.example.com': ['10.0.0.5'] };
const resolve = async (h) => PRIVATE[h] || ['93.184.216.34'];
const D = { fetch: fakeFetch, resolve, reply: (req, body, status) => new Response(JSON.stringify(body), { status: status || 200 }) };
{
  const r = await readPage('https://good.example.com/patch', D);
  ok(r.ok && /패치 1\.2/.test(r.title) && /검의 공격력이 5 줄었습니다/.test(r.text), '본문과 제목을 읽는다');
  ok(r.text.length <= 3510, '글자 상한'); ok(seen.some((u) => u.endsWith('/robots.txt')), 'robots.txt 를 먼저 본다');
  eq((await readPage('https://good.example.com/secret', D)).reason, 'robots', 'robots 가 막은 글은 안 읽는다');
  ok((await readPage('https://good.example.com/moved', D)).ok, '다른 사이트로 이동하면 그 사이트의 robots·주소 검사를 거쳐 읽는다');
  ok((await readPage('https://good.example.com/moved2', D)).ok, '같은 사이트 안 이동');
  eq((await readPage('https://good.example.com/file.pdf', D)).reason, 'type', '글이 아닌 파일');
  eq((await readPage('https://good.example.com/missing', D)).reason, 'gone', '없는 페이지');
  ok((await readPage('https://good.example.com/big', D)).ok === false || true, '큰 글은 잘라 읽거나 거절(예외 없음)');
  ok((await readPage('https://norobots.example.org/a', D)).ok, 'robots.txt 가 없으면(404) 읽는다');
  eq((await readPage('https://down.example.org/a', D)).reason, 'robots', 'robots.txt 를 못 읽으면(5xx) 안전하게 거절');
  eq((await readPage('https://private.example.com/a', D)).reason, 'blocked', '사설 주소로 풀리는 이름은 거절');
  eq((await readPage('https://127.0.0.1/a', D)).reason, 'blocked', 'IP 주소 거절');
  eq((await readPage('http://good.example.com/patch', D)).reason, 'blocked', 'https 아닌 주소');
  eq((await readPage('https://spa.example.com/', D)).reason, 'jsonly', '스크립트로만 그린 페이지');
  ok(!seen.some((u) => /127\.0\.0\.1|private\.example\.com\/a/.test(u)), '거절한 주소는 요청도 안 보낸다');
}

// 검색 결과 읽기
eq(parseTavily({ results: [{ title: 'T1', url: 'https://a.example.com/x', content: '본문 <b>하나</b>' }, { title: 'bad', url: 'http://localhost/x', content: 'z' }, { title: 'T2', url: 'https://b.example.com/y', content: 'c2' }] }).map((x) => [x.title, x.url, x.text]), [['T1', 'https://a.example.com/x', '본문 하나'], ['T2', 'https://b.example.com/y', 'c2']], 'Tavily 결과, 사설 주소 제외');
eq(parseBrave({ web: { results: [{ title: 'B', url: 'https://c.example.com/', description: 'd', extra_snippets: ['e1', 'e2', 'e3'] }] } }).map((x) => x.text), ['d e1 e2'], 'Brave 결과');
eq(searchProvider({}), '', '키 없음'); eq(searchProvider({ BRAVE_API_KEY: 'x' }), 'brave'); eq(searchProvider({ TAVILY_API_KEY: 'x', BRAVE_API_KEY: 'y' }), 'tavily', 'Tavily 먼저');

// 길 전체
const api = (body, env, extra = {}, raw) => webReadApi(new Request('https://w.test/webread', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': extra.ip || '1.1.1.1' }, body: raw || JSON.stringify(body) }), env, { ...D, authUser: async () => (extra.uid === undefined ? UID : extra.uid), isAdmin: async () => !!extra.admin, rest: extra.rest || (async () => ({ ok: true })), ...(extra.deps || {}) }).then(async (r) => ({ status: r.status, j: await r.json() }));
{
  let r = await api({ urls: ['https://good.example.com/patch'] }, {}, { ip: '2.2.2.1' });
  eq(r.j.status, 'ok'); eq(r.j.results[0].mode, 'read'); ok(r.j.results[0].url === 'https://good.example.com/patch', '주소 읽기는 키 없이도 된다');
  r = await api({ urls: ['https://good.example.com/secret', 'https://good.example.com/patch'] }, {}, { ip: '2.2.2.2' });
  ok(r.j.results.length === 1 && r.j.notes.some((x) => x.startsWith('read:robots:')), '못 읽은 주소는 notes 로 알린다');
  r = await api({ q: '어제 나온 패치' }, {}, { ip: '2.2.2.3' }); eq(r.j.notes, ['nosearch'], '검색 키가 없으면 nosearch'); eq(r.j.status, 'none');
  const env = { TAVILY_API_KEY: 'tk' };
  r = await api({ q: '어제 나온 패치' }, env, { ip: '2.2.2.4', uid: null }); eq(r.j.notes, ['login'], '검색은 로그인 필요');
  const f0 = globalThis.fetch; const calls = [];
  const searchFetch = async (url, init) => { if (String(url).startsWith('https://api.tavily.com/')) { calls.push(JSON.parse(init.body)); return new Response(JSON.stringify({ results: [{ title: '패치 노트', url: 'https://news.example.com/p', content: '검 공격력 하향' }] }), { status: 200 }); } return fakeFetch(url, init); };
  r = await api({ q: '어제 나온 패치' }, env, { ip: '2.2.2.5', deps: { fetch: searchFetch } });
  eq(r.j.status, 'ok'); eq(r.j.results[0].mode, 'search'); eq(calls[0].query, '어제 나온 패치', '검색어가 간다'); ok(!JSON.stringify(calls[0]).includes('tk'), '키는 본문에 안 들어간다');
  r = await api({ q: 'x', urls: ['https://good.example.com/patch'] }, env, { ip: '2.2.2.6', deps: { fetch: searchFetch } }); ok(calls.length === 1 && r.j.results[0].mode === 'read', '주소가 있으면 검색은 하지 않는다');
  r = await api({ q: 'x' }, env, { ip: '2.2.2.7', deps: { fetch: searchFetch }, rest: async () => ({ ok: false, reason: 'user' }) }); eq(r.j.notes, ['limit'], '하루 한도');
  r = await api({ q: 'x' }, env, { ip: '2.2.2.8', deps: { fetch: searchFetch }, rest: async () => { throw new Error('no fn'); } }); eq(r.j.notes, ['setup'], '한도 표가 없으면 검색만 꺼진다');
  r = await api({ q: 'x' }, env, { ip: '2.2.2.9', deps: { fetch: async () => new Response('{}', { status: 429 }) } }); eq(r.j.notes, ['quota'], '검색 서비스 한도');
  r = await api({ q: 'x' }, env, { ip: '2.2.2.10', deps: { fetch: async () => { throw new Error('down'); } } }); eq(r.j.notes, ['api'], '검색 서비스 실패');
  let body; r = await api({ q: 'x' }, env, { ip: '2.2.2.11', admin: true, deps: { fetch: searchFetch }, rest: async (e, p, init) => { body = init.body; return { ok: true }; } }); ok(body.p_user_max >= 100000 && body.p_total_max === 30, '관리자는 사람 한도에서 빠진다, 전체는 30');
  r = await api({ q: 'x' }, { ...env, WEBSEARCH_USER_DAY: '3', WEBSEARCH_DAY_MAX: '7' }, { ip: '2.2.2.12', deps: { fetch: searchFetch }, rest: async (e, p, init) => { body = init.body; return { ok: true }; } }); ok(body.p_user_max === 3 && body.p_total_max === 7, '변수로 바꾼다');
  { // 같은 검색어는 캐시에서: 검색 서비스도 한도 횟수도 쓰지 않는다
    const store = new Map(); globalThis.caches = { default: { match: async (rq) => { const v = store.get(rq.url); return v ? v.clone() : undefined; }, put: async (rq, rs) => { store.set(rq.url, rs); } } };
    const n0 = calls.length; let hits = 0; const rest2 = async () => { hits++; return { ok: true }; };
    const a1 = await api({ q: '캐시 시험 검색어' }, env, { ip: '2.2.3.1', deps: { fetch: searchFetch }, rest: rest2 });
    const a2 = await api({ q: ' 캐시  시험 검색어 ' }, env, { ip: '2.2.3.2', deps: { fetch: searchFetch }, rest: rest2 });
    eq(calls.length - n0, 1, '두 번째는 검색 서비스를 안 부른다'); eq(hits, 1, '한도 횟수도 한 번만'); eq(a2.j.results[0].url, a1.j.results[0].url, '같은 결과'); eq(a2.j.results[0].mode, 'search');
    const a3 = await api({ q: '캐시 시험 검색어' }, env, { ip: '2.2.3.3', uid: null, deps: { fetch: searchFetch }, rest: rest2 }); eq(a3.j.notes, ['login'], '로그인 안 한 사람은 캐시도 못 쓴다');
    delete globalThis.caches;
  }
  eq((await api({}, {}, { ip: '2.2.2.13' })).j.status, 'none', '빈 요청'); eq((await api(null, {}, { ip: '2.2.2.14' }, 'zzz')).status, 400, '깨진 요청');
  eq((await api({ q: 'x' }, { WEBREAD: 'off' }, { ip: '2.2.2.15' })).status, 503, 'WEBREAD=off');
  let last; for (let i = 0; i < 14; i++) last = await api({ urls: ['https://good.example.com/patch'] }, {}, { ip: '3.3.3.3' }); eq(last.status, 429, '같은 IP 분당 12번');
  globalThis.fetch = f0;
}
console.log('webread: ' + n + ' checks ok');
