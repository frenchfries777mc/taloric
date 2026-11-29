// 실행: node worker/knowledge/admin.test.mjs   (관리자 대시보드 /admin/overview. Supabase 는 가짜)
import assert from 'node:assert';
import w, { adminIds, shapeOverview, slimSummary } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const OWNER = 'a'.repeat(8) + '-1111-4111-8111-' + '1'.repeat(12), OTHER = 'b'.repeat(8) + '-2222-4222-8222-' + '2'.repeat(12);
const TOK = { 'owner.aaaaaaaaaaaaaaaaaaaaaaaa': OWNER, 'other.bbbbbbbbbbbbbbbbbbbbbbbb': OTHER };
let dbCalls = [], rpcOut = null, rpcStatus = 200;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url)), hd = (init && init.headers) || {};
  dbCalls.push({ path: u.pathname, init });
  if (u.pathname === '/auth/v1/user') { const t = /^Bearer (.+)$/.exec(hd.authorization || ''); return t && TOK[t[1]] ? new Response(JSON.stringify({ id: TOK[t[1]] })) : new Response('{}', { status: 401 }); }
  if (u.pathname === '/rest/v1/rpc/kb_admin_stats') return new Response(JSON.stringify(rpcOut), { status: rpcStatus });
  return new Response('[]', { status: 404 });
};
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', RATE_PER_MIN: '1000', ADMIN_USER_IDS: OWNER.toUpperCase() + ' , not-a-uuid' };   // AI 바인딩은 일부러 없음
const O = 'https://frenchfries777.com';
const call = async (path, { tok, e = env, method = 'GET', origin = O, ip = '9.9.9.9' } = {}) => {
  const h = { origin, 'cf-connecting-ip': ip }; if (tok) h.authorization = 'Bearer ' + tok;
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h }), e);
  let j = null; try { j = await r.json(); } catch (x) { /* 본문 없음 */ } return { s: r.status, j, text: JSON.stringify(j) };
};

ok(adminIds(env).length === 1 && adminIds(env)[0] === OWNER, '관리자 번호는 UUID 만, 소문자로');
ok(adminIds({}).length === 0 && adminIds({ ADMIN_USER_IDS: '' }).length === 0, '비어 있으면 없음');
ok(JSON.stringify(slimSummary({ a: 1, b: 'x'.repeat(300), c: [1, 2, 3], d: { deep: 1 }, e: true })) === JSON.stringify({ a: 1, b: 'x'.repeat(120), cCount: 3, e: true }), '요약은 숫자·참거짓·짧은 글만');

const RAW = {
  db_bytes: 76 * 1048576, users: 12,
  docs: [{ category: 'wiki', docs: 1243, chunks: 15637, last_sync: '2026-11-29T05:00:00Z' }, { category: 'wikipedia', docs: 5000, chunks: 30000, last_sync: '2026-11-29T07:00:00Z' }],
  pending: { wikipedia: 120 },
  runs: [{ id: 3, at: '2026-11-29T05:00:00Z', source: 'https://x/hub.json', summary: { added: 2, errors: ['a', 'b'], note: 'ok', nested: { x: 1 } } }],
  eval: { at: '2026-11-29T06:00:00Z', summary: { results: [{ name: 'DB gemma 256', n: 200, hit1: 0.8, hit5: 0.95, mrr: 0.87, auc: 0.97 }] } },
  memory: { users_on: 2, users_with_items: 1, items: 5, auto_items: 3, text: '비밀 기억 내용' },
  watcher: { users: 1, watches: 3, active: 2, paused: 1, unreadable: 0, notifications: 4, unread: 1, urls: ['https://secret.example'] },
  usage: { today_calls: 5, today_micro: 120000, month_calls: 50, month_micro: 900000 }
};
const sh = shapeOverview(RAW, { WIKI_TARGET_DOCS: '20000' });
ok(sh.db.mb === 76 && sh.db.pct === 15.2 && sh.db.level === 'ok' && sh.db.limitMb === 500, 'DB 크기와 비율');
ok(shapeOverview({ db_bytes: 360 * 1048576 }, {}).db.level === 'plan' && shapeOverview({ db_bytes: 430 * 1048576 }, {}).db.level === 'stop', '70% 계획 상한, 85% 멈춤선');
ok(sh.library.docs === 6243 && sh.library.pending === 120 && sh.wikipedia.pct === 25 && sh.wikipedia.target === 20000 && sh.wikipedia.pending === 120, '라이브러리와 위키백과 진행');
ok(shapeOverview(RAW, {}).wikipedia.pct === null, '목표를 모르면 비율은 비움');
ok(sh.runs[0].summary.added === 2 && sh.runs[0].summary.errorsCount === 2 && !('nested' in sh.runs[0].summary), '동기화 요약 정리');
ok(sh.eval.results[0].hit1 === 0.8 && sh.eval.results[0].auc === 0.97, '평가 점수');
ok(!('text' in sh.memory) && sh.memory.items === 5 && !('urls' in sh.watcher) && sh.watcher.watches === 3 && sh.usage.month_micro === 900000, '정해 둔 숫자 칸만 통과(내용·주소는 버림)');
ok(shapeOverview({}, {}).memory === null && shapeOverview({}, {}).eval === null && shapeOverview(null, {}).db.mb === 0, '표가 없어도 오류 없이');

