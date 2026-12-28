// 실행: node worker/knowledge/worker.test.mjs   (Workers AI 와 Supabase 는 가짜)
import assert from 'node:assert';
import { liveIntent, parseNotes, keywords, pickNotes, liveNotes } from './live.js';
import w, { withGameNames, originOk, detectLang, pick, helpIntent, gameIntent, gameBias, gameRerank, addRevs, jwtIat, cleanOracleRows } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const vec = Array.from({ length: 1024 }, (_, i) => (i % 7) / 10);
let aiCalls = [], dbCalls = [], dbRows = [], aiOut = { data: [vec] }, dbStatus = 200;
const env = {
  AI: { async run(model, input) { aiCalls.push({ model, input }); return aiOut; } },
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', MIN_SCORE: '0.45', RATE_PER_MIN: '5'
};
globalThis.fetch = async (url, init) => {
  if (/\/rest\/v1\/kb_docs\?select=id,category,title/.test(String(url))) return new Response('[]', { status: 200 });   // 제목 글자로 찾기(titlesearch.js)는 따로 시험한다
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

ok(originOk('https://taloric.frenchfries777.com', {}) && originOk('https://tlrc.frenchfries777.com', {}) && !originOk('https://x.frenchfries777.com', {}), '서브도메인 taloric, tlrc');
ok(originOk('http://localhost:8000', {}), 'localhost');
ok(!originOk('https://evil.example', {}) && !originOk('', {}), '나쁜 출처');
ok(detectLang('스틱세움 어떻게 해?') === 'ko' && detectLang('how to play') === 'en' && detectLang('これは') === 'ja' && detectLang('123') === null, '언어 감지');

// pick: 기준선, 번역본 하나만, 글당 3조각, 점수순
{
  const rows = [row('wiki/a@en', 0.80), row('wiki/a', 0.79), row('wiki/a@de', 0.70), row('wiki/b', 0.60), row('wiki/b', 0.59), row('wiki/b', 0.58), row('wiki/c', 0.40)];
  const ko = pick(rows, { minScore: 0.45, lang: 'ko', k: 8 });
  ok(ko.map((r) => r.id).join() === 'wiki/a,wiki/b,wiki/b,wiki/b', '한국어 질문: 번역 묶음 a 는 ko 를 고르고(점수 차 0.01), b 는 3조각까지, c 는 기준선 아래: ' + ko.map((r) => r.id));
  // 기준선을 넘은 글의 다른 조각은 0.1 낮은 점수까지 받고, 기준선을 못 넘은 글의 조각은 그대로 버린다(낱말 하나 질문의 한 문장 답 고침)
  const sib = pick([row('wiki/n', 0.82), row('wiki/n', 0.75), row('wiki/n', 0.60), row('wiki/z', 0.75)], { minScore: 0.8, lang: 'ko', k: 8 });
  ok(sib.map((r) => r.id).join() === 'wiki/n,wiki/n', '기준선을 넘은 글의 다른 조각은 받고 넘지 못한 글은 버림: ' + sib.map((r) => r.id));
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

// 한글 게임 이름만 쓴 질문은 영어 이름을 덧붙여 찾는다(자료가 영어 이름이라서)
ok(withGameNames('비콘폴 봄') === '비콘폴 봄 Beaconfall' && withGameNames('Beaconfall게임의 봄') === 'Beaconfall게임의 봄' && withGameNames('beacon fall 봄') === 'beacon fall 봄', '비콘폴 → Beaconfall, 영어로 이미 말했으면 그대로');
ok(withGameNames('박스타운 상점') === '박스타운 상점 Boxtown' && withGameNames('아일포트와 세움아레나 비교') === '아일포트와 세움아레나 비교 Isleport Seumarena' && withGameNames('비콘스크립트 문법') === '비콘스크립트 문법 BeaconScript', '다른 자체 게임도 같음(비콘스크립트는 비콘폴로 안 섞임)');
ok(withGameNames('스틱세움 공략') === '스틱세움 공략 Stickseum' && withGameNames('스틱시움 공략') === '스틱시움 공략 Stickseum' && withGameNames('세움아레나 캐릭터') === '세움아레나 캐릭터 Seumarena' && withGameNames('세움 아레나 캐릭터').endsWith('Seumarena'), '스틱세움·세움아레나(바른 이름)와 옛 철자 모두 같은 게임으로 알아봄');
ok(withGameNames('오늘 날씨') === '오늘 날씨' && withGameNames('') === '' && withGameNames(null) === '', '게임 이름이 없으면 그대로');
// 정상 검색
dbRows = [row('wiki/a', 0.8), row('wiki/a@en', 0.79), row('wiki/z', 0.2)];
const good = await call({ q: '  스틱세움\n하는 법  ', k: 3 }, { ip: '2.2.2.2' });
ok(good.s === 200 && good.j.results.length === 1 && good.j.results[0].id === 'wiki/a' && good.j.top === 0.8 && good.j.min === 0.45, '정상 검색(기준선 min 도 같이 돌려준다): ' + JSON.stringify(good.j));
ok(aiCalls.length === 1 && aiCalls[0].model === '@cf/baai/bge-m3' && aiCalls[0].input.text[0] === '스틱세움 하는 법 Stickseum', '질문 정리 후 임베딩(한글 게임 이름이면 영어 이름을 덧붙임)');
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
  const g = await call({ q: '스틱세움' }, { e: e2, ip: '4.4.4.4' });
  ok(g.s === 200 && g.j.results.length === 1 && g.j.results[0].id === 'wiki/a', 'gemma256: MIN_SCORE_256 0.8 로 걸러짐: ' + JSON.stringify(g.j));
  ok(g.j.model === '@cf/google/embeddinggemma-2', '응답에 모델 이름');
  ok(aiCalls[0].model === '@cf/google/embeddinggemma-2' && aiCalls[0].input.dimensions === 256 && aiCalls[0].input.input === 'task: search result | query: 스틱세움 Stickseum', '질문 앞에 검색용 접두어, 256차원');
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

// 게임 도우미: 게임 질문이면 규칙·공략 글이 "시작하기" 글보다 앞에 온다(순서만, 점수와 기준선은 그대로)
{
  const gi = gameIntent('Stickseum 랭크전 규칙이 뭐야');
  ok(gi && gi.games.join() === 'stickseum' && gi.start === false, '게임 이름과 의도 읽기');
  ok(gameIntent('스틱세움 공략').games[0] === 'stickseum' && gameIntent('crown envoy tips').games[0] === 'crownenvoy' && gameIntent('Dummy Party 규칙').games[0] === 'dummyparty', '한글 표기와 띄어쓰기');
  ok(gameIntent('공략 알려 줘').games.length === 0 && gameIntent('보스 공략') !== null, '이름 없이 게임 낱말만 있어도 게임 질문');
  ok(gameIntent('오늘 날씨 어때') === null && gameIntent('FRY DOCS 쓰는 법') === null && gameIntent('') === null, '게임 질문이 아니면 null');
  ok(gameIntent('Stickseum 시작하기').start === true && gameIntent('Gatecrash 처음 열면 어때').start === true, '시작 의도');

  const g = gameIntent('Stickseum 캐릭터 추천');
  ok(gameBias('wiki/stickseum/getting-started', g) < 0 && gameBias('wiki/stickseum/getting-started@en', g) < 0, '시작하기는 뒤로(번역본도)');
  ok(gameBias('wiki/stickseum/characters', g) > gameBias('wiki/crownenvoy/how-to-play', g) && gameBias('wiki/crownenvoy/how-to-play', g) > 0, '같은 게임 글 > 다른 게임 글 > 0');
  ok(gameBias('wiki/stickseum/patch-history', g) === 0 && gameBias('wiki/stickseum/v0-8', g) === 0 && gameBias('wiki/stickseum/release-dates', g) === 0, '패치·출시 글은 그대로');
  ok(gameBias('wiki/tools/getting-started', g) === 0 && gameBias('wiki/account/faq', g) === 0 && gameBias('wikipedia/ko/9', g) === 0 && gameBias('site/games', g) === 0 && gameBias('game/stickseum', g) === 0, '게임 위키가 아닌 글은 그대로');
  ok(gameBias('wiki/constructor/getting-started', g) === 0 && gameBias('wiki/stickseum/getting-started', null) === 0, '없는 이름·질문이 게임이 아니면 0');
  ok(gameBias('wiki/stickseum/getting-started', gameIntent('Stickseum 시작하기')) === 0, '시작을 묻는 질문이면 시작하기를 안 내린다');

  const rows = [row('wiki/stickseum/getting-started', 0.86), row('wiki/stickseum/characters', 0.84), row('wiki/tools/getting-started', 0.83), row('wiki/stickseum/second-skill', 0.80)];
  ok(gameRerank(rows, 'Stickseum 캐릭터 추천').map((r) => r.id || r.doc_id).join() === 'wiki/stickseum/characters,wiki/stickseum/second-skill,wiki/tools/getting-started,wiki/stickseum/getting-started', 'gameRerank 순서: ' + gameRerank(rows, 'Stickseum 캐릭터 추천').map((r) => r.doc_id));
  ok(gameRerank(rows, '오늘 날씨') === rows && gameRerank(rows, 'Stickseum 시작하기')[0].doc_id === 'wiki/stickseum/getting-started', '게임 질문이 아니거나 시작 질문이면 순서 그대로');

  const sorted = (q, k, extra) => pick(rows, { minScore: 0.79, lang: 'ko', k: k || 8, intent: gameIntent(q), ...extra });
  ok(sorted('Stickseum 캐릭터 추천')[0].id === 'wiki/stickseum/characters', 'pick: 규칙·공략 글이 1등');
  ok(pick(rows, { minScore: 0.79, lang: 'ko', k: 8 })[0].id === 'wiki/stickseum/getting-started', 'pick: intent 없으면 예전 순서 그대로');
  ok(sorted('Stickseum 캐릭터 추천').find((r) => r.id === 'wiki/stickseum/getting-started').score === 0.86, 'pick: 돌려주는 score 는 원래 점수');
  const low = [row('wiki/stickseum/characters', 0.785), row('wiki/stickseum/getting-started', 0.80)];
  ok(pick(low, { minScore: 0.79, lang: 'ko', k: 8, intent: gameIntent('Stickseum 캐릭터') }).map((r) => r.id).join() === 'wiki/stickseum/getting-started', '기준선은 원래 점수로: 보정으로 기준선 아래 글이 들어오지 않는다');

  // 전체 흐름: GAME_MODE=off 로 끌 수 있다
  const e4 = { ...env, ENGINE: 'gemma256', MIN_SCORE_256: '0.79', RATE_PER_MIN: '50' };
  aiOut = { data: [{ embedding: Array.from({ length: 256 }, () => 0.1) }] };
  dbRows = rows;
  const on = await call({ q: 'Stickseum 캐릭터 추천' }, { e: e4, ip: '6.6.6.1' });
  const off = await call({ q: 'Stickseum 캐릭터 추천' }, { e: { ...e4, GAME_MODE: 'off' }, ip: '6.6.6.2' });
  ok(on.j.results[0].id === 'wiki/stickseum/characters' && on.j.top === 0.86, '게임 도우미 켜짐: 순서만 바뀌고 top 은 원래 점수: ' + JSON.stringify(on.j.results.map((r) => r.id)));
  ok(off.j.results[0].id === 'wiki/stickseum/getting-started', 'GAME_MODE=off 면 예전 순서');
  aiOut = { data: [vec] };
}

// addRevs: 글의 판 지문(content_hash 앞 10자)을 붙인다. 못 가져와도 검색은 그대로.
{
  const real = globalThis.fetch; let seen = null;
  globalThis.fetch = async (url) => { seen = String(url); return new Response(JSON.stringify([{ id: 'wiki/a', content_hash: 'abcdef0123456789' }, { id: 'wiki/b', content_hash: 'zz zz' }]), { status: 200 }); };
  const out = await addRevs(env, [{ id: 'wiki/a', score: 0.9 }, { id: 'wiki/a', score: 0.8 }, { id: 'wiki/b', score: 0.7 }, { id: 'wiki/"x', score: 0.6 }]);
  ok(out[0].rev === 'abcdef0123' && out[1].rev === 'abcdef0123' && !('rev' in out[2]) && !('rev' in out[3]), 'rev 는 앞 10자, 이상한 값은 붙이지 않음');
  ok(/kb_docs\?select=id,content_hash&id=in\.\(/.test(seen) && seen.includes('%22wiki%2Fx%22') && !seen.includes('%5C') && seen.split('wiki%2Fa').length === 2, '글 id 를 중복 없이 한 번에 묻고 따옴표는 지워서 보냄: ' + seen);
  globalThis.fetch = async () => new Response('x', { status: 500 });
  const same = [{ id: 'wiki/a', score: 0.9 }];
  ok((await addRevs(env, same)) === same, 'DB 가 실패해도 결과를 그대로 돌려줌');
  ok((await addRevs(env, [])).length === 0 && (await addRevs(env, null)) === null, '빈 입력');
  globalThis.fetch = real;
}

// 기록 코치 연동(/coach/link, /coach/unlink): 두 토큰을 Supabase 가 직접 확인하고, 방금 만든 토큰만, 프로필 있는 계정만, 계정당 3개까지.
{
  const real = globalThis.fetch;
  const U = { A: '11111111-1111-4111-8111-111111111111', B: '22222222-2222-4222-8222-222222222222', C: '33333333-3333-4333-8333-333333333333' };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = (id, iat) => 'h.' + b64({ sub: id, iat }) + '.sig' + id.slice(0, 4);
  const nowS = Math.floor(Date.now() / 1000);
  const tokA = jwt(U.A, nowS - 3600), tokBfresh = jwt(U.B, nowS - 20), tokBold = jwt(U.B, nowS - 4000), tokC = jwt(U.C, nowS - 5);
  let links = [], profiles = { [U.B]: '프렌치', [U.C]: null }, writes = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url), m = (init && init.method) || 'GET';
    if (u.endsWith('/auth/v1/user')) {
      const t = (init.headers.authorization || '').replace('Bearer ', '');
      const id = [tokA, tokBfresh, tokBold, tokC].includes(t) ? ({ [tokA]: U.A, [tokBfresh]: U.B, [tokBold]: U.B, [tokC]: U.C })[t] : null;
      return id ? new Response(JSON.stringify({ id }), { status: 200 }) : new Response('{}', { status: 401 });
    }
    if (u.includes('/rest/v1/profiles')) { const id = /id=eq\.([0-9a-f-]+)/.exec(u)[1]; return new Response(JSON.stringify(profiles[id] ? [{ id, display_name: profiles[id] }] : []), { status: 200 }); }
    if (u.includes('/rest/v1/taloric_coach_links')) {
      if (m === 'GET') { const ff = /ff_uid=eq\.([0-9a-f-]+)/.exec(u)[1]; return new Response(JSON.stringify(links.filter((l) => l.ff_uid === ff).map((l) => ({ taloric_uid: l.taloric_uid }))), { status: 200 }); }
      writes.push({ m, u, body: init.body });
      if (m === 'POST') { const b = JSON.parse(init.body); links = links.filter((l) => l.taloric_uid !== b.taloric_uid).concat([b]); }
      if (m === 'DELETE') { const t = /taloric_uid=eq\.([0-9a-f-]+)/.exec(u)[1]; links = links.filter((l) => l.taloric_uid !== t); }
      return new Response(null, { status: 204 });
    }
    return new Response('[]', { status: 200 });
  };
  const co = (path, tok, body, ip) => call(body, { path, ip, origin: O, e: env, raw: JSON.stringify(body || {}) }).then((r) => r);
  const callAuth = async (path, auth, body, ip) => {
    const r = await w.fetch(new Request('https://x.test' + path, { method: 'POST', headers: { origin: O, 'cf-connecting-ip': ip, 'content-type': 'application/json', authorization: 'Bearer ' + auth }, body: JSON.stringify(body || {}) }), env);
    return { s: r.status, j: await r.json().catch(() => null) };
  };
  ok(jwtIat(tokBfresh) === nowS - 20 && jwtIat('abc') === null && jwtIat('a.b.c') === null, 'jwtIat: 값을 읽고 이상한 값은 null');
  ok((await w.fetch(new Request('https://x.test/coach/link', { method: 'POST', headers: { origin: O, 'cf-connecting-ip': '9.1.1.1' }, body: '{}' }), env)).status === 401, '로그인 없이는 연동 못 함');
  ok((await callAuth('/coach/link', tokA, { token: 'x' }, '9.1.1.2')).s === 400, '토큰 모양이 아니면 거절');
  ok((await callAuth('/coach/link', tokA, { token: tokBold }, '9.1.1.3')).j.error === 'stale', '오래된 B 토큰은 거절(방금 만든 것만)');
  ok((await callAuth('/coach/link', tokA, { token: tokA }, '9.1.1.4')).j.error === 'same', '같은 계정끼리는 연결하지 않음');
  ok((await callAuth('/coach/link', tokA, { token: tokC }, '9.1.1.5')).j.error === 'no_profile', '사이트 프로필이 없는 계정은 거절');
  ok((await callAuth('/coach/link', tokA, { token: 'bad.token.value-xxxxxxxxxxxx' }, '9.1.1.6')).s === 401, 'Supabase 가 모르는 토큰은 거절');
  ok(links.length === 0 && writes.length === 0, '거절된 요청은 아무것도 쓰지 않음');
  const done = await callAuth('/coach/link', tokA, { token: tokBfresh }, '9.1.1.7');
  ok(done.s === 200 && done.j.ok && done.j.nick === '프렌치' && links.length === 1 && links[0].taloric_uid === U.A && links[0].ff_uid === U.B, '연동 저장: ' + JSON.stringify(done));
  ok(/on_conflict=taloric_uid/.test(writes[0].u), '같은 Taloric 계정은 덮어씀');
  // 한 Frenchfries777 계정에 Taloric 계정 3개까지(이미 연결된 본인은 다시 해도 됨)
  links = [{ taloric_uid: 'a', ff_uid: U.B }, { taloric_uid: 'b', ff_uid: U.B }, { taloric_uid: 'c', ff_uid: U.B }];
  ok((await callAuth('/coach/link', tokA, { token: tokBfresh }, '9.1.1.8')).j.error === 'full', '4번째 Taloric 계정은 거절');
  links = [{ taloric_uid: U.A, ff_uid: U.B }, { taloric_uid: 'b', ff_uid: U.B }, { taloric_uid: 'c', ff_uid: U.B }];
  ok((await callAuth('/coach/link', tokA, { token: tokBfresh }, '9.1.1.9')).s === 200, '이미 연결된 본인은 3개가 차 있어도 다시 연동 가능');
  const un = await callAuth('/coach/unlink', tokA, {}, '9.1.1.10');
  ok(un.s === 200 && !links.some((l) => l.taloric_uid === U.A) && links.length === 2, '해제는 내 연결만 지움');
  ok((await w.fetch(new Request('https://x.test/coach/link', { method: 'GET', headers: { origin: O, 'cf-connecting-ip': '9.1.1.11' } }), env)).status === 405, 'GET 은 거절');
  ok((await w.fetch(new Request('https://x.test/coach/other', { method: 'POST', headers: { origin: O, 'cf-connecting-ip': '9.1.1.12', authorization: 'Bearer ' + tokA }, body: '{}' }), env)).status === 405, '없는 하위 경로');
  // 한 계정이 10분에 10번을 넘기면 막는다
  let saw429 = false; for (let i = 0; i < 12; i++) { const r = await callAuth('/coach/link', tokC, { token: tokC }, '9.2.' + i + '.1'); if (r.s === 429) saw429 = true; }
  ok(saw429, '한 계정이 10분에 10번을 넘기면 막는다');
  globalThis.fetch = real;
}

// 사용 안내(help/) 도우미: Taloric 기능 질문이면 help 글만 기준선을 0.06 낮춰 받고 앞으로 당긴다. 다른 글은 그대로.
{
  ok(helpIntent('기억 기능은 어디서 켜?') && helpIntent('API 키는 어디서 만들어?') && helpIntent('기록 코치는 어떻게 연동해?') && helpIntent('Taloric 이 뭐야') && helpIntent('프로젝트 기능은 어떻게 써?'), '기능 질문 알아보기');
  ok(!helpIntent('스틱세움 마스터 되려면?') && !helpIntent('파이썬 리스트 정렬') && !helpIntent('기억이란 무엇인가') && !helpIntent(''), '일반 질문은 아님');
  const rows = [row('wikipedia/ko/1', 0.79), row('help/personal/기억', 0.77), row('help/chat/x', 0.70), row('wikipedia/ko/2', 0.75)];
  const off = pick(rows, { minScore: 0.79, lang: 'ko', k: 5 }); ok(off.length === 1 && off[0].id === 'wikipedia/ko/1', '의도 없으면 기준선 그대로');
  const on = pick(rows, { minScore: 0.79, lang: 'ko', k: 5, help: true }); ok(on.length === 2 && on[0].id === 'help/personal/기억' && on[1].id === 'wikipedia/ko/1', 'help 글은 기준선을 낮춰 받고 앞에 온다: ' + JSON.stringify(on.map((x) => x.id)));
  ok(!on.some((x) => x.id === 'help/chat/x') && !on.some((x) => x.id === 'wikipedia/ko/2'), '낮춘 폭(0.06)보다 멀면 버리고, help 아닌 글은 낮추지 않는다');
}

// Oracle 서고: 둘 다 설정됐을 때만 함께 찾고, 늦거나 틀리면 Supabase 결과만 쓴다. 받은 글은 모양을 다시 검사한다.
{
  const good = { chunk_id: 5, doc_id: 'law/1', idx: 0, heading: '', text: '조문', title: '민법', url: 'https://www.law.go.kr/x', category: 'law', lang: 'ko', score: 0.9 };
  ok(cleanOracleRows(null, 5).length === 0 && cleanOracleRows({}, 5).length === 0, '배열이 아니면 빈 결과');
  ok(cleanOracleRows([good, { ...good, score: 5 }, { ...good, text: '' }, null, 7, { ...good, title: 3 }], 10).length === 1, '점수 범위, 빈 글, 이상한 값 거르기');
  ok(cleanOracleRows([{ ...good, text: 'a'.repeat(9000) }], 5)[0].text.length === 4000, '본문 길이 제한');
  const real = globalThis.fetch;
  const e2 = { ...env, ENGINE: 'gemma256', MIN_SCORE_256: '0.5', ORACLE_URL: 'https://oracle.test', ORACLE_TOKEN: 'tok' };
  let oracleCalls = [], oracleMode = 'ok';
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://oracle.test')) {
      oracleCalls.push({ url: String(url), init });
      if (oracleMode === 'down') throw new Error('down');
      return oracleMode === 'bad' ? new Response('x', { status: 500 }) : new Response(JSON.stringify([good]), { status: 200 });
    }
    return real(url, init);
  };
  dbRows = [row('wiki/a', 0.7)];
  aiOut = { data: [Array.from({ length: 256 }, (_, i) => (i % 7) / 10)] };
  const a = await call({ q: '민법 제1조', k: 3 }, { ip: '8.8.8.1', e: e2 });
  ok(a.s === 200 && a.j.results[0].id === 'law/1' && a.j.results.some((x) => x.id === 'wiki/a'), 'Oracle 결과가 점수순으로 섞인다: ' + JSON.stringify(a.j).slice(0, 200));
  ok(oracleCalls[0].url === 'https://oracle.test/match' && oracleCalls[0].init.headers.authorization === 'Bearer tok', 'Oracle 에 토큰을 보낸다');
  oracleMode = 'down';
  const b = await call({ q: '민법 제2조', k: 3 }, { ip: '8.8.8.2', e: e2 });
  ok(b.s === 200 && b.j.results.length === 1 && b.j.results[0].id === 'wiki/a', 'Oracle 이 꺼져도 Supabase 결과로 답한다');
  oracleMode = 'bad';
  const c = await call({ q: '민법 제3조', k: 3 }, { ip: '8.8.8.3', e: e2 });
  ok(c.s === 200 && c.j.results.length === 1, 'Oracle 오류도 무시');
  oracleCalls = [];
  await call({ q: '민법 제4조', k: 3 }, { ip: '8.8.8.4', e: { ...e2, ORACLE_TOKEN: '' } });
  await call({ q: '민법 제5조', k: 3 }, { ip: '8.8.8.5', e: { ...e2, ORACLE_URL: 'http://oracle.test' } });
  ok(oracleCalls.length === 0, '토큰이 없거나 https 가 아니면 부르지 않는다');
  globalThis.fetch = real;
}

