// 실행: node worker/knowledge/wiki.test.mjs   (위키백과와 Supabase 는 가짜. 실제로 부르지 않는다)
// 위키백과 실시간 검색(/wiki): 응답 읽기, 요청 모양(User-Agent, 한 번), 캐시, 한도·끄기, 안전(허용 주소, 길이), 실패하면 none
import assert from 'node:assert';
import w from './worker.js';
import * as W from './wiki.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

eq(W.wikiTerm('  이순신 \n\t장군 <b>{x}</b> '), '이순신 장군 b x /b', '검색어 정리');
ok(W.wikiTerm('가'.repeat(500)).length === 200, '검색어 길이');
eq(W.wikiUrl('이순신 (장군)'), 'https://ko.wikipedia.org/wiki/%EC%9D%B4%EC%88%9C%EC%8B%A0_%28%EC%9E%A5%EA%B5%B0%29', '링크 주소(공백은 _, 괄호는 인코딩)');
eq(W.wikiUrl('틀:표'), 'https://ko.wikipedia.org/wiki/%ED%8B%80:%ED%91%9C', '콜론은 그대로');
const u = new URL(W.wikiRequestUrl('서울'));
ok(u.hostname === 'ko.wikipedia.org' && u.searchParams.get('generator') === 'search' && u.searchParams.get('gsrsearch') === '서울' && u.searchParams.get('explaintext') === '1', '요청은 한국어 위키백과 검색 한 번');

const PAGES = { query: { pages: [
  { title: '서울', index: 2, extract: '서울특별시는 대한민국의 수도이다. 한강을 끼고 있다.' },
  { title: '서울 지하철', index: 1, extract: '서울 지하철은 서울과 수도권을 잇는 도시철도이다.\n\n\n\n노선이 많다.' },
  { title: '빈 글', index: 3, extract: '' },
  { title: '없는 글', index: 4, missing: true, extract: '정상 글자 정상 글자 정상 글자 정상 글자' },
  { title: '넷째', index: 5, extract: '넷째 글은 충분히 길어서 읽을 수 있는 글이다.' },
  { title: '다섯째', index: 6, extract: '다섯째 글도 충분히 길어서 읽을 수 있는 글이다.' }
] } };
const R = W.parseWiki(PAGES);
eq(R.map((r) => r.title), ['서울 지하철', '서울', '넷째'], '검색 순서대로, 빈 글과 없는 글은 빼고 3개까지');
ok(R[0].license === 'CC BY-SA 4.0' && R[0].text.indexOf('\n\n\n') < 0 && /^https:\/\/ko\.wikipedia\.org\/wiki\//.test(R[0].url), '라이선스, 줄바꿈 정리, 주소');
ok(W.parseWiki(null).length === 0 && W.parseWiki({ query: {} }).length === 0, '이상한 응답');
ok(W.parseWiki({ query: { pages: [{ title: 'x', extract: '가'.repeat(5000) }] } })[0].text.length <= 1100, '요약은 1100자까지');

// ── /wiki 길 ──
const store = new Map();
const cache = { match: async (k) => { const v = store.get(k.url); return v ? new Response(v, { headers: { 'content-type': 'application/json' } }) : undefined; }, put: async (k, r) => { store.set(k.url, await r.text()); } };
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } });
const post = (body, o) => new Request('https://k.test/wiki', { method: 'POST', headers: { 'content-type': 'application/json', ...(o || {}) }, body: JSON.stringify(body) });
const fetched = [];
const okFetch = async (url, init) => { fetched.push({ url, ua: init.headers['user-agent'] }); return { ok: true, json: async () => PAGES }; };
let r = await W.wikiApi(post({ q: '서울' }), {}, { reply, fetch: okFetch, cache });
let j = await r.json();
ok(j.status === 'ok' && j.results.length === 3 && fetched.length === 1, '찾으면 ok 와 결과, 위키백과는 한 번만 부른다');
ok(/^Taloric\/1\.0 \(https:\/\/taloric\.frenchfries777\.com/.test(fetched[0].ua) && !/@/.test(fetched[0].ua), 'User-Agent 는 이름과 사이트 주소만(이메일 없음)');
r = await W.wikiApi(post({ q: '서울' }), {}, { reply, fetch: okFetch, cache });
ok((await r.json()).status === 'ok' && fetched.length === 1, '같은 검색어는 캐시(위키백과를 다시 부르지 않는다)');
r = await W.wikiApi(post({ q: '서울' }), {}, { reply, fetch: async () => { throw new Error('boom'); }, cache: null });
eq((await r.json()).status, 'none', '위키백과가 안 되면 none(화면은 평소 답으로)');
r = await W.wikiApi(post({ q: '서울' }), {}, { reply, fetch: async () => ({ ok: false, status: 429 }), cache: null });
eq((await r.json()).status, 'none', '429 도 none');
r = await W.wikiApi(post({ q: '서울' }), {}, { reply, fetch: async () => ({ ok: true, json: async () => ({ query: { pages: [] } }) }), cache: null });
eq((await r.json()).status, 'none', '결과가 없으면 none');
r = await W.wikiApi(post({ q: '' }), {}, { reply, fetch: okFetch, cache: null }); eq(r.status, 400, '빈 검색어');
r = await W.wikiApi(new Request('https://k.test/wiki', { method: 'POST', body: 'not json' }), {}, { reply, fetch: okFetch, cache: null }); eq(r.status, 400, 'JSON 이 아니면');
r = await W.wikiApi(new Request('https://k.test/wiki', { method: 'GET' }), {}, { reply, fetch: okFetch, cache: null }); eq(r.status, 405, 'POST 만');
const before = fetched.length;
r = await W.wikiApi(post({ q: '서울' }), { WIKI_MODE: 'off' }, { reply, fetch: okFetch, cache: null });
ok((await r.json()).status === 'none' && fetched.length === before, 'WIKI_MODE=off 면 부르지 않는다');

// ── Worker 길: 허용된 주소에서만, 한도 안에서 ──
const env = { SUPABASE_URL: 'https://s.test', SUPABASE_SERVICE_KEY: 'k' };
const origFetch = globalThis.fetch; let upstream = 0;
globalThis.fetch = async () => { upstream++; return { ok: true, json: async () => PAGES }; };
try {
  r = await w.fetch(new Request('https://k.test/wiki', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"q":"서울"}' }), env, {});
  ok(r.status === 403 && upstream === 0, '허용되지 않은 주소는 거절');
  r = await w.fetch(new Request('https://k.test/wiki', { method: 'POST', headers: { origin: 'https://taloric.frenchfries777.com', 'content-type': 'application/json' }, body: '{"q":"서울"}' }), env, {});
  j = await r.json();
  ok(r.status === 200 && j.status === 'ok' && j.results[0].title === '서울 지하철', 'Worker 를 거쳐도 같은 결과(AI 바인딩 없이도 된다)');
  r = await w.fetch(new Request('https://k.test/wiki', { method: 'GET', headers: { origin: 'https://taloric.frenchfries777.com' } }), env, {});
  ok(r.status !== 200 && r.status !== 500, 'GET 은 안 된다');
} finally { globalThis.fetch = origFetch; }
console.log('wiki: ' + n + ' 통과');
