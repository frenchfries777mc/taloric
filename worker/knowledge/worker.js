// taloric-knowledge: 질문을 받아 지식 서고(Supabase kb_chunks)에서 비슷한 조각을 찾아 돌려주는 Worker.
// 바인딩: AI (Workers AI). 변수: SUPABASE_URL, ENGINE(bge | gemma256, 기본 bge), MIN_SCORE(bge 용 0.45), MIN_SCORE_256(gemma256 용 0.80), RATE_PER_MIN(30), ALLOW_ORIGINS(선택). 비밀: SUPABASE_SERVICE_KEY.
// ENGINE 을 바꾸면 질문을 숫자로 바꾸는 모델과 DB 함수가 함께 바뀐다(bge: bge-m3 1024 + kb_match, gemma256: embeddinggemma-2 256 + kb_match256). 문제가 생기면 ENGINE 만 되돌리면 된다.
// GAME_MODE=off 로 두면 게임 도우미(아래)가 꺼진다. 기본은 켜짐.
// 하는 일은 검색뿐이다. AI 답변은 부르지 않는다(검색 결과는 어떤 모델에도 그대로 쓸 수 있는 JSON 이다).
// 공개 글(visibility = public)만 돌려주고, 서비스 키는 이 Worker 안에만 있다.
const ENGINES = {
  bge: { model: '@cf/baai/bge-m3', rpc: 'kb_match', dim: 1024 },
  gemma256: { model: '@cf/google/embeddinggemma-2', rpc: 'kb_match256', dim: 256 }
};
export const engineOf = (env) => (env && env.ENGINE === 'gemma256' ? 'gemma256' : 'bge');
const DEFAULT_ORIGINS = ['https://frenchfries777.com', 'https://www.frenchfries777.com', 'https://frenchfries777mc.github.io'];
const MAX_Q = 300, FETCH_ROWS = 40, PER_DOC = 2, TEXT_MAX = 700, LANG_TIE = 0.03;

const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? n : d; };
const hits = new Map();   // 주소 → 최근 요청 시각들 (이 Worker 인스턴스 안에서만 센다)

export function originOk(origin, env) {
  if (!origin) return false;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  const list = (env && env.ALLOW_ORIGINS ? String(env.ALLOW_ORIGINS).split(',').map((s) => s.trim()) : []).concat(DEFAULT_ORIGINS);
  return list.indexOf(origin) >= 0;
}

// 질문의 언어를 대충 안다. 같은 글의 번역본 중 이 언어 것을 먼저 보여 주려는 용도다.
export function detectLang(q) {
  if (/[가-힣]/.test(q)) return 'ko';
  if (/[぀-ヿ]/.test(q)) return 'ja';
  if (/[A-Za-z]/.test(q)) return 'en';
  return null;
}

// ── 게임 도우미 ──
// 질문이 이 사이트의 게임에 대한 것이면, 게임 규칙·공략 글이 "시작하기" 글보다 앞에 오게 순서만 조정한다.
// 점수(score)와 기준선(MIN_SCORE)은 건드리지 않는다: 어느 글이 들어오는지는 그대로고, 들어온 글의 순서만 바뀐다.
const GAME_NAMES = {
  stickseum: /stick\s?seum|스틱\s?시움/i, crownenvoy: /crown\s?envoy|크라운\s?엔보이/i, tumblecrown: /tumble\s?crown|텀블\s?크라운/i,
  vowkeep: /vow\s?keep|보우\s?킵/i, isleport: /isle\s?port|아일\s?포트/i, dummyparty: /dummy\s?party|더미\s?파티/i,
  gatecrash: /gate\s?crash|게이트\s?크래시/i, beaconfall: /beacon\s?fall|비콘\s?폴/i
};
const GAME_WORDS = /공략|전략|팁|조작|규칙|룰|모드|캐릭터|직업|보스|스킬|무기|게임|how to play|strateg|\btips?\b|controls?\b|\brules?\b|\bboss|characters?\b|\bclass(?:es)?\b|\bweapons?\b/i;
const START_WORDS = /시작|처음|입문|설치|가입|로그인|getting started|get started|how to start|install|sign ?up|log ?in/i;
const META_PAGE = /^(getting-started|release-dates|patch-history|v\d[\d-]*)$/;
const BOOST_GUIDE = 0.02, BOOST_SAME_GAME = 0.02, PENALTY_START = 0.05;

// 질문에서 게임 이름과 의도를 읽는다. 게임 질문이 아니면 null.
export function gameIntent(q) {
  const s = String(q || '');
  const games = Object.keys(GAME_NAMES).filter((k) => GAME_NAMES[k].test(s));
  if (!games.length && !GAME_WORDS.test(s)) return null;
  return { games, start: START_WORDS.test(s) };
}

// 글 하나의 순서 보정값(더하는 값). 번역본(@en 등)은 원문과 같은 값이다.
export function gameBias(docId, intent) {
  if (!intent || intent.start) return 0;   // 시작을 묻는 질문이면 아무것도 건드리지 않는다
  const m = /^wiki\/([a-z0-9]+)\/([^@]+)/.exec(String(docId));
  if (!m || !Object.prototype.hasOwnProperty.call(GAME_NAMES, m[1])) return 0;
  if (m[2] === 'getting-started') return -PENALTY_START;
  if (META_PAGE.test(m[2])) return 0;
  return BOOST_GUIDE + (intent.games.indexOf(m[1]) >= 0 ? BOOST_SAME_GAME : 0);
}

