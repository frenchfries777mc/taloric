// 실행: node worker/knowledge/feedback.test.mjs   (답변 평가 서버 쪽. Supabase 는 가짜: 표 2개를 메모리에 흉내 낸다)
import assert from 'node:assert';
import w, { cleanQuestion, cleanCited, feedbackRow, shapeOverview } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// ---- 질문 거르기 ----
ok(cleanQuestion('  스틱시움   보스  공략\n알려줘 ') === '스틱시움 보스 공략 알려줘', '공백 정리');
ok(cleanQuestion('가'.repeat(400)).length === 300, '300자까지');
ok(cleanQuestion('<b>굵게</b>') === 'b 굵게 /b', '꺾쇠 제거');
for (const t of ['내 메일은 a.b@c.com 이야', '전화 010-1234-5678', '주민번호 900101-1234567', '비밀번호가 abc 인데', 'my api key is sk-abcdefghijklmnop', 'ghp_abcdefghijklmnop', 'https://u:p@host.example/x', '', '   ', 5, null]) ok(cleanQuestion(t) === null, '질문 저장 안 함: ' + t);
ok(cleanQuestion('2026년 1000시간 연습') === '2026년 1000시간 연습', '짧은 숫자는 허용');

// ---- 자료 거르기 ----
ok(JSON.stringify(cleanCited([{ id: 'wiki/a@en', score: 0.83251 }, { id: '<b>x</b>"', score: 5 }, { id: 'y'.repeat(300), score: 'a' }, { id: 'z' }, { id: 'w' }, { id: 'v' }])) === JSON.stringify([{ id: 'wiki/a@en', score: 0.833 }, { id: 'bx/b', score: null }, { id: 'y'.repeat(120), score: null }, { id: 'z', score: null }, { id: 'w', score: null }]), '자료는 5개까지, 점수는 0~1 만');
ok(cleanCited([{ id: '' }, null, 'x', { score: 1 }]).length === 0 && cleanCited('x').length === 0 && cleanCited(null).length === 0, '배열이 아니면 빈 목록');

// ---- 줄 만들기 ----
const U = 'a'.repeat(8) + '-1111-4111-8111-' + '1'.repeat(12);
ok(feedbackRow(U, { answer: 'abc', vote: 1 }) === null && feedbackRow(U, { answer: 'abcd', vote: 0 }) === null && feedbackRow(U, { answer: 'ab cd', vote: 1 }) === null && feedbackRow(U, { answer: 'a'.repeat(41), vote: 1 }) === null && feedbackRow(U, null) === null, '답 번호와 표 모양 검사');
let row = feedbackRow(U, { answer: 'ans-1', vote: -1, reason: 'wrong', question: '질문', state: 'ok', top: 0.91, min: 0.79, cited: [{ id: 'wiki/a', score: 0.9 }], user_id: 'evil', extra: 1 });
ok(row.user_id === U && row.reason === 'wrong' && row.state === 'ok' && row.top_score === 0.91 && row.cited.length === 1 && !('extra' in row), '본문의 user_id 와 모르는 칸은 버린다');
ok(feedbackRow(U, { answer: 'ans-1', vote: 1, reason: 'wrong' }).reason === null, '👍 에는 이유가 없다');
ok(feedbackRow(U, { answer: 'ans-1', vote: -1, reason: 'x', state: 'zzz' }).reason === null && feedbackRow(U, { answer: 'ans-1', vote: -1, state: 'zzz' }).state === null, '모르는 이유·상태는 비운다');

