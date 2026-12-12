// 실행: node worker/knowledge/stars.test.mjs   (내 별자리 서버 쪽. Workers AI 와 Supabase 는 가짜: 표 1개와 함수 2개를 메모리에 흉내 낸다)
import assert from 'node:assert';
import w, { cleanTopic, cleanGroup } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// ---- 거르기 ----
ok(cleanTopic('  마인크래프트   레드스톤 ') === '마인크래프트 레드스톤', '공백 정리');
ok(cleanTopic('가'.repeat(80)).length === 40, '40자까지');
ok(cleanTopic('<b>x</b>"y"') === 'b x /b y', '꺾쇠와 따옴표 제거');
ok(cleanTopic('내 메일 a@b.co') === null && cleanTopic('전화 010-1234-5678') === null && cleanTopic('') === null && cleanTopic(5) === null && cleanTopic('비밀번호 abc') === null, '연락처·번호·비밀 값·빈 글은 거절');
ok(cleanGroup('게임') === '게임' && cleanGroup('요리') === '기타' && cleanGroup(null) === '기타' && cleanGroup('  코딩 ') === '코딩', '모르는 묶음은 기타');

// ---- 가짜 Supabase ----
const A = 'a'.repeat(8) + '-1111-4111-8111-' + '1'.repeat(12), B = 'b'.repeat(8) + '-2222-4222-8222-' + '2'.repeat(12);
const TOK = { 'tokenA.aaaaaaaaaaaaaaaaaaaaaaa': A, 'tokenB.bbbbbbbbbbbbbbbbbbbbbbb': B };
let stars = [], seq = 0, down = false, aiCalls = 0;
// 낱말 주머니 임베딩: 낱말이 겹칠수록 가깝다
const fake = (text) => { const t = text.replace(/^(task: search result \| query: |title: none \| text: )/, ''); const v = new Array(256).fill(0); for (const wd of t.trim().split(/\s+/)) { let h = 0; for (const c of wd) h = (h * 131 + c.codePointAt(0)) % 251; v[h] += 1; } return v; };
const cos = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return x && y ? d / Math.sqrt(x * y) : 0; };
const env = { AI: { async run(model, input) { aiCalls++; return { data: [fake(input.input)] }; } }, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', ENGINE: 'gemma256', RATE_PER_MIN: '1000' };
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
const pub = (r) => { const { embedding256, ...x } = r; return x; };
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url)), method = (init && init.method) || 'GET', hd = (init && init.headers) || {}, body = init && init.body ? JSON.parse(init.body) : null;
  if (u.pathname === '/auth/v1/user') { const t = /^Bearer (.+)$/.exec(hd.authorization || ''); return t && TOK[t[1]] ? json({ id: TOK[t[1]] }) : json({ error: 'bad' }, 401); }
  if (hd.authorization !== 'Bearer sb_secret_TESTKEY') return json({ error: 'key' }, 401);
  if (down) return new Response('boom', { status: 500 });
  const q = (k) => { const v = u.searchParams.get(k); return v && v.slice(v.indexOf('.') + 1); };
  if (u.pathname === '/rest/v1/rpc/kb_star_near') {
    const qv = JSON.parse(body.query_embedding);
    return json(stars.filter((s) => s.user_id === body.p_user).map((s) => ({ id: s.id, topic: s.topic, grp: s.grp, cnt: s.cnt, score: cos(JSON.parse(s.embedding256), qv) })).sort((a, b) => b.score - a.score).slice(0, body.p_match));
  }
  if (u.pathname === '/rest/v1/rpc/kb_star_edges') {
    const mine = stars.filter((s) => s.user_id === body.p_user), out = [];
    mine.forEach((s) => mine.filter((t) => t.id !== s.id).map((t) => ({ a: s.id, b: t.id, score: cos(JSON.parse(s.embedding256), JSON.parse(t.embedding256)) })).sort((x, y) => y.score - x.score).slice(0, 2).forEach((e) => { if (e.score >= 0.55) out.push(e); }));
    return json(out);
  }
  if (u.pathname === '/rest/v1/kb_stars') {
    const uid = q('user_id'), id = q('id'), since = u.searchParams.get('last_at');
    const mine = () => stars.filter((r) => (!uid || r.user_id === uid) && (!id || r.id === id) && (!since || r.last_at >= decodeURIComponent(since).replace(/^gte\./, '')));
    if (method === 'GET') return json(mine().sort((a, b) => (a.last_at < b.last_at ? 1 : -1)).slice(0, parseInt(u.searchParams.get('limit') || '1000', 10)).map(pub));
    if (method === 'POST') { const r = { id: 'f' + String(++seq).padStart(7, '0') + '-0000-4000-8000-000000000000', cnt: 1, last_at: new Date().toISOString(), created_at: new Date().toISOString(), ...body }; stars.push(r); return json([pub(r)], 201); }
    if (method === 'PATCH') { const hit = mine(); hit.forEach((r) => Object.assign(r, body)); return json(hit.map(pub)); }
    if (method === 'DELETE') { const hit = new Set(mine()); stars = stars.filter((r) => !hit.has(r)); return new Response(null, { status: 204 }); }
  }
  return json({ error: 'unexpected ' + u.pathname }, 500);
};
const O = 'https://frenchfries777.com', TA = 'tokenA.aaaaaaaaaaaaaaaaaaaaaaa', TB = 'tokenB.bbbbbbbbbbbbbbbbbbbbbbb';
const call = async (method, path, body, tok, e) => {
  const h = { origin: O, 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' };
  if (tok) h.authorization = 'Bearer ' + tok;
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), e || env);
  let j = null; try { j = await r.json(); } catch (x) { /* 본문 없음 */ }
  return { s: r.status, j };
};

