// 실행: node worker/knowledge/apikey.test.mjs   (Workers AI 와 Supabase 는 가짜)
// API 키: 만들기·목록·폐기(/apikeys), 키로 부르기(/v1/ask, /v1/usage), 자동 한도, 관리자, 폐기·만료 키, 해시만 저장.
import assert from 'node:assert';
import w, { newApiKey, sha256Hex, apiPerMinute, API_KEY_RE } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const vec = Array.from({ length: 1024 }, (_, i) => (i % 7) / 10);
const uid = '11111111-2222-3333-4444-555555555555', other = '99999999-2222-3333-4444-555555555555';
let keysDb, calls, hit, calcHit, rows, llama;
// 지어낸 표(계산용). 실제 게임 자료는 두지 않는다
const FISH = { id: 1, doc_id: 'gamesrc/boxtown/x', idx: 0, game: 'boxtown', heading: '낚시 확률표 (fish.js:12)', caption: '', notes: '', cols: ['물고기', '값(원)', '가중치(%)'], rows: [['은빛멸치', '20', '50'], ['푸른도미', '60', '30'], ['붉은잉어', '150', '15'], ['달무리장어', '400', '5']], total_hint: 100, kb_docs: { title: '별빛 낚시터(Test) 자료: 3. 핵심', url: 'https://frenchfries777.com/games/test/', synced_at: '2026-11-29T16:30:00+00:00' } };
const PLAN = '{"op":"chance","table":"T1","rows":["달무리장어"],"col":"가중치(%)","ask":["avg","atleast"],"n":10}';
let plan;
const reset = () => {
  keysDb = []; calls = [];
  hit = (b) => ({ ok: true, user_n: b.p_count ? 1 : 0, limit: 40, free: 0.5, total_n: 10 });
  calcHit = (b) => ({ ok: true, user_n: b.p_count ? 1 : 0, limit: 130, free: 0.5, total_n: 10 });
  plan = async () => ({ response: PLAN });
  rows = [{ chunk_id: 1, doc_id: 'wiki/a', idx: 0, heading: '', text: '입장권은 4,000원이에요.', title: '요금', url: 'https://frenchfries777.com/wiki/#a', category: '게임', score: 0.9 }];
  llama = async () => ({ response: '입장권은 4,000원이에요.\n출처: 요금' });
};
reset();
const env = {
  AI: { async run(model, input) { if (/embedding|bge/.test(model)) return { data: [vec] }; if (/gemma/.test(model) && /표 목록/.test(JSON.stringify(input))) { calls.push({ plan: model }); return plan(); } calls.push({ ai: model, input }); return llama(model, input); } },
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', MIN_SCORE: '0.45'
};
globalThis.fetch = async (url, init) => {
  url = String(url); const method = (init && init.method) || 'GET', body = init && init.body ? JSON.parse(init.body) : null;
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
  if (url.includes('/auth/v1/user')) return /Bearer\s+tok-other/.test(init.headers.authorization) ? json({ id: other }) : json({ id: uid });
  if (url.includes('rpc/taloric_api_hit')) { calls.push({ hit: body }); return json(hit(body)); }
  if (url.includes('rpc/taloric_api_calc_hit')) { calls.push({ calchit: body }); return json(calcHit(body)); }
  if (url.includes('/rest/v1/kb_tables')) return json([FISH]);
  if (url.includes('taloric_admins')) return json(env.__admin ? [{ user_id: env.__admin }] : []);
  if (url.includes('rpc/kb_match')) return json(rows);
  if (url.includes('/rest/v1/taloric_api_keys')) {
    calls.push({ keys: method, url, body });
    if (method === 'POST') { const r = { id: 'aaaaaaaa-0000-0000-0000-' + String(keysDb.length).padStart(12, '0'), created_at: new Date().toISOString(), revoked_at: null, last_used_at: null, ...body }; keysDb.push(r); return json([r], 201); }
    if (method === 'PATCH') { const id = /id=eq\.([^&]+)/.exec(url)[1]; keysDb.filter((k) => k.id === id && (!/user_id=eq\.([^&]+)/.test(url) || k.user_id === /user_id=eq\.([^&]+)/.exec(url)[1])).forEach((k) => Object.assign(k, body)); return new Response(null, { status: 204 }); }
    const h = /key_hash=eq\.([^&]+)/.exec(url);
    if (h) return json(keysDb.filter((k) => k.key_hash === h[1]));
    const u = /user_id=eq\.([^&]+)/.exec(url)[1];
    return json(keysDb.filter((k) => k.user_id === u && !k.revoked_at).map((k) => { const { key_hash, ...rest } = k; return /select=id,expires_at$/.test(url) ? { id: k.id, expires_at: k.expires_at } : rest; }));
  }
  return json([]);
};
const O = 'https://taloric.frenchfries777.com';
let ipn = 0;
const mgmt = async (method, path, body, token = 'tok-' + 'x'.repeat(30)) => {
  const h = { origin: O, 'cf-connecting-ip': '8.8.8.' + (ipn++ % 250), 'content-type': 'application/json' };
  if (token) h.authorization = 'Bearer ' + token;
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
  return { s: r.status, j: await r.json().catch(() => null), h: r.headers };
};
const v1 = async (method, path, body, key, extra) => {
  const h = { 'cf-connecting-ip': '7.7.7.' + (ipn++ % 250), 'content-type': 'application/json', ...(extra || {}) };   // origin 없이(터미널, 서버)
  if (key) h.authorization = 'Bearer ' + key;
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
  return { s: r.status, j: await r.json().catch(() => null), h: r.headers };
};