// ---- 가짜 Supabase ----
const A = U, B = 'b'.repeat(8) + '-2222-4222-8222-' + '2'.repeat(12);
const TOK = { 'tokenA.aaaaaaaaaaaaaaaaaaaaaaa': A, 'tokenB.bbbbbbbbbbbbbbbbbbbbbbb': B };
let fb = [], fset = {}, aiCalls = 0, down = false;
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', RATE_PER_MIN: '1000' };   // AI 바인딩이 없어도 평가는 받는다
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url)), method = (init && init.method) || 'GET', hd = (init && init.headers) || {}, body = init && init.body ? JSON.parse(init.body) : null;
  if (u.pathname === '/auth/v1/user') { const t = /^Bearer (.+)$/.exec(hd.authorization || ''); return t && TOK[t[1]] ? json({ id: TOK[t[1]] }) : json({ error: 'bad' }, 401); }
  if (hd.authorization !== 'Bearer sb_secret_TESTKEY') return json({ error: 'key' }, 401);
  if (down) return new Response('boom', { status: 500 });
  const q = (k) => { const v = u.searchParams.get(k); return v && v.slice(v.indexOf('.') + 1); };
  if (u.pathname === '/rest/v1/kb_feedback_settings') {
    if (method === 'POST') { body.forEach((r) => { fset[r.user_id] = r.share; }); return new Response(null, { status: 201 }); }
    const uid = q('user_id'); return json(uid in fset ? [{ share: fset[uid] }] : []);
  }
  if (u.pathname === '/rest/v1/kb_feedback') {
    const uid = q('user_id'), ans = q('answer_id');
    const mine = () => fb.filter((r) => (!uid || r.user_id === uid) && (!ans || r.answer_id === ans) && (!u.searchParams.get('created_at') || r.created_at >= decodeURIComponent(u.searchParams.get('created_at')).replace(/^gte\./, '')));
    if (method === 'GET') return json(mine().slice(0, parseInt(u.searchParams.get('limit') || '1000', 10)).map((r) => ({ id: r.answer_id })));
    if (method === 'POST') {
      body.forEach((r) => { const i = fb.findIndex((x) => x.user_id === r.user_id && x.answer_id === r.answer_id); if (i >= 0) fb[i] = { ...fb[i], ...r }; else fb.push({ created_at: new Date().toISOString(), ...r }); });
      return new Response(null, { status: 201 });
    }
    if (method === 'DELETE') { const hit = new Set(mine()); fb = fb.filter((r) => !hit.has(r)); return new Response(null, { status: 204 }); }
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

// ---- 로그인 확인과 설정 ----
ok((await call('POST', '/feedback', { answer: 'ans-1', vote: 1 })).s === 401 && (await call('GET', '/feedback', undefined, 'wrongtoken.cccccccccccccccccc')).s === 401, '로그인 없이는 401');
ok((await w.fetch(new Request('https://x.test/feedback', { method: 'POST', headers: { origin: 'https://evil.example', authorization: 'Bearer ' + TA } }), env)).status === 403, '출처 거절');
ok((await call('POST', '/feedback', { answer: 'ans-1', vote: 1 }, TA, { ...env, SUPABASE_SERVICE_KEY: '' })).s === 503, '설정 없음');
let r = await call('GET', '/feedback', undefined, TA);
ok(r.s === 200 && r.j.share === true && r.j.count === 0, '처음엔 공유 켜짐(투표만), 평가 0개');

// ---- 투표 ----
r = await call('POST', '/feedback', { answer: 'ans-1', vote: 1, question: '스틱시움 보스 공략', state: 'ok', top: 0.9, min: 0.79, cited: [{ id: 'wiki/stickseum/boss', score: 0.9 }] }, TA);
ok(r.s === 201 && r.j.vote === 1 && fb.length === 1 && fb[0].user_id === A && fb[0].question === '스틱시움 보스 공략' && fb[0].cited[0].id === 'wiki/stickseum/boss' && fb[0].reason === null, '👍 저장: ' + JSON.stringify(fb[0]));
ok(!JSON.stringify(fb).includes('answer_text') && Object.keys(fb[0]).sort().join() === ['answer_id', 'cited', 'created_at', 'min_score', 'question', 'reason', 'state', 'top_score', 'updated_at', 'user_id', 'vote'].join(), '저장하는 칸은 정해진 것뿐(답 내용과 대화 전체는 없다)');
r = await call('POST', '/feedback', { answer: 'ans-1', vote: -1, reason: 'source', question: '스틱시움 보스 공략', state: 'ok', cited: [{ id: 'wiki/stickseum/boss', score: 0.9 }] }, TA);
ok(r.s === 201 && fb.length === 1 && fb[0].vote === -1 && fb[0].reason === 'source', '같은 답에 다시 누르면 한 줄을 고친다(표 바꾸기, 이유 넣기)');
r = await call('POST', '/feedback', { answer: 'ans-1', vote: 1 }, TA);
ok(fb.length === 1 && fb[0].vote === 1 && fb[0].reason === null, '👍 로 바꾸면 이유가 지워진다');
ok((await call('POST', '/feedback', { answer: 'ans-2', vote: -1, question: '내 메일 a@b.co 로 보내줘' }, TA)).s === 201 && fb.find((x) => x.answer_id === 'ans-2').question === null, '질문에 연락처가 있으면 질문 없이 평가만 저장');
ok((await call('POST', '/feedback', { answer: 'ans-3', vote: 5 }, TA)).s === 400 && (await call('POST', '/feedback', { vote: 1 }, TA)).s === 400 && (await call('POST', '/feedback', 'x', TA)).s === 400, '나쁜 요청 400');
ok((await w.fetch(new Request('https://x.test/feedback', { method: 'POST', headers: { origin: O, authorization: 'Bearer ' + TA, 'content-length': '99999' }, body: '{}' }), env)).status === 413, '너무 큰 본문 413');
ok(aiCalls === 0, 'AI 는 부르지 않는다');

// ---- 사용자끼리 섞이지 않는다 ----
await call('POST', '/feedback', { answer: 'ans-1', vote: -1, reason: 'wrong' }, TB);
ok(fb.length === 3 && fb.find((x) => x.user_id === A && x.answer_id === 'ans-1').vote === 1 && fb.find((x) => x.user_id === B).vote === -1, '같은 답 번호여도 사용자별로 따로');
ok((await call('GET', '/feedback', undefined, TB)).j.count === 1 && (await call('GET', '/feedback', undefined, TA)).j.count === 2, '내 평가 개수만 보인다');
await call('DELETE', '/feedback/ans-1', undefined, TB);
ok(fb.length === 2 && fb.every((x) => x.user_id === A), 'B 의 취소는 B 의 것만');
await call('DELETE', '/feedback', undefined, TB);
ok(fb.length === 2, 'B 의 전체 삭제는 A 에 영향 없음');
ok((await call('DELETE', '/feedback/a b', undefined, TA)).s === 404, '이상한 답 번호 404');

// ---- 공유 끄기 ----
ok((await call('PUT', '/feedback/settings', { share: 'no' }, TA)).s === 400, 'share 는 true/false 만');
ok((await call('PUT', '/feedback/settings', { share: false }, TA)).j.share === false && (await call('GET', '/feedback', undefined, TA)).j.share === false, '공유 끄기');
r = await call('POST', '/feedback', { answer: 'ans-9', vote: 1 }, TA);
ok(r.s === 403 && r.j.error === 'off' && fb.length === 2, '꺼 두면 받지 않는다');
ok((await call('DELETE', '/feedback/ans-1', undefined, TA)).j.ok === true && fb.length === 1, '꺼도 지우기는 된다');
await call('PUT', '/feedback/settings', { share: true }, TA);

// ---- 하루 200표 ----
for (let i = 0; i < 200; i++) fb.push({ user_id: A, answer_id: 'bulk' + i, vote: 1, created_at: new Date().toISOString() });
r = await call('POST', '/feedback', { answer: 'ans-new', vote: 1 }, TA);
ok(r.s === 429 && r.j.error === 'day', '하루 200표를 넘으면 429');
ok((await call('POST', '/feedback', { answer: 'ans-new', vote: 1 }, TB)).s === 201, '다른 사람은 영향 없음');

// ---- 전체 삭제, 서버 오류 ----
ok((await call('DELETE', '/feedback', undefined, TA)).j.ok === true && fb.filter((x) => x.user_id === A).length === 0, '내 평가 전체 삭제');
down = true; ok((await call('POST', '/feedback', { answer: 'ans-5', vote: 1 }, TA)).s === 502, 'DB 오류는 502'); down = false;
ok((await call('PUT', '/feedback', {}, TA)).s === 404 && (await call('GET', '/feedback/zzzz', undefined, TA)).s === 404, '없는 경로/방법 404');

// ---- 관리자 숫자 모양 ----
const sh = shapeOverview({ feedback: { users: 2, total: 5, up: 3, down: 2, week_up: 1, week_down: 2, share_off: 1, reasons: { wrong: 1, source: 1, hack: 9 }, states: { ok: { up: 3, down: 1 }, none: { up: 0, down: 1 } }, weak: [{ id: 'wiki/a', down: 2, up: 0, question: '비밀 질문' }], questions: ['비밀 질문'] },
  memory: { users_on: 1, users_with_items: 1, items: 3, auto_items: 1, compactions: 2, compactions_7d: 1, undone: 1, archived: 4, compact_micro: 800, text: '비밀' } }, {});
ok(sh.feedback.total === 5 && sh.feedback.reasons.wrong === 1 && !('hack' in sh.feedback.reasons) && sh.feedback.states.declined.up === 0 && sh.feedback.states.ok.down === 1 && sh.feedback.weak[0].id === 'wiki/a' && !JSON.stringify(sh).includes('비밀'), '평가 숫자만 통과(질문 글은 버림)');
ok(sh.memory.compactions === 2 && sh.memory.archived === 4 && sh.memory.compact_micro === 800 && !('text' in sh.memory), '기억 정리 숫자');
ok(shapeOverview({}, {}).feedback === null && shapeOverview({ memory: { items: 1 } }, {}).memory.compactions === undefined, '표가 없어도 오류 없이');

console.log('worker/knowledge feedback: ' + n + ' ok');
