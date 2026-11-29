// 실행: node worker/knowledge/gaps.test.mjs   (평가 대시보드 /admin/feedback 과 서고 후보 결정 /admin/gaps. Supabase 는 가짜)
import assert from 'node:assert';
import w, { shapeInsights } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const OWNER = 'a'.repeat(8) + '-1111-4111-8111-' + '1'.repeat(12), OTHER = 'b'.repeat(8) + '-2222-4222-8222-' + '2'.repeat(12);
const TOK = { 'owner.aaaaaaaaaaaaaaaaaaaaaaaa': OWNER, 'other.bbbbbbbbbbbbbbbbbbbbbbbb': OTHER };
let calls = [], insOut = null, insStatus = 200, decideOut = { status: 'wikipedia', changed: true }, decideStatus = 200;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url)), hd = (init && init.headers) || {};
  calls.push({ path: u.pathname, body: init && init.body ? JSON.parse(init.body) : null });
  if (u.pathname === '/auth/v1/user') { const t = /^Bearer (.+)$/.exec(hd.authorization || ''); return t && TOK[t[1]] ? new Response(JSON.stringify({ id: TOK[t[1]] })) : new Response('{}', { status: 401 }); }
  if (u.pathname === '/rest/v1/rpc/kb_feedback_insights') return new Response(JSON.stringify(insOut), { status: insStatus });
  if (u.pathname === '/rest/v1/rpc/kb_gap_decide') return new Response(JSON.stringify(decideOut), { status: decideStatus });
  return new Response('[]', { status: 404 });
};
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', RATE_PER_MIN: '1000', ADMIN_USER_IDS: OWNER };
const O = 'https://frenchfries777.com';
const call = async (path, { tok, method = 'GET', body, e = env } = {}) => {
  const h = { origin: O, 'cf-connecting-ip': '9.9.9.9', 'content-type': 'application/json' }; if (tok) h.authorization = 'Bearer ' + tok;
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), e);
  let j = null; try { j = await r.json(); } catch (x) { /* 본문 없음 */ } return { s: r.status, j, text: JSON.stringify(j) };
};
const OWN = 'owner.aaaaaaaaaaaaaaaaaaaaaaaa', OTH = 'other.bbbbbbbbbbbbbbbbbbbbbbbb';

const RAW = {
  ready: true, reasons: { wrong: 3, source: 1, long: 2, declined: 0, other: 0, hack: 9 },
  topics: [{ topic: 'wikipedia · tech', down: 4, up: 1, top_reason: 'wrong', user_id: 'leak' }, { topic: '<b>x</b>', down: 1, up: 0, top_reason: 'zzz' }],
  gaps: [{ key: '세종대왕 업적 알려줘', question: '세종대왕 업적 알려줘?', asks: 3, users: 3, down: 2, nodata: 2, top_score: 0.5, last_at: '2026-11-29T09:00:00Z', status: null, topic: null, reasons: { wrong: 1, declined: 1 }, user_ids: ['leak'] },
          { key: '', question: '키 없음', asks: 1 },
          { key: '승인됨', question: '승인됨', asks: 1, users: 1, down: 1, nodata: 0, top_score: null, status: 'wikipedia', topic: '세종대왕', reasons: {} },
          { key: '이상한 상태', question: 'x', status: 'added' }],
  decided: { wikipedia: 1, hub: 2, added: 3, dismissed: 4, evil: 5 }
};
const sh = shapeInsights(RAW);
ok(sh.admin === true && sh.ready === true && sh.reasons.wrong === 3 && sh.reasons.long === 2 && !('hack' in sh.reasons), '이유는 정해 둔 다섯 칸만');
ok(sh.topics.length === 2 && sh.topics[0].topReason === 'wrong' && sh.topics[1].topReason === null && sh.topics[1].topic === 'b x /b', '약한 주제 정리(꺾쇠 제거, 모르는 이유는 비움)');
ok(sh.gaps.length === 3 && sh.gaps[0].users === 3 && sh.gaps[0].top === 0.5 && sh.gaps[0].reasons.wrong === 1 && sh.gaps[1].status === 'wikipedia' && sh.gaps[1].topic === '세종대왕' && sh.gaps[2].status === null, '후보 정리(키 없는 줄 버림, 모르는 상태는 비움)');
ok(!JSON.stringify(sh).includes('leak') && !('evil' in sh.decided) && sh.decided.hub === 2, '정해 둔 칸만 통과(사용자 번호가 있어도 버림)');
ok(shapeInsights(null).gaps.length === 0 && shapeInsights({}).topics.length === 0, '비어 있어도 오류 없이');

