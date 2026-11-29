// 실행: node worker/knowledge/worker.test.mjs   (Workers AI 와 Supabase 는 가짜)
import assert from 'node:assert';
import w, { originOk, detectLang, pick } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const vec = Array.from({ length: 1024 }, (_, i) => (i % 7) / 10);
let aiCalls = [], dbCalls = [], dbRows = [], aiOut = { data: [vec] }, dbStatus = 200;
const env = {
  AI: { async run(model, input) { aiCalls.push({ model, input }); return aiOut; } },
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', MIN_SCORE: '0.45', RATE_PER_MIN: '5'
};
globalThis.fetch = async (url, init) => {
  dbCalls.push({ url: String(url), init });
  return dbStatus === 200 ? new Response(JSON.stringify(dbRows), { status: 200 }) : new Response('x', { status: dbStatus });
};
const O = 'https://frenchfries777.com';
const call = async (body, { origin = O, method = 'POST', path = '/search', ip = '1.1.1.1', e = env, raw } = {}) => {
  const h = { origin, 'cf-connecting-ip': ip, 'content-type': 'application/json' };
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: method === 'POST' ? (raw != null ? raw : JSON.stringify(body)) : undefined }), e);
  let j = null; try { j = await r.json(); } catch (x) { /* 본문 없음 */ }
  return { s: r.status, j, h: r.headers };
};
const row = (doc_id, score, extra) => ({ chunk_id: 1, doc_id, idx: 0, heading: '', text: '본문 ' + doc_id, title: '제목 ' + doc_id, url: 'https://frenchfries777.com/wiki/#' + doc_id, category: 'wiki', lang: (/@([a-z]+)$/.exec(doc_id) || [0, 'ko'])[1], score, ...extra });

ok(originOk('http://localhost:8000', {}), 'localhost');
ok(!originOk('https://evil.example', {}) && !originOk('', {}), '나쁜 출처');
ok(detectLang('스틱시움 어떻게 해?') === 'ko' && detectLang('how to play') === 'en' && detectLang('これは') === 'ja' && detectLang('123') === null, '언어 감지');

// pick: 기준선, 번역본 하나만, 글당 2조각, 점수순
{
  const rows = [row('wiki/a@en', 0.80), row('wiki/a', 0.79), row('wiki/a@de', 0.70), row('wiki/b', 0.60), row('wiki/b', 0.59), row('wiki/b', 0.58), row('wiki/c', 0.40)];
  const ko = pick(rows, { minScore: 0.45, lang: 'ko', k: 8 });
  ok(ko.map((r) => r.id).join() === 'wiki/a,wiki/b,wiki/b', '한국어 질문: 번역 묶음 a 는 ko 를 고르고(점수 차 0.01), b 는 2조각까지, c 는 기준선 아래: ' + ko.map((r) => r.id));
  const en = pick(rows, { minScore: 0.45, lang: 'en', k: 8 });
  ok(en[0].id === 'wiki/a@en', '영어 질문은 en 번역');
  const far = pick([row('wiki/a@en', 0.80), row('wiki/a', 0.60)], { minScore: 0.45, lang: 'ko', k: 8 });
  ok(far.length === 1 && far[0].id === 'wiki/a@en', '점수 차가 크면 질문 언어보다 점수가 높은 쪽');
  ok(pick(rows, { minScore: 0.45, lang: null, k: 1 }).length === 1, 'k 제한');
  ok(pick([], { minScore: 0.4, k: 3 }).length === 0 && pick(null, { minScore: 0.4, k: 3 }).length === 0, '빈 입력');
  ok(pick([row('wiki/x', 0.9, { text: 'a'.repeat(2000) })], { minScore: 0.4, k: 3 })[0].text.length === 700, '본문 700자까지');
}

// 요청 검사
ok((await call({ q: '안녕' }, { origin: 'https://evil.example' })).s === 403, '출처 거절');
ok((await call(null, { method: 'OPTIONS' })).s === 204, 'OPTIONS');
ok((await call({ q: 'a' }, { path: '/other' })).s === 404, '없는 경로');
ok((await call({ q: 'a' }, { method: 'GET' })).s === 405, 'GET 거절');
ok((await call({ q: '' })).s === 400 && (await call({})).s === 400 && (await call({ q: 5 })).s === 400, 'q 없음');
ok((await call(null, { raw: 'not json' })).s === 400, 'JSON 아님');
ok((await call({ q: 'x'.repeat(301) })).s === 413, '300자 초과');
ok((await call({ q: 'a' }, { e: { ...env, SUPABASE_SERVICE_KEY: '' } })).s === 503, '설정 없음');
ok(aiCalls.length === 0 && dbCalls.length === 0, '거절된 요청은 AI 도 DB 도 안 부른다');

