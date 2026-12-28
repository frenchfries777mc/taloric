// 웹 검색과 링크 읽기 (/webread): 서고에 없는 최신 내용이나 사용자가 준 주소를 그 자리에서 읽어 짧은 글로 돌려준다. 글은 저장하지 않는다.
// 쓰는 곳: 화면의 js/web.js (하이쿠가 고른 'web' 길). 변수 WEBREAD=off 로 끈다.
// - 주소 읽기: 키가 필요 없다. https 공개 이름만(urlOk, DoH 로 사설 주소 확인), 이동(redirect)마다 다시 검사, 600KB·8초, 글자 형식만,
//   robots.txt 를 지킨다(TaloricReader). 읽은 글은 3500자까지만 돌려준다.
// - 검색: 검색 API 키가 있을 때만(TAVILY_API_KEY 또는 BRAVE_API_KEY). 없으면 notes 에 nosearch 만 담아 돌려준다(주소 읽기는 그대로 된다).
//   로그인한 사람만, 사람당 하루 WEBSEARCH_USER_DAY(10)번·서비스 전체 하루 WEBSEARCH_DAY_MAX(30)번(SQL 49 taloric_websearch_hit, 없으면 검색만 꺼짐).
// - 읽은 글은 AI 에게 "읽을 데이터"로만 가고, 그 안의 지시는 화면 쪽 블록이 따르지 말라고 알린다.
import { urlOk, resolvesPublic } from './webrun.js';
import { extractPage } from './pageextract.js';

const UA = 'TaloricReader/1.0 (+https://taloric.frenchfries777.com; reads one page a user asked about, read-only)';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 600_000, TIMEOUT = 8000, HOPS = 3, PAGE_CHARS = 3500, SNIP_CHARS = 800, MAX_URLS = 3, Q_MAX = 300, MAX_BODY = 4000;
const TEXT_TYPE = /^(text\/|application\/(xhtml\+xml|xml|rss\+xml|atom\+xml|json|feed\+json|ld\+json))/i;
const hits = new Map();
const num = (v, d) => (Number.isFinite(Number(v)) && String(v ?? '') !== '' ? Number(v) : d);