// ---- 로그인과 입력 ----
ok((await call('GET', '/stars')).s === 401 && (await call('POST', '/stars', { topic: '가나' }, 'wrongtoken.cccccccccccccccccc')).s === 401, '로그인 없이는 401');
ok((await w.fetch(new Request('https://x.test/stars', { method: 'GET', headers: { origin: 'https://evil.example', authorization: 'Bearer ' + TA } }), env)).status === 403, '출처 거절');
ok((await call('POST', '/stars', { topic: '' }, TA)).s === 400 && (await call('POST', '/stars', { topic: '메일 a@b.co' }, TA)).s === 400, '나쁜 주제는 400');
ok((await call('POST', '/stars', { topic: '가나다' }, TA, { ...env, AI: undefined })).s === 503, 'AI 가 없으면 별을 못 단다(503)');
let r = await call('GET', '/stars', undefined, TA);
ok(r.s === 200 && r.j.stars.length === 0 && r.j.edges.length === 0, '처음엔 별이 없다');

// ---- 별 달기 ----
r = await call('POST', '/stars', { topic: '마인크래프트 레드스톤 회로', group: '게임', question: '레드스톤 타이머 만드는 법', user_id: 'evil', cnt: 99 }, TA);
ok(r.s === 201 && r.j.created === true && r.j.star.topic === '마인크래프트 레드스톤 회로' && r.j.star.group === '게임' && r.j.star.count === 1 && r.j.star.questions[0] === '레드스톤 타이머 만드는 법' && r.j.near.length === 0, '새 별');
ok(stars.length === 1 && stars[0].user_id === A && stars[0].cnt === 1 && stars[0].embedding256, '본문의 user_id 와 cnt 는 버린다, 임베딩이 저장된다');
ok(!('embedding256' in r.j.star) && !JSON.stringify(r.j).includes('embedding'), '임베딩은 돌려주지 않는다');
const first = r.j.star.id;
r = await call('POST', '/stars', { topic: '회로 마인크래프트 레드스톤', group: '게임', question: '관측기랑 피스톤 차이' }, TA);
ok(r.s === 200 && r.j.created === false && r.j.star.id === first && r.j.star.count === 2 && r.j.star.questions.length === 2 && stars.length === 1, '같은 주제는 같은 별: 횟수와 질문만 는다');
await call('POST', '/stars', { topic: '회로 마인크래프트 레드스톤', question: '관측기랑 피스톤 차이' }, TA);
ok(stars[0].questions.length === 2 && stars[0].cnt === 3, '같은 질문은 두 번 적지 않는다');
for (const t of ['q1', 'q2', 'q3']) await call('POST', '/stars', { topic: '회로 마인크래프트 레드스톤', question: t }, TA);
ok(stars[0].questions.length === 3 && stars[0].questions[2] === 'q3' && stars[0].cnt === 6, '질문은 3개까지(오래된 것부터 빠진다)');
r = await call('POST', '/stars', { topic: '파이썬 반복문', group: '요리', question: '메일 a@b.co 로 보내' }, TA);
ok(r.s === 201 && r.j.star.group === '기타' && r.j.star.questions.length === 0 && r.j.near.length === 1, '다른 주제는 새 별, 모르는 묶음은 기타, 연락처가 든 질문은 저장 안 함');
r = await call('POST', '/stars', { topic: '파이썬 반복문 range 함수', group: '코딩' }, TA);
ok(r.s === 201 && r.j.near.some((x) => x.topic === '파이썬 반복문' && x.score > 0.5), '가까운 별을 near 로 알려 준다');

