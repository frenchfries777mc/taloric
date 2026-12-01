// 위키백과 실시간 검색 (/wiki). 서고에 없는 글이나 최신 내용을 그 자리에서 찾아 짧은 요약만 돌려준다. 글은 저장하지 않는다.
// 쓰는 곳: 화면의 js/wikilive.js (「위키백과에서 찾아 줘」). 한국어 위키백과(ko.wikipedia.org)만 부르고, 읽기 요청 한 번으로 끝낸다.
// 예의: 설명이 든 User-Agent(사이트 주소만), 직렬 요청 하나, 같은 검색어는 10분 캐시. 라이선스는 CC BY-SA 4.0 이라 화면이 제목과 링크를 출처로 보여 준다.
// 순수 함수(wikiTerm, parseWiki)는 시험에서 그대로 쓴다. WIKI_MODE=off 로 끈다.

const API = 'https://ko.wikipedia.org/w/api.php';
const UA = 'Taloric/1.0 (https://taloric.frenchfries777.com; knowledge lookup)';
const Q_MAX = 200, PAGES = 3, EXTRACT_CHARS = 1100, TTL = 600, TIMEOUT = 6000;

// 검색어 정리: 제어 문자와 위키 검색 연산자로 쓰이는 따옴표 묶음을 풀고 길이를 줄인다.
export function wikiTerm(q) {
  return String(q || '').replace(/[\u0000-\u001f]+/g, ' ').replace(/[<>{}\[\]|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, Q_MAX);
}

export function wikiUrl(title) {
  return 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(String(title).replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/gi, ':').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

// MediaWiki 응답(formatversion=2) → [{title, url, text, license}] (검색 순서대로, 비어 있거나 동음이의 안내뿐인 글은 뺀다)
export function parseWiki(j) {
  const pages = j && j.query && Array.isArray(j.query.pages) ? j.query.pages.slice() : [];
  pages.sort((a, b) => (a.index || 99) - (b.index || 99));
  const out = [];
  for (const p of pages) {
    const title = typeof p.title === 'string' ? p.title.slice(0, 120) : '';
    const text = typeof p.extract === 'string' ? p.extract.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, EXTRACT_CHARS) : '';
    if (!title || text.length < 20 || p.missing) continue;
    out.push({ title, url: wikiUrl(title), text, license: 'CC BY-SA 4.0', category: 'wikipedia' });
    if (out.length >= PAGES) break;
  }
  return out;
}

export function wikiRequestUrl(term) {
  const u = new URL(API);
  const set = { action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: term, gsrlimit: String(PAGES + 2), gsrnamespace: '0', prop: 'extracts', exintro: '1', explaintext: '1', exlimit: String(PAGES + 2), exchars: String(EXTRACT_CHARS), redirects: '1' };
  for (const k of Object.keys(set)) u.searchParams.set(k, set[k]);
  return u.toString();
}

async function fetchWiki(term, fetchFn) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetchFn(wikiRequestUrl(term), { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctl.signal });
    if (!res.ok) throw new Error('wiki ' + res.status);
    return parseWiki(await res.json());
  } finally { clearTimeout(timer); }
}

// POST {q} → {status:'ok', results:[…]} | {status:'none'}. deps: {reply, fetch?, cache?}
export async function wikiApi(req, env, deps) {
  const reply = deps.reply, fetchFn = deps.fetch || fetch;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);
  if (String(env.WIKI_MODE || '').toLowerCase() === 'off') return reply(req, { status: 'none' });
  if (parseInt(req.headers.get('content-length') || '0', 10) > 2000) return reply(req, { error: 'big' }, 413);
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  const term = wikiTerm(b && b.q);
  if (!term) return reply(req, { error: 'bad' }, 400);
  const cache = deps.cache !== undefined ? deps.cache : (typeof caches !== 'undefined' ? caches.default : null);
  const key = new Request('https://wiki.taloric.invalid/ko/' + encodeURIComponent(term.toLowerCase()));
  try {
    if (cache) { const hit = await cache.match(key); if (hit) return reply(req, await hit.json()); }
  } catch (e) { /* 캐시 없이 간다 */ }
  let results;
  try { results = await fetchWiki(term, fetchFn); } catch (e) { console.log(JSON.stringify({ wiki: 'fail', msg: String(e && e.message || e).slice(0, 80) })); return reply(req, { status: 'none' }); }
  const out = results.length ? { status: 'ok', results } : { status: 'none' };
  console.log(JSON.stringify({ wiki: out.status, n: results.length }));   // 검색어는 남기지 않는다
  if (cache && out.status === 'ok') {
    try { await cache.put(key, new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=' + TTL } })); } catch (e) { /* 캐시가 안 돼도 답은 간다 */ }
  }
  return reply(req, out);
}