// 말 속의 https 주소(http 는 https 로 올린다) 최대 3개. 끝의 문장부호는 뗀다. 순수 함수.
export function findUrls(text) {
  const out = [], re = /https?:\/\/[^\s<>"'`)\]}「」]+/gi;
  let m;
  while ((m = re.exec(String(text || ''))) && out.length < MAX_URLS) {
    const raw = m[0].replace(/[.,;:!?)\]}"'」』>]+$/g, '').replace(/^http:\/\//i, 'https://');
    const u = urlOk(raw);
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

export function cleanQuery(q) {
  return String(q || '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, Q_MAX);
}

// ---- robots.txt (supabase/functions/_shared/robots.js 의 해석 부분을 줄여 옮김) ----
export function parseRobots(text) {
  const groups = [];
  let cur = null, lastAgent = false;
  for (let line of String(text || '').split(/\r?\n/)) {
    line = line.replace(/#.*$/, '').trim();
    const i = line.indexOf(':');
    if (!line || i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), val = line.slice(i + 1).trim();
    if (key === 'user-agent') { if (!cur || !lastAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(val.toLowerCase()); lastAgent = true; }
    else if (key === 'allow' || key === 'disallow') { if (cur) cur.rules.push({ allow: key === 'allow', path: val }); lastAgent = false; }
    else lastAgent = false;
  }
  return groups;
}
function pathRe(p) {
  let end = false;
  if (p.endsWith('$')) { end = true; p = p.slice(0, -1); }
  return new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
}
export function robotsAllows(groups, path, token = 'taloricreader') {
  let best = [], bestLen = -1;
  for (const g of groups) for (const a of g.agents) {
    if (a === '*') { if (bestLen < 0) { best = [g]; bestLen = 0; } else if (bestLen === 0) best.push(g); }
    else if (a && token.includes(a)) { if (a.length > bestLen) { best = [g]; bestLen = a.length; } else if (a.length === bestLen) best.push(g); }
  }
  let ok = true, vlen = -1;
  for (const g of best) for (const r of g.rules) {
    if (!r.path || !pathRe(r.path).test(path)) continue;
    if (r.path.length > vlen || (r.path.length === vlen && r.allow)) { ok = r.allow; vlen = r.path.length; }
  }
  return ok;
}

// 한 번 가져온다(이동은 직접 따라가며 매번 검사). 돌려주는 값: {ok:true, status, finalUrl, ctype, bytes} | {ok:false, reason}
export async function fetchOnce(url, deps, o = {}) {
  const f = deps.fetch || fetch;
  let cur = url;
  for (let hop = 0; hop <= HOPS; hop++) {
    const u = urlOk(cur);
    if (!u) return { ok: false, reason: 'blocked' };
    if (!(await resolvesPublic(new URL(u).hostname, deps))) return { ok: false, reason: 'blocked' };
    if (o.check && !(await o.check(u))) return { ok: false, reason: 'robots' };   // 이동한 사이트도 그 사이트의 robots.txt 를 지킨다
    let res;
    try { res = await f(u, { method: 'GET', redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(o.timeout || TIMEOUT), headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.1', 'accept-language': 'ko,en;q=0.8' } }); }
    catch (e) { return { ok: false, reason: e && e.name === 'TimeoutError' ? 'timeout' : 'network' }; }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try { if (res.body) await res.body.cancel(); } catch (e) { /* 무시 */ }
      if (!loc) return { ok: false, reason: 'http' };
      try { cur = new URL(loc, u).href; } catch (e) { return { ok: false, reason: 'blocked' }; }
      continue;
    }
    if (res.status < 200 || res.status >= 300) { try { if (res.body) await res.body.cancel(); } catch (e) { /* 무시 */ } return { ok: false, reason: res.status === 404 || res.status === 410 ? 'gone' : res.status === 401 || res.status === 403 ? 'denied' : 'http', status: res.status }; }
    const ctype = res.headers.get('content-type') || '';
    if (!o.skipType && !TEXT_TYPE.test(ctype)) { try { if (res.body) await res.body.cancel(); } catch (e) { /* 무시 */ } return { ok: false, reason: 'type' }; }
    const chunks = []; let n = 0;
    if (res.body) {
      const rd = res.body.getReader();
      for (;;) {
        const r = await rd.read();
        if (r.done) break;
        n += r.value.length;
        if (n > (o.max || MAX_BYTES)) { chunks.push(r.value.slice(0, r.value.length - (n - (o.max || MAX_BYTES)))); try { await rd.cancel(); } catch (e) { /* 무시 */ } break; }
        chunks.push(r.value);
      }
    }
    const bytes = new Uint8Array(Math.min(n, o.max || MAX_BYTES));
    let off = 0; for (const c of chunks) { bytes.set(c, off); off += c.length; }
    return { ok: true, status: res.status, finalUrl: u, ctype, bytes };
  }
  return { ok: false, reason: 'redirects' };
}
function decode(bytes, ctype) {
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(ctype || '') || /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.slice(0, 2048)));
  try { return new TextDecoder(m ? m[1] : 'utf-8').decode(bytes); } catch (e) { return new TextDecoder('utf-8').decode(bytes); }
}

// robots.txt 확인(같은 요청 안에서 호스트별로 한 번). 없으면(404 등) 허용, 못 읽으면(5xx·연결 실패) 안전하게 거절.
export async function robotsOk(url, deps, cache) {
  const x = new URL(url);
  let ent = cache.get(x.origin);
  if (!ent) {
    const r = await fetchOnce(x.origin + '/robots.txt', deps, { max: 300_000, timeout: 5000, skipType: true });
    if (r.ok) ent = { groups: parseRobots(decode(r.bytes, r.ctype)) };
    else if (r.reason === 'gone' || r.reason === 'denied') ent = { groups: [] };   // 4xx(404·401·403)는 robots.txt 가 없는 것으로 본다(RFC 9309). 429·5xx·연결 실패는 아래에서 거절
    else ent = { err: r.reason };
    cache.set(x.origin, ent);
  }
  if (ent.err) return false;
  return robotsAllows(ent.groups, x.pathname + x.search);
}

// 주소 하나를 읽는다. {ok:true, url, title, text} | {ok:false, url, reason}
export async function readPage(url, deps, cache = new Map()) {
  const u = urlOk(url);
  if (!u) return { ok: false, url: String(url).slice(0, 200), reason: 'blocked' };
  const r = await fetchOnce(u, deps, { check: (x) => robotsOk(x, deps, cache).catch(() => false) });
  if (!r.ok) return { ok: false, url: u, reason: r.reason };
  const page = extractPage(decode(r.bytes, r.ctype), r.ctype);
  if (!page.readable) return { ok: false, url: u, reason: page.reason === 'js-only' ? 'jsonly' : 'empty' };
  let text = page.lines.join('\n');
  if (text.length > PAGE_CHARS) text = text.slice(0, PAGE_CHARS) + '…';
  return { ok: true, url: r.finalUrl, title: page.title || '', text, cut: page.lines.join('\n').length > PAGE_CHARS };
}

// ---- 검색 ----
function snippet(s) { return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SNIP_CHARS); }
export function parseTavily(j) {
  const out = [];
  for (const r of Array.isArray(j && j.results) ? j.results : []) {
    const url = urlOk(r && r.url);
    if (url && out.length < 5) out.push({ title: snippet(r.title).slice(0, 120) || url, url, text: snippet(r.content) });
  }
  return out;
}
export function parseBrave(j) {
  const out = [];
  for (const r of Array.isArray(j && j.web && j.web.results) ? j.web.results : []) {
    const url = urlOk(r && r.url);
    if (url && out.length < 5) out.push({ title: snippet(r.title).slice(0, 120) || url, url, text: snippet((r.description || '') + ' ' + (Array.isArray(r.extra_snippets) ? r.extra_snippets.slice(0, 2).join(' ') : '')) });
  }
  return out;
}
// 지금 일어나는 일을 묻는 검색어(최근 글만 찾을지 정한다)
export const freshQuery = (q) => /오늘|지금|현재|방금|최신|최근|요즘|이번\s*(?:주|달|시즌)|어제|뉴스|속보|실시간|시세|가격|환율|today|latest|news|current|now\b|price/i.test(String(q || ''));
export function searchProvider(env) { return env.TAVILY_API_KEY ? 'tavily' : env.BRAVE_API_KEY ? 'brave' : ''; }
async function searchWeb(q, env, deps) {
  const f = deps.fetch || fetch, p = searchProvider(env);
  try {
    if (p === 'tavily') {
      // 「오늘·지금·최신·뉴스」를 묻는 말은 최근 한 달 글만 찾는다(2026-12-25: 「오늘 서울 날씨」에 2018년 기사가 나왔다). 그렇게 찾은 게 없으면 기간 없이 한 번 더 찾는다.
      const ask = async (range) => {
        const res = await f('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.TAVILY_API_KEY }, body: JSON.stringify({ query: q, max_results: 5, search_depth: 'basic', include_answer: false, ...(range ? { time_range: range } : {}) }), signal: AbortSignal.timeout(9000) });
        if (!res.ok) return { err: res.status === 429 || res.status === 432 || res.status === 433 ? 'quota' : 'api' };
        return { results: parseTavily(await res.json()) };
      };
      if (freshQuery(q)) { const r = await ask('month'); if (r.err || r.results.length) return r; }
      return await ask('');
    }
    const res = await f('https://api.search.brave.com/res/v1/web/search?count=5&q=' + encodeURIComponent(q), { headers: { accept: 'application/json', 'x-subscription-token': env.BRAVE_API_KEY }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return { err: res.status === 429 ? 'quota' : 'api' };
    return { results: parseBrave(await res.json()) };
  } catch (e) { return { err: 'api' }; }
}

// 같은 검색어를 되풀이해 묻는 일이 잦아(다시 묻기, 같은 질문) 검색 결과를 몇 시간 동안 Cloudflare 캐시에 둔다. 한도 횟수와 검색 서비스 몫은 캐시에 없을 때만 쓴다. 캐시에는 공개 웹 검색 결과만 들어간다(사용자 정보 없음).
const SEARCH_CACHE_S = 6 * 3600;
function cacheKey(q) { return new Request('https://websearch-cache.taloric.internal/s?q=' + encodeURIComponent(String(q).toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200))); }
async function cacheGet(q) {
  try { if (typeof caches === 'undefined' || !caches.default) return null; const r = await caches.default.match(cacheKey(q)); const j = r ? await r.json() : null; return Array.isArray(j) && j.length ? j : null; } catch (e) { return null; }
}
async function cachePut(q, results) {
  try { if (typeof caches === 'undefined' || !caches.default || !results.length) return; await caches.default.put(cacheKey(q), new Response(JSON.stringify(results), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=' + SEARCH_CACHE_S } })); } catch (e) { /* 캐시는 덤 */ }
}

// POST /webread  { q?: 검색어, urls?: [주소…] }  →  { status:'ok', results:[{title,url,text,mode}], notes:[…] }
// notes: nosearch(검색 키 없음), login(검색은 로그인 필요), limit(오늘 검색 한도), setup(한도 표 없음), quota(검색 서비스 한도), api(검색 서비스 실패), 그리고 읽지 못한 주소마다 "read:<이유>:<주소>"
export async function webReadApi(req, env, deps) {
  const { reply, authUser, rest, isAdmin } = deps;
  if (String(env.WEBREAD || '').toLowerCase() === 'off') return reply(req, { status: 'off' }, 503);
  if (parseInt(req.headers.get('content-length') || '0', 10) > MAX_BODY) return reply(req, { error: 'big' }, 413);
  const ip = req.headers.get('cf-connecting-ip') || 'x', now = Date.now(), recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= num(env.WEBREAD_PER_MIN, 12)) return reply(req, { error: 'rate' }, 429);
  recent.push(now); hits.set(ip, recent); if (hits.size > 2000) hits.clear();
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  if (!b || typeof b !== 'object') return reply(req, { error: 'bad' }, 400);
  const q = cleanQuery(b.q), urls = (Array.isArray(b.urls) ? b.urls : []).slice(0, MAX_URLS).map((u) => urlOk(u)).filter(Boolean);
  if (!q && !urls.length) return reply(req, { status: 'none', results: [], notes: [] });
  const results = [], notes = [];
  // 주소 읽기(키 없음)
  const cache = new Map();
  const reads = await Promise.all(urls.map((u) => readPage(u, deps, cache).catch(() => ({ ok: false, url: u, reason: 'network' }))));
  for (const r of reads) {
    if (r.ok) results.push({ title: r.title || new URL(r.url).hostname, url: r.url, text: r.text, mode: 'read', cut: !!r.cut });
    else notes.push('read:' + r.reason + ':' + String(r.url).slice(0, 200));
  }
  // 검색(키·로그인·한도 필요). 주소를 읽는 말이면 검색은 하지 않는다.
  if (q && !urls.length) {
    if (!searchProvider(env)) notes.push('nosearch');
    else {
      let uid = '';
      try { uid = (await authUser(req, env)) || ''; } catch (e) { uid = ''; }
      const cached = UUID.test(uid) ? await cacheGet(q) : null;
      if (!UUID.test(uid)) notes.push('login');
      else if (cached) {
        for (const r of cached) results.push({ title: r.title, url: r.url, text: r.text, mode: 'search' });
        console.log(JSON.stringify({ webread: 'search', n: cached.length, err: '', cache: true }));
      } else {
        let hit = null;
        try {
          const admin = await isAdmin(env, uid);
          hit = await rest(env, 'rpc/taloric_websearch_hit', { method: 'POST', body: { p_user: uid, p_user_max: admin ? 100000 : Math.floor(num(env.WEBSEARCH_USER_DAY, 10)), p_total_max: Math.floor(num(env.WEBSEARCH_DAY_MAX, 30)) } });
        } catch (e) { notes.push('setup'); }
        if (hit && hit.ok === true) {
          const s = await searchWeb(q, env, deps);
          if (s.err) notes.push(s.err);
          else { for (const r of s.results) results.push({ title: r.title, url: r.url, text: r.text, mode: 'search' }); await cachePut(q, s.results); }
          console.log(JSON.stringify({ webread: 'search', n: s.results ? s.results.length : 0, err: s.err || '' }));
        } else if (hit) notes.push('limit');
      }
    }
  }
  if (urls.length) console.log(JSON.stringify({ webread: 'read', ok: reads.filter((r) => r.ok).length, n: reads.length }));
  return reply(req, { status: results.length ? 'ok' : 'none', results, notes: notes.slice(0, 8) });
}