rpcOut = RAW;
let r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa' });
ok(r.s === 200 && r.j.admin === true && r.j.db.mb === 76 && r.j.wikipedia.docs === 5000, '관리자는 200: ' + r.text.slice(0, 80));
ok(!r.text.includes('비밀 기억') && !r.text.includes('secret.example') && !r.text.includes('sb_secret_TESTKEY'), '응답에 내용·주소·서비스 키가 없다');
ok(dbCalls.some((c) => c.path === '/rest/v1/rpc/kb_admin_stats' && c.init.method === 'POST'), 'DB 함수 한 번 호출');
r = await call('/admin/overview?probe=1', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa' });
dbCalls = [];
r = await call('/admin/overview?probe=1', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa' });
ok(r.s === 200 && r.j.admin === true && !('db' in r.j) && !dbCalls.some((c) => c.path.includes('kb_admin_stats')), '확인용(probe)은 숫자를 안 읽는다');
dbCalls = [];
r = await call('/admin/overview', { tok: 'other.bbbbbbbbbbbbbbbbbbbbbbbb' });
ok(r.s === 404 && r.j.error === 'not found' && !dbCalls.some((c) => c.path.includes('kb_admin_stats')), '일반 사용자는 404 이고 DB 도 안 읽는다');
r = await call('/admin/overview'); ok(r.s === 401, '로그인 없으면 401');
r = await call('/admin/overview', { tok: 'bad.cccccccccccccccccccccccc' }); ok(r.s === 401, '틀린 토큰 401');
r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa', e: { ...env, ADMIN_USER_IDS: '' } }); ok(r.s === 404, '관리자 번호를 안 정하면 관리자도 404');
r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa', e: { ...env, ADMIN_USER_IDS: undefined } }); ok(r.s === 404, '변수가 없어도 404');
r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa', method: 'POST' }); ok(r.s === 405, 'POST 는 405(읽기 전용)');
r = await call('/admin/other', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa' }); ok(r.s === 404, '없는 경로');
r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa', origin: 'https://evil.example' }); ok(r.s === 403, '허용 안 된 출처 403');
rpcStatus = 404; rpcOut = { message: 'function not found' };
r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa' }); ok(r.s === 502 && r.j.error === 'admin' && !r.text.includes('function'), 'SQL 을 아직 안 돌렸으면 502(내용은 안 새어 나감)');
rpcStatus = 200;
r = await call('/admin/overview', { tok: 'owner.aaaaaaaaaaaaaaaaaaaaaaaa', e: { ...env, SUPABASE_SERVICE_KEY: '' } }); ok(r.s === 404, '서비스 키가 없으면 닫힘');
r = await call('/search', { e: env }); ok(r.s === 405, '검색 경로는 그대로(GET 405)');

console.log('worker/knowledge admin: ' + n + ' ok');