insOut = RAW;
let r = await call('/admin/feedback', { tok: OWN });
ok(r.s === 200 && r.j.ready === true && r.j.gaps.length === 3 && !r.text.includes('leak') && !r.text.includes('sb_secret_TESTKEY'), '관리자는 200 이고 새는 값 없음');
ok(calls.some((c) => c.path === '/rest/v1/rpc/kb_feedback_insights'), 'DB 함수 호출');
calls = [];
r = await call('/admin/feedback', { tok: OTH });
ok(r.s === 404 && !calls.some((c) => c.path.includes('kb_feedback_insights')), '일반 사용자는 404 이고 DB 도 안 읽는다');
r = await call('/admin/feedback'); ok(r.s === 401, '로그인 없으면 401');
r = await call('/admin/feedback', { tok: OWN, e: { ...env, ADMIN_USER_IDS: '' } }); ok(r.s === 404, '관리자 번호를 안 정하면 404');
r = await call('/admin/feedback', { tok: OWN, method: 'POST', body: {} }); ok(r.s === 405, 'feedback 은 읽기 전용(POST 405)');
insStatus = 404; insOut = { code: 'PGRST202' };
r = await call('/admin/feedback', { tok: OWN }); ok(r.s === 200 && r.j.ready === false && !('gaps' in r.j), '0010 SQL 전에는 ready:false');
insStatus = 500;
r = await call('/admin/feedback', { tok: OWN }); ok(r.s === 502 && r.j.error === 'admin', 'DB 오류는 502(내용은 안 새어 나감)');
insStatus = 200;

// ---- 결정 ----
calls = [];
r = await call('/admin/gaps', { tok: OWN, method: 'POST', body: { key: '세종대왕 업적 알려줘', status: 'wikipedia', topic: ' 세종대왕 ' } });
ok(r.s === 200 && r.j.status === 'wikipedia', '위키백과 승인');
const dc = calls.find((c) => c.path === '/rest/v1/rpc/kb_gap_decide');
ok(dc && dc.body.p_key === '세종대왕 업적 알려줘' && dc.body.p_status === 'wikipedia' && dc.body.p_topic === '세종대왕', 'DB 함수에 키·상태·제목만 보낸다');
calls = [];
r = await call('/admin/gaps', { tok: OTH, method: 'POST', body: { key: 'a', status: 'dismissed' } });
ok(r.s === 404 && !calls.some((c) => c.path.includes('kb_gap_decide')), '일반 사용자는 결정할 수 없다');
r = await call('/admin/gaps', { method: 'POST', body: { key: 'a', status: 'dismissed' } }); ok(r.s === 401, '로그인 없으면 401');
r = await call('/admin/gaps', { tok: OWN }); ok(r.s === 405, 'GET 은 405');
calls = [];
for (const [b, why] of [[{ key: 'a', status: 'wikipedia' }, '위키백과 승인에는 제목이 필요'], [{ key: 'a', status: 'added' }, 'added 는 화면에서 못 정한다'], [{ key: 'a', status: 'evil' }, '모르는 상태'], [{ key: '', status: 'dismissed' }, '빈 키'], [{ status: 'dismissed' }, '키 없음'], [{ key: 5, status: 'dismissed' }, '키가 글이 아님']]) {
  r = await call('/admin/gaps', { tok: OWN, method: 'POST', body: b }); ok(r.s === 400, why);
}
ok(!calls.some((c) => c.path.includes('kb_gap_decide')), '잘못된 요청은 DB 까지 가지 않는다');
r = await call('/admin/gaps', { tok: OWN, method: 'POST', body: { key: 'a', status: 'reset' } }); ok(r.s === 200, '결정 취소(reset)');
r = await call('/admin/gaps', { tok: OWN, method: 'POST', body: { key: 'a', status: 'hub', topic: '' } }); ok(r.s === 200 && calls.at(-1).body.p_topic === null, '내 사이트에 쓸 글은 제목 없이도 된다');
decideStatus = 404;
r = await call('/admin/gaps', { tok: OWN, method: 'POST', body: { key: 'a', status: 'dismissed' } }); ok(r.s === 409, 'SQL 전에는 409');
decideStatus = 500;
r = await call('/admin/gaps', { tok: OWN, method: 'POST', body: { key: 'a', status: 'dismissed' } }); ok(r.s === 502, 'DB 오류는 502');
r = await call('/admin/other', { tok: OWN }); ok(r.s === 404, '없는 경로는 그대로 404');
r = await call('/admin/other', { tok: OWN, method: 'POST', body: {} }); ok(r.s === 405, '없는 경로에 POST 는 그대로 405');

console.log('worker/knowledge gaps: ' + n + ' ok');