(async () => {
  // ── 순수 함수 ──
  const k1 = newApiKey(), k2 = newApiKey();
  ok(API_KEY_RE.test(k1) && k1 !== k2, '키 모양: tlrc_ + 32글자, 매번 다르다: ' + k1);
  eq(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256');
  const nn = { minMin: 5, minMax: 15 };
  ok(apiPerMinute(nn, 0) === 5 && apiPerMinute(nn, 1) === 15 && apiPerMinute(nn, 0.5) === 10 && apiPerMinute(nn, 9) === 15 && apiPerMinute(nn, -1) === 5, '분당 한도는 여유에 따라 5~15');

  // ── 관리 (/apikeys) ──
  let r = await mgmt('GET', '/apikeys', null, '');
  ok(r.s === 401, '로그인 없이는 목록을 못 본다');
  r = await mgmt('POST', '/apikeys', { name: '내 스크립트', days: 30 });
  ok(r.s === 201 && API_KEY_RE.test(r.j.key) && r.j.prefix === r.j.key.slice(0, 9), '키 만들기: 원문은 이 답에만');
  const made = r.j, stored = keysDb[0];
  ok(stored.key_hash === await sha256Hex(made.key) && !JSON.stringify(stored).includes(made.key), '표에는 해시만 있고 원문은 없다');
  ok(Math.abs(Date.parse(stored.expires_at) - Date.now() - 30 * 86400000) < 5000, '30일 뒤 만료');
  r = await mgmt('POST', '/apikeys', { name: '봇', days: 0 });
  ok(r.s === 201 && keysDb[1].expires_at === null, '만료 없음');
  r = await mgmt('POST', '/apikeys', { name: '세 번째', days: 7 });
  ok(r.s === 201, '세 번째까지 된다');
  r = await mgmt('POST', '/apikeys', { name: '네 번째', days: 7 });
  ok(r.s === 409 && r.j.error === 'max' && keysDb.length === 3, '키는 3개까지');
  r = await mgmt('POST', '/apikeys', { name: '', days: 7 }, 'tok-other' + 'x'.repeat(20));
  ok(r.s === 400, '이름이 비면 안 된다');
  r = await mgmt('POST', '/apikeys', { name: 'x', days: 5 }, 'tok-other' + 'x'.repeat(20));
  ok(r.s === 400, '만료는 7/30/90/없음만');
  r = await mgmt('GET', '/apikeys');
  ok(r.s === 200 && r.j.keys.length === 3 && r.j.max === 3 && !JSON.stringify(r.j).includes('key_hash') && r.j.usage.limit === 40 && r.j.usage.per_minute === 10, '목록: 해시 없이, 한도와 분당');
  r = await mgmt('DELETE', '/apikeys/' + keysDb[2].id, null, 'tok-other' + 'x'.repeat(20));
  ok(r.s === 200 && !keysDb[2].revoked_at, '남의 키는 폐기되지 않는다 ' + r.s + JSON.stringify(r.j) + JSON.stringify(keysDb[2]));
  r = await mgmt('DELETE', '/apikeys/' + keysDb[2].id);
  ok(r.s === 200 && keysDb[2].revoked_at, '내 키 폐기');
  r = await mgmt('POST', '/apikeys', { name: '다시', days: 7 });
  ok(r.s === 201, '폐기하면 한 자리가 난다');
  r = await mgmt('DELETE', '/apikeys/not-a-uuid');
  ok(r.s === 400, '번호 모양이 틀리면 400');

  // ── 키로 부르기 (/v1) ──
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, '');
  ok(r.s === 401 && r.j.error === 'invalid_key', '키 없이는 401');
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, 'tlrc_' + 'a'.repeat(32));
  ok(r.s === 401, '없는 키는 401');
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, 'sk-nothing');
  ok(r.s === 401, '모양이 틀린 키는 401');
  r = await v1('OPTIONS', '/v1/ask');
  ok(r.s === 204 && r.h.get('access-control-allow-origin') === '*', '미리 확인(OPTIONS)은 열려 있다');
  calls.length = 0;
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, made.key);
  ok(r.s === 200 && /4,000원/.test(r.j.answer) && r.j.sources[0].title === '요금' && r.j.usage.today === 1 && r.j.usage.limit === 40, '질문하면 답과 출처와 사용량: ' + JSON.stringify(r.j));
  ok(r.h.get('x-ratelimit-limit') === '40' && r.h.get('x-ratelimit-remaining') === '39' && r.h.get('access-control-allow-origin') === '*', '한도 헤더');
  const hits = calls.filter((c) => c.hit).map((c) => c.hit);
  ok(hits.length === 2 && hits[0].p_count === false && hits[1].p_count === true && hits[1].p_min === 20 && hits[1].p_max === 60 && hits[1].p_total_max === 2000 && hits[1].p_unlimited === false, '확인 한 번, 답한 뒤 센다(최소 20, 최대 60, 전체 2000)');
  ok(calls.some((c) => c.keys === 'PATCH' && /last_used_at/.test(JSON.stringify(c.body))), '마지막 사용 시각을 적는다');
  r = await v1('GET', '/v1/usage', null, made.key);
  ok(r.s === 200 && r.j.usage.today === 0 && r.j.usage.limit === 40 && r.j.usage.per_minute === 10, '사용량');
  r = await v1('GET', '/v1/ask', null, made.key);
  ok(r.s === 405, 'ask 는 POST 만');
  r = await v1('POST', '/v1/nope', {}, made.key);
  ok(r.s === 404, '없는 길');
  r = await v1('POST', '/v1/ask', {}, made.key);
  ok(r.s === 400 && r.j.error === 'bad_request', 'q 가 없으면 400');
  r = await v1('POST', '/v1/ask', { q: 'a'.repeat(601) }, made.key);
  ok(r.s === 400, '질문이 너무 길면 400');

  // 자료가 없으면 모델을 부르지 않고 세지도 않는다
  rows = []; calls.length = 0;
  r = await v1('POST', '/v1/ask', { q: '아무 말' }, made.key);
  ok(r.s === 200 && r.j.sources.length === 0 && !calls.some((c) => c.ai) && !calls.some((c) => c.hit && c.hit.p_count), '자료 없음: 모델 안 부름, 안 셈');
  rows = [{ chunk_id: 1, doc_id: 'wiki/a', idx: 0, heading: '', text: '입장권은 4,000원이에요.', title: '요금', url: 'https://frenchfries777.com/wiki/#a', category: '게임', score: 0.9 }];

  // 모델이 실패하면 503 이고 세지 않는다
  llama = async () => { throw new Error('boom'); }; calls.length = 0;
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, made.key);
  ok(r.s === 503 && r.j.error === 'busy' && !calls.some((c) => c.hit && c.hit.p_count), '실패: 503 busy, 안 셈');
  llama = async () => ({ response: '입장권은 4,000원이에요.' });

  // 한도(분당 기록이 깨끗한 새 키로)
  const kA = (await mgmt('POST', '/apikeys', { name: '한도', days: 7 }, 'tok-other' + 'x'.repeat(20))).j.key;
  hit = (b) => ({ ok: false, reason: 'user', user_n: 20, limit: 20, free: 0, total_n: 1999 });
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, kA);
  ok(r.s === 429 && r.j.error === 'daily_limit' && Number(r.h.get('retry-after')) > 0 && r.h.get('x-ratelimit-remaining') === '0', '하루 한도: 429 daily_limit + Retry-After');
  hit = (b) => ({ ok: false, reason: 'total', user_n: 0, limit: 20, free: 0, total_n: 2000 });
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, kA);
  ok(r.s === 503 && r.j.error === 'busy', '전체 상한: 503');
  // 분당: 여유가 0 이면 5회
  hit = (b) => ({ ok: true, user_n: 1, limit: 20, free: 0, total_n: 10 });
  const k3 = (await mgmt('POST', '/apikeys', { name: '분당', days: 7 }, 'tok-other' + 'x'.repeat(20))).j.key;
  const seen = [];
  for (let i = 0; i < 6; i++) seen.push((await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, k3)).s);
  eq(seen, [200, 200, 200, 200, 200, 429], '여유가 없으면 분당 5회, 6번째는 429');
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, k3);
  ok(r.s === 429 && r.j.error === 'rate_limited' && Number(r.h.get('retry-after')) >= 1, 'rate_limited + Retry-After');
  hit = (b) => ({ ok: true, user_n: 1, limit: 60, free: 1, total_n: 10 });
  const k4 = (await mgmt('POST', '/apikeys', { name: '여유', days: 7 }, 'tok-other' + 'x'.repeat(20))).j.key;
  const seen2 = [];
  for (let i = 0; i < 16; i++) seen2.push((await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, k4)).s);
  eq(seen2.filter((s) => s === 200).length, 15, '여유가 크면 분당 15회까지');

  // ── /v1/calc ──
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 몇 번 해야 나와? 10번 안에는?' }, '');
  ok(r.s === 401, 'calc: 키 없이는 401');
  r = await v1('GET', '/v1/calc', null, made.key);
  ok(r.s === 405, 'calc 는 POST 만');
  r = await v1('POST', '/v1/calc', {}, made.key);
  ok(r.s === 400 && r.j.error === 'bad_request', 'calc: q 가 없으면 400');
  r = await v1('POST', '/v1/calc', { q: 'a'.repeat(301) }, made.key);
  ok(r.s === 400, 'calc: 질문은 300자까지');
  calls.length = 0;
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 몇 번 해야 나와? 10번 안에는?' }, made.key);
  ok(r.s === 200 && r.j.status === 'ok' && /평균 20번/.test(r.j.lead) && r.j.card.steps.length >= 2 && r.j.card.table, 'calc: 계산한 숫자와 단계: ' + JSON.stringify(r.j).slice(0, 160));
  ok(r.j.source === 'Taloric' && r.j.data_updated === '2026-11-30' && r.j.usage.today === 1 && r.j.usage.limit === 130, 'calc: 출처 줄, 데이터 갱신일(한국 날짜), 사용량');
  ok(r.h.get('x-ratelimit-limit') === '130' && r.h.get('x-ratelimit-remaining') === '129', 'calc: 한도 헤더');
  const ch = calls.filter((c) => c.calchit).map((c) => c.calchit);
  ok(ch.length === 2 && ch[0].p_count === false && ch[1].p_count === true && ch[1].p_min === 60 && ch[1].p_max === 200 && ch[1].p_total_max === 3000 && ch[1].p_unlimited === false, 'calc: 따로 센다(최소 60, 최대 200, 전체 3000)');
  ok(!calls.some((c) => c.hit), 'calc: ask 의 세기 함수는 건드리지 않는다');
  ok(!JSON.stringify(r.j).includes('sb_secret') && !('rows' in r.j) && !('tables' in r.j), 'calc: 비밀 값과 표 원본 목록은 내주지 않는다');
  // 계산할 표가 없거나 AI 가 못 고르면 status none (숫자를 지어내지 않는다)
  plan = async () => ({ response: '{"op":"none"}' }); calls.length = 0;
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, made.key);
  ok(r.s === 200 && r.j.status === 'none' && !r.j.lead && !r.j.card && r.j.source === 'Taloric', 'calc: 못 고르면 none');
  plan = async () => ({ response: '{"op":"chance","table":"T1","rows":["지어낸 물고기"],"col":"가중치(%)"}' });
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, made.key);
  ok(r.j.status === 'none', 'calc: 지어낸 행 이름이면 none');
  // AI 가 죽으면 503, 세지 않는다
  plan = async () => { throw new Error('ai down'); }; calls.length = 0;
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, made.key);
  ok(r.s === 503 && r.j.error === 'busy' && !calls.some((c) => c.calchit && c.calchit.p_count), 'calc: AI 실패 503, 안 셈');
  plan = async () => ({ response: PLAN });
  // 한도
  const kC = kA;
  calcHit = (b) => ({ ok: false, reason: 'user', user_n: 60, limit: 60, free: 0, total_n: 2999 });
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, kC);
  ok(r.s === 429 && r.j.error === 'daily_limit' && Number(r.h.get('retry-after')) > 0, 'calc: 하루 한도 429');
  calcHit = (b) => ({ ok: false, reason: 'total', user_n: 0, limit: 60, free: 0, total_n: 3000 });
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, kC);
  ok(r.s === 503, 'calc: 전체 상한 503');
  calcHit = (b) => ({ ok: true, user_n: 1, limit: 60, free: 0, total_n: 10 });
  const kD = k3;   // ask 분당을 이미 다 쓴 키
  const cs = []; for (let i = 0; i < 11; i++) cs.push((await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, kD)).s);
  eq(cs, [200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 429], 'calc: 여유가 없으면 분당 10회(ask 는 5회, 서로 세지 않음)');
  env.CALC_MODE = 'off'; r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, made.key);
  ok(r.s === 503, 'calc: CALC_MODE=off 면 닫는다'); delete env.CALC_MODE;
  calcHit = (b) => ({ ok: true, user_n: b.p_count ? 1 : 0, limit: 130, free: 0.5, total_n: 10 });

  // 폐기, 만료
  const revoked = keysDb.find((k) => k.revoked_at);
  keysDb.push({ ...revoked, id: 'bbbbbbbb-0000-0000-0000-000000000001', key_hash: await sha256Hex('tlrc_' + 'z'.repeat(32)), user_id: uid, revoked_at: new Date().toISOString() });
  r = await v1('POST', '/v1/ask', { q: 'a' }, 'tlrc_' + 'z'.repeat(32));
  ok(r.s === 401, '폐기한 키는 401');
  keysDb.push({ id: 'bbbbbbbb-0000-0000-0000-000000000002', user_id: uid, key_hash: await sha256Hex('tlrc_' + 'y'.repeat(32)), expires_at: new Date(Date.now() - 1000).toISOString(), revoked_at: null, last_used_at: null });
  r = await v1('POST', '/v1/ask', { q: 'a' }, 'tlrc_' + 'y'.repeat(32));
  ok(r.s === 401, '만료한 키는 401');

  // 관리자는 제한이 없다
  env.__admin = uid; calls.length = 0;
  hit = (b) => ({ ok: true, user_n: 500, limit: 100000, free: 0, total_n: 5000 });
  r = await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, made.key);
  ok(r.s === 200 && r.j.usage.limit === null && !r.h.get('x-ratelimit-limit'), '관리자: 한도 표시 없음');
  ok(calls.filter((c) => c.hit).every((c) => c.hit.p_unlimited === true), '관리자는 p_unlimited');
  calls.length = 0; calcHit = (b) => ({ ok: true, user_n: 900, limit: 100000, free: 0, total_n: 5000 });
  r = await v1('POST', '/v1/calc', { q: '박스타운 달무리장어 확률' }, made.key);
  ok(r.s === 200 && r.j.usage.limit === null && calls.filter((c) => c.calchit).every((c) => c.calchit.p_unlimited === true), 'calc: 관리자는 제한 없음');
  const many = []; for (let i = 0; i < 20; i++) many.push((await v1('POST', '/v1/ask', { q: '입장권 얼마예요?' }, made.key)).s);
  ok(many.every((s) => s === 200), '관리자는 분당 제한도 없다');
  delete env.__admin;

  // DB 가 죽으면 503 (키 원문이 어디에도 나가지 않는다)
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('boom ' + made.key, { status: 500 });
  r = await v1('POST', '/v1/ask', { q: 'a' }, made.key);
  ok(r.s === 503 && !JSON.stringify(r.j).includes(made.key), 'DB 오류: 503');
  globalThis.fetch = real;

  console.log('apikey.test.mjs: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