// ---- 읽기와 선 ----
r = await call('GET', '/stars', undefined, TA);
ok(r.j.stars.length === 3 && r.j.stars.every((s) => !('embedding256' in s) && !('user_id' in s)) && r.j.stars[0].created, '목록에는 임베딩과 사용자 번호가 없다');
const py = r.j.stars.find((s) => s.topic === '파이썬 반복문'), py2 = r.j.stars.find((s) => s.topic === '파이썬 반복문 range 함수');
ok(r.j.edges.some((e) => [e[0], e[1]].sort().join() === [py.id, py2.id].sort().join()) && r.j.edges.every((e) => e.length === 3 && e[0] < e[1]), '가까운 두 별은 선으로 이어지고 한 번만 나온다');

// ---- 사용자끼리 섞이지 않는다 ----
r = await call('POST', '/stars', { topic: '마인크래프트 레드스톤 회로', group: '게임' }, TB);
ok(r.s === 201 && r.j.created === true && r.j.near.length === 0 && stars.filter((s) => s.user_id === B).length === 1, 'B 의 별은 따로(A 의 별과 합쳐지지 않는다)');
ok((await call('GET', '/stars', undefined, TB)).j.stars.length === 1, 'B 는 자기 별만 본다');

// ---- 되돌리기와 지우기 ----
r = await call('POST', `/stars/${first}/undo`, undefined, TA);
ok(r.j.gone === false && stars.find((s) => s.id === first).cnt === 5 && stars.find((s) => s.id === first).questions.length === 2, '되돌리면 횟수와 마지막 질문이 하나 준다');
r = await call('POST', `/stars/${py.id}/undo`, undefined, TA);
ok(r.j.gone === true && !stars.some((s) => s.id === py.id), '횟수 1인 별은 되돌리면 사라진다');
ok((await call('POST', `/stars/${first}/undo`, undefined, TB)).j.gone === true && stars.find((s) => s.id === first).cnt === 5, 'B 가 A 의 별을 되돌릴 수 없다');
await call('DELETE', `/stars/${first}`, undefined, TB);
ok(stars.some((s) => s.id === first), 'B 가 A 의 별을 지울 수 없다');
await call('DELETE', `/stars/${first}`, undefined, TA);
ok(!stars.some((s) => s.id === first), 'A 는 자기 별을 지운다');
ok((await call('DELETE', '/stars/not-a-uuid', undefined, TA)).s === 404, '이상한 번호 404');
await call('DELETE', '/stars', undefined, TA);
ok(stars.filter((s) => s.user_id === A).length === 0 && stars.filter((s) => s.user_id === B).length === 1, '내 별 전체 삭제는 내 것만');

// ---- 한도 ----
for (let i = 0; i < 60; i++) stars.push({ id: 'b' + String(i).padStart(7, '0') + '-0000-4000-8000-000000000000', user_id: A, topic: 't' + i, grp: '기타', cnt: 1, questions: [], embedding256: JSON.stringify(fake('t' + i)), last_at: new Date().toISOString(), created_at: new Date().toISOString() });
r = await call('POST', '/stars', { topic: '새 주제 하나', group: '게임' }, TA);
ok(r.s === 429 && r.j.error === 'day', '하루 60번을 넘으면 429');
stars.forEach((s) => { if (s.user_id === A) s.last_at = '2020-01-01T00:00:00.000Z'; });
for (let i = 60; i < 200; i++) stars.push({ id: 'c' + String(i).padStart(7, '0') + '-0000-4000-8000-000000000000', user_id: A, topic: 't' + i, grp: '기타', cnt: 1, questions: [], embedding256: JSON.stringify(fake('t' + i)), last_at: '2020-01-01T00:00:00.000Z', created_at: '2020-01-01T00:00:00.000Z' });
r = await call('POST', '/stars', { topic: '새 주제 하나', group: '게임' }, TA);
ok(r.s === 409 && r.j.error === 'full' && stars.filter((s) => s.user_id === A).length === 200, '별이 200개면 새 별은 409');
r = await call('POST', '/stars', { topic: 't5' }, TA);
ok(r.s === 200 && r.j.created === false, '가득 차도 이미 있는 별은 늘릴 수 있다');

down = true; ok((await call('GET', '/stars', undefined, TA)).s === 502, 'DB 오류는 502'); down = false;
ok((await call('PUT', '/stars', {}, TA)).s === 404, '없는 방법 404');
console.log('worker/knowledge stars: ' + n + ' ok');