// 실시간 패치노트: 질문하는 순간 사이트 파일을 읽어 맨 앞에 붙이고, 못 읽으면 평소 검색만 쓴다.
{
  ok(liveIntent('스틱세움 최근 패치노트 알려줘') && liveIntent('what changed in the latest update') && liveIntent('크라운 엔보이 너프됐어?') && !liveIntent('스틱세움 공략') && !liveIntent(''), '패치노트 질문 감지');
  const raw = { notes: [{ date: '2026-11-28', build: 'b12', title: '밸런스', items: ['검사 체력 -5', '마법사 스킬 쿨 +1'] }, { date: '2026-11-30', title: '신규', items: ['새 모드', 7, '  '] }, { date: '2026-10-01', title: '옛날 너프', items: ['도적 피해 감소'] }, null, { title: '' }] };
  const ns = parseNotes(raw);
  ok(ns.length === 3 && ns[0].date === '2026-11-30' && ns[0].items.length === 2 && ns[1].build === 'b12', '정리: 날짜 내림차순, 숫자·빈 줄 제거, 잘못된 항목 버림');
  ok(parseNotes(null).length === 0 && parseNotes({ notes: 'x' }).length === 0 && parseNotes([{ date: 'd', title: 't' }]).length === 1, '모양이 틀리면 빈 목록');
  const many = parseNotes({ notes: Array.from({ length: 9 }, (_, i) => ({ date: '2026-11-' + String(20 + i).padStart(2, '0'), title: i === 0 ? '도적 너프' : 't' + i, items: ['x'] })) });
  ok(pickNotes(many, []).length === 4 && pickNotes(many, ['도적']).some((n) => n.title === '도적 너프'), '최근 4개 + 낱말이 든 옛 글');
  ok(keywords('스틱세움 도적 너프 알려줘', [{ re: /스틱\s?(?:세|시)움/i }]).join() === '도적', '질문에서 찾을 낱말');
  const real = globalThis.fetch;
  let urls = [], mode = 'ok';
  const fake = async (u) => { urls.push(String(u)); if (mode === 'down') throw new Error('down'); if (mode === 'bad') return new Response('x', { status: 500 }); return new Response(JSON.stringify(String(u).includes('stickseum') ? raw : { notes: [{ date: '2026-12-01', title: '허브 개편', items: ['메뉴 변경'] }] }), { status: 200 }); };
  const named = await liveNotes({}, '스틱세움 패치노트 뭐 바뀌었어?', fake);
  ok(named.length === 1 && named[0].id === 'live/patchnotes/stickseum' && named[0].url === 'https://frenchfries777.com/patchnotes/#stickseum' && named[0].text.includes('신규') && named[0].score === 1 && urls.length === 1 && urls[0] === 'https://frenchfries777.com/games/stickseum/patchnotes.json', '게임을 말하면 그 게임 파일만 읽는다: ' + JSON.stringify(named).slice(0, 160));
  urls = [];
  const any = await liveNotes({}, '최근 업데이트 알려줘', fake);
  ok(any.length === 1 && any[0].id === 'live/patchnotes/all' && urls.length === 8, '게임을 안 밝히면 모든 게임의 최근 것을 한 항목으로');
  ok((await liveNotes({ LIVE_MODE: 'off' }, '스틱세움 패치노트', fake)).length === 0 && (await liveNotes({}, '스틱세움 공략', fake)).length === 0, '끄면, 패치노트 질문이 아니면 읽지 않는다');
  mode = 'down'; ok((await liveNotes({}, '스틱세움 패치노트', fake)).length === 0, '못 읽으면 빈 결과');
  mode = 'bad'; ok((await liveNotes({}, '스틱세움 패치노트', fake)).length === 0, '오류 응답도 빈 결과');
  // /search 통합: 맨 앞에 붙고, 일반 검색 결과는 그대로 뒤에 온다
  mode = 'ok'; urls = [];
  globalThis.fetch = async (u, init) => (String(u).startsWith('https://frenchfries777.com/') ? fake(u) : real(u, init));
  dbRows = [row('wiki/stickseum/x', 0.9)]; aiOut = { data: [vec] };
  const sr = await call({ q: '스틱세움 패치노트', k: 3 }, { ip: '9.9.9.1' });
  ok(sr.s === 200 && sr.j.results[0].id === 'live/patchnotes/stickseum' && sr.j.results.some((x) => x.id === 'wiki/stickseum/x'), '/search 맨 앞에 실시간 패치노트: ' + JSON.stringify(sr.j.results.map((x) => x.id)));
  globalThis.fetch = real;
}