// 조각 줄들(점수순)을 게임 질문이면 보정값을 더한 순서로 다시 세운다. 점수 값은 그대로 둔다.
export function gameRerank(rows, q) {
  const intent = gameIntent(q);
  if (!intent || !Array.isArray(rows)) return rows;
  return rows.map((r, i) => ({ r, i, e: (r && typeof r.score === 'number' ? r.score : 0) + gameBias(r && r.doc_id, intent) }))
    .sort((a, b) => b.e - a.e || a.i - b.i).map((x) => x.r);
}

const baseId = (id) => String(id).replace(/@[a-z]{2,3}$/, '');
const idLang = (id) => { const m = /@([a-z]{2,3})$/.exec(id); return m ? m[1] : 'ko'; };

// kb_match 가 돌려준 줄에서 쓸 것만 고른다.
// 1) 기준선 아래 버리기(원래 점수)  2) 같은 글의 번역본은 하나만(질문 언어가 점수 차 0.03 안이면 그 언어)  3) 글당 2조각  4) 점수순 k개
export function pick(rows, o) {
  const min = o.minScore, lang = o.lang, k = o.k, intent = o.intent || null;
  const good = (rows || []).filter((r) => r && typeof r.score === 'number' && r.score >= min);
  const best = new Map();   // 번역 묶음 → 가장 높은 점수
  good.forEach((r) => { const b = baseId(r.doc_id); if (!best.has(b) || r.score > best.get(b)) best.set(b, r.score); });
  const chosen = new Map(); // 번역 묶음 → 고른 doc_id
  const eff = (r) => r.score + gameBias(r.doc_id, intent);   // 게임 질문이면 순서만 보정(기준선 검사는 위에서 원래 점수로 끝났다)
  const order = good.slice().sort((a, b) => eff(b) - eff(a));
  order.forEach((r) => {
    const b = baseId(r.doc_id), cur = chosen.get(b);
    if (!cur) { chosen.set(b, r.doc_id); return; }
    if (lang && idLang(r.doc_id) === lang && idLang(cur) !== lang && r.score >= best.get(b) - LANG_TIE) chosen.set(b, r.doc_id);
  });
  const perDoc = new Map(), out = [];
  order.forEach((r) => {
    if (chosen.get(baseId(r.doc_id)) !== r.doc_id) return;
    const n = perDoc.get(r.doc_id) || 0;
    if (n >= PER_DOC || out.length >= k) return;
    perDoc.set(r.doc_id, n + 1);
    out.push({ id: r.doc_id, title: String(r.title || ''), url: String(r.url || ''), category: String(r.category || ''), lang: String(r.lang || ''), heading: String(r.heading || ''), license: String(r.license || '').slice(0, 30), text: String(r.text || '').slice(0, TEXT_MAX), score: Math.round(r.score * 1000) / 1000 });
  });
  return out;
}

const cors = (req) => ({ 'access-control-allow-origin': req.headers.get('origin') || '', vary: 'origin', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' });
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { ...cors(req), 'content-type': 'application/json' } });

export async function embed(env, q) {
  const e = ENGINES[engineOf(env)];
  const r = e.rpc === 'kb_match256'
    ? await env.AI.run(e.model, { input: 'task: search result | query: ' + q, dimensions: e.dim })
    : await env.AI.run(e.model, { text: [q] });
  let v = r && (r.data ? r.data[0] : r.result && r.result.data && r.result.data[0]);
  if (v && !Array.isArray(v) && Array.isArray(v.embedding)) v = v.embedding;
  if (!Array.isArray(v) || v.length !== e.dim || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error('embedding shape');
  return v;
}

async function match(env, vec, count) {
  const r = await fetch(String(env.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/rpc/' + ENGINES[engineOf(env)].rpc, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ query_embedding: '[' + vec.map((x) => Math.round(x * 1e5) / 1e5).join(',') + ']', match_count: count })
  });
  if (!r.ok) throw new Error('db ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error('db shape');
  return j;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: originOk(origin, env) ? 204 : 403, headers: cors(req) });
    if (!originOk(origin, env)) return new Response(JSON.stringify({ error: 'origin' }), { status: 403, headers: { 'content-type': 'application/json' } });
    if (new URL(req.url).pathname.replace(/\/+$/, '') !== '/search') return reply(req, { error: 'not found' }, 404);
    if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);
    if (!env.AI || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return reply(req, { error: 'off' }, 503);

    const ip = req.headers.get('cf-connecting-ip') || 'x', now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
    if (recent.length >= num(env.RATE_PER_MIN, 30)) return reply(req, { error: 'rate' }, 429);
    recent.push(now); hits.set(ip, recent); if (hits.size > 2000) hits.clear();

    if (parseInt(req.headers.get('content-length') || '0', 10) > 4000) return reply(req, { error: 'big' }, 413);
    let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
    const q = b && typeof b.q === 'string' ? b.q.replace(/[\u0000-\u001f]+/g, ' ').trim() : '';
    if (!q || q.length > MAX_Q) return reply(req, { error: q ? 'big' : 'bad' }, q ? 413 : 400);
    const k = Math.min(Math.max(parseInt(b.k, 10) || 5, 1), 8);

    try {
      const rows = await match(env, await embed(env, q), FETCH_ROWS);
      const results = pick(rows, { minScore: engineOf(env) === 'gemma256' ? num(env.MIN_SCORE_256, 0.8) : num(env.MIN_SCORE, 0.45), lang: detectLang(q), k, intent: env.GAME_MODE === 'off' ? null : gameIntent(q) });
      return reply(req, { results, top: rows.length ? Math.round(rows[0].score * 1000) / 1000 : 0, model: ENGINES[engineOf(env)].model });
    } catch (e) {
      return reply(req, { error: 'search' }, 502);
    }
  }
};