// 정상 검색
dbRows = [row('wiki/a', 0.8), row('wiki/a@en', 0.79), row('wiki/z', 0.2)];
const good = await call({ q: '  스틱시움\n하는 법  ', k: 3 }, { ip: '2.2.2.2' });
ok(good.s === 200 && good.j.results.length === 1 && good.j.results[0].id === 'wiki/a' && good.j.top === 0.8, '정상 검색: ' + JSON.stringify(good.j));
ok(aiCalls.length === 1 && aiCalls[0].model === '@cf/baai/bge-m3' && aiCalls[0].input.text[0] === '스틱시움 하는 법', '질문 정리 후 임베딩');
ok(dbCalls[0].url === 'https://db.test/rest/v1/rpc/kb_match' && dbCalls[0].init.headers.apikey === 'sb_secret_TESTKEY', 'kb_match 호출');
const sent = JSON.parse(dbCalls[0].init.body);
ok(/^\[[-0-9.,]+\]$/.test(sent.query_embedding) && sent.match_count === 40 && !('p_include_private' in sent), '비공개 글 요청 없음');
ok(!JSON.stringify(good.j).includes('sb_secret'), '응답에 키 없음');
ok(good.h.get('access-control-allow-origin') === O && good.h.get('cache-control') === 'no-store', 'CORS');

// 실패
dbStatus = 500; ok((await call({ q: '가' }, { ip: '3.3.3.3' })).s === 502, 'DB 실패');
dbStatus = 200; aiOut = { data: [[1, 2]] }; ok((await call({ q: '가' }, { ip: '3.3.3.4' })).s === 502, '임베딩 모양 이상');
aiOut = { data: [vec] };

// 요청 수 제한 (1분 5번)
let last; for (let i = 0; i < 6; i++) last = await call({ q: '가' }, { ip: '9.9.9.9' });
ok(last.s === 429, '6번째는 429');
ok((await call({ q: '가' }, { ip: '8.8.8.8' })).s === 200, '다른 주소는 괜찮다');

// 엔진 전환: ENGINE=gemma256 이면 gemma 256 임베딩 + kb_match256 + MIN_SCORE_256
{
  const v256 = Array.from({ length: 256 }, (_, i) => (i % 5) / 10);
  const e2 = { ...env, ENGINE: 'gemma256', MIN_SCORE_256: '0.8', RATE_PER_MIN: '50' };
  aiCalls = []; dbCalls = []; aiOut = { data: [{ embedding: v256 }] };
  dbRows = [row('wiki/a', 0.83), row('wiki/b', 0.79)];
  const g = await call({ q: '스틱시움' }, { e: e2, ip: '4.4.4.4' });
  ok(g.s === 200 && g.j.results.length === 1 && g.j.results[0].id === 'wiki/a', 'gemma256: MIN_SCORE_256 0.8 로 걸러짐: ' + JSON.stringify(g.j));
  ok(g.j.model === '@cf/google/embeddinggemma-2', '응답에 모델 이름');
  ok(aiCalls[0].model === '@cf/google/embeddinggemma-2' && aiCalls[0].input.dimensions === 256 && aiCalls[0].input.input === 'task: search result | query: 스틱시움', '질문 앞에 검색용 접두어, 256차원');
  ok(dbCalls[0].url === 'https://db.test/rest/v1/rpc/kb_match256' && JSON.parse(dbCalls[0].init.body).query_embedding.split(',').length === 256, 'kb_match256 호출, 256개 숫자');
  aiOut = { data: [vec] }; ok((await call({ q: '가' }, { e: e2, ip: '4.4.4.5' })).s === 502, '1024짜리 벡터가 오면 거절');
  aiOut = { data: [v256] }; ok((await call({ q: '가' }, { e: e2, ip: '4.4.4.6' })).s === 200, '배열 모양 응답도 받는다');
  aiOut = { data: [vec] };
  const old = await call({ q: '가' }, { e: { ...env, ENGINE: 'weird', RATE_PER_MIN: '50' }, ip: '4.4.4.8' });
  ok(old.s === 200 && old.j.model === '@cf/baai/bge-m3', 'ENGINE 이 이상하면 기존 bge 로(안전한 기본값)');
}

// license 전달
{
  const e3 = { ...env, ENGINE: 'gemma256', MIN_SCORE_256: '0.5', RATE_PER_MIN: '50' };
  aiOut = { data: [{ embedding: Array.from({ length: 256 }, () => 0.1) }] };
  dbRows = [row('wikipedia/ko/9', 0.9, { license: 'CC BY-SA 4.0', url: 'https://ko.wikipedia.org/wiki/x' }), row('wiki/a', 0.8)];
  const w = await call({ q: '수학' }, { e: e3, ip: '5.5.5.5' });
  ok(w.j.results[0].license === 'CC BY-SA 4.0' && w.j.results[1].license === '', '위키백과 글은 license 를 돌려주고 허브 글은 빈 값');
}

console.log('worker/knowledge: ' + n + ' ok');