console.log('worker/knowledge: ' + n + ' ok');

// 검색 범위 고르기(작은 AI): 자료가 필요 없으면 찾지 않고, 늦거나 이상하면 전체 검색
{
  const { parseScope, routeScope, scopeCats } = await import('./worker.js');
  ok(parseScope('none') === 'none' && parseScope('  Site.') === 'site' && parseScope('code\n') === 'code' && parseScope('general') === 'general', '범위 낱말 읽기');
  ok(parseScope('') === 'all' && parseScope('글쎄요') === 'all' && parseScope(null) === 'all' && parseScope('nonetheless') === 'all', '이상한 답은 all');
  const v256 = Array.from({ length: 256 }, (_, i) => (i % 5) / 10);
  let pick = 'none', delay = 0, calls = [];
  const mk = (extra) => ({
    ...env, ENGINE: 'gemma256', MIN_SCORE_256: '0.5', RATE_PER_MIN: '500', ROUTE_MODE: 'on', ...extra,
    AI: { async run(model, input) { calls.push(model); if (model.includes('granite')) { if (delay) await new Promise((r) => setTimeout(r, delay)); if (pick === 'boom') throw new Error('x'); return { response: pick }; } return { data: [{ embedding: v256 }] }; } }
  });
  const n0 = () => dbCalls.filter((c) => /rpc\/kb_match/.test(c.url)).length;
  // none: 데이터베이스 검색을 안 부르고 빈 결과
  dbCalls = []; calls = []; pick = 'none';
  const hi = await call({ q: '안녕 반가워 오늘 뭐 해' }, { e: mk(), ip: '7.0.0.1' });
  ok(hi.s === 200 && hi.j.results.length === 0 && hi.j.scope === 'none' && n0() === 0, 'none 이면 검색을 안 부른다: ' + JSON.stringify(hi.j));
  ok(hi.j.ms && typeof hi.j.ms.total === 'number' && 'embed' in hi.j.ms && 'route' in hi.j.ms, '단계별 시간 필드');
  // 질문마다 한 번만 묻는다(같은 질문은 캐시)
  calls = []; await call({ q: '안녕 반가워 오늘 뭐 해' }, { e: mk(), ip: '7.0.0.1' });
  ok(!calls.some((m) => m.includes('granite')), '같은 질문은 범위를 다시 안 묻는다');
  // none 이어도 기억은 붙인다(기억을 켠 사용자)
  // 사이트 말투면 none 이어도 전체로
  dbCalls = []; dbRows = [row('wiki/a', 0.9)]; pick = 'none';
  const g = await call({ q: '스틱세움 공략 알려줘' }, { e: mk(), ip: '7.0.0.2' });
  ok(g.j.scope === 'all' && n0() === 1 && g.j.results.length === 1, '게임 질문은 none 을 믿지 않고 전체 검색: ' + g.j.scope);
  // 이상한 답, 오류, 늦음 → all
  dbCalls = []; pick = '???';
  ok((await call({ q: '고구려 건국 시기' }, { e: mk(), ip: '7.0.0.3' })).j.scope === 'all', '이상한 답은 전체');
  pick = 'boom'; ok((await call({ q: '조선 건국 시기' }, { e: mk(), ip: '7.0.0.4' })).j.scope === 'all', '오류는 전체');
  pick = 'none'; delay = 300;
  const late = await call({ q: '신라 건국 시기' }, { e: mk({ ROUTE_MS: '50' }), ip: '7.0.0.5' });
  ok(late.j.scope === 'all' && late.j.results.length === 1, '늦으면 전체 검색: ' + late.j.scope);
  delay = 0;
  ok(await routeScope({ ...env, ROUTE_MODE: 'off' }, '안녕') === 'all' && await routeScope(mk({ ROUTE_MODE: undefined }), '안녕') === 'all', 'ROUTE_MODE 기본은 꺼짐');
  // 주제 좁히기는 SEARCH_SCOPE=on 일 때만, 함수가 없으면 전체 검색으로 이어진다
  ok(scopeCats(mk(), 'code') === null && JSON.stringify(scopeCats(mk({ SEARCH_SCOPE: 'on' }), 'code')) === '["code"]' && scopeCats(mk({ SEARCH_SCOPE: 'on' }), 'all') === null && scopeCats({ ...env, SEARCH_SCOPE: 'on' }, 'code') === null, '범위 → 분류');
  dbCalls = []; pick = 'code'; dbRows = [row('code/x', 0.9)];
  const sc = await call({ q: 'useEffect 의존성 배열이 뭐야' }, { e: mk({ SEARCH_SCOPE: 'on' }), ip: '7.0.0.6' });
  const urls = dbCalls.map((c) => c.url.split('/rpc/')[1]);
  ok(sc.j.scope === 'code' && urls[0] === 'kb_match256s' && JSON.parse(dbCalls[0].init.body).p_categories[0] === 'code', '좁힌 검색 함수 호출: ' + urls);
  // 코드 리뷰: 화면이 scope:'code' 를 보내면 범위 고르는 AI 를 부르지 않고 코딩 묶음으로 찾는다(다른 값은 무시)
  dbCalls = []; calls = []; pick = 'site'; dbRows = [row('code/y', 0.9)];
  const cr = await call({ q: 'fetch response ok status', scope: 'code' }, { e: mk({ SEARCH_SCOPE: 'on' }), ip: '7.0.0.7' });
  ok(cr.j.scope === 'code' && !calls.some((m) => m.includes('granite')) && JSON.parse(dbCalls[0].init.body).p_categories[0] === 'code', '요청이 scope code 를 주면 AI 범위 고르기 없이 코딩 묶음');
  ok((await call({ q: 'fetch response ok status', scope: 'site' }, { e: mk({ SEARCH_SCOPE: 'on' }), ip: '7.0.0.8' })).j.scope === 'site', 'code 아닌 값은 평소대로 AI 가 고른다');
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (/kb_docs\?select=id,category,title/.test(String(url))) return new Response('[]', { status: 200 }); dbCalls.push({ url: String(url), init }); return String(url).includes('kb_match256s') ? new Response('nope', { status: 404 }) : new Response(JSON.stringify(dbRows), { status: 200 }); };
  dbCalls = []; pick = 'code';
  const fb = await call({ q: 'useEffect cleanup 함수는 언제 돌아' }, { e: mk({ SEARCH_SCOPE: 'on' }), ip: '7.0.0.7' });
  ok(fb.s === 200 && fb.j.results.length === 1 && dbCalls.map((c) => c.url.split('/rpc/')[1]).slice(0, 2).join() === 'kb_match256s,kb_match256', '함수가 없으면 전체 검색으로: ' + dbCalls.map((c) => c.url));
  globalThis.fetch = real;
}
console.log('worker/knowledge: ' + n + ' ok (범위)');
