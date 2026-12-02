// 실행: node worker/knowledge/todoistconn.test.mjs   (Todoist 는 가짜)
// 로그인+허용 연결, 할 일 보기(필터), 추가(확인 카드 한 번만, 지문, 하루 한도, 연결 바뀜), 토큰 비노출.
import assert from 'node:assert';
import { db, call, install, json, env, uid } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = 'tdclientid0123456789', SEC = 'tdsecret0123456789abcdef', TOK = 'tdtoken' + 'a1b2c3d4e5'.repeat(4), seen = { filters: [], created: [], tokenBody: null };
install(async (url, init, body, h) => {
  const u = new URL(url);
  if (u.hostname === 'todoist.com' && u.pathname === '/oauth/access_token') {
    const f = new URLSearchParams(String(init.body)); seen.tokenBody = Object.fromEntries(f);
    return f.get('code') === 'good-code' && f.get('client_id') === ID && f.get('client_secret') === SEC ? json({ access_token: TOK, token_type: 'Bearer' }) : json({ error: 'bad_authorization_code' }, 400);
  }
  if (u.hostname !== 'api.todoist.com') return null;
  if (h.authorization !== 'Bearer ' + TOK) return json({}, 401);
  if (u.pathname === '/api/v1/user') return json({ full_name: '프라이', email: 'secret@example.com' });
  if (u.pathname === '/api/v1/projects') return json({ results: [{ id: 'P1', name: '집안일' }] });
  if (u.pathname === '/api/v1/tasks/filter') { seen.filters.push(u.searchParams.get('query')); return json({ results: [{ content: '빨래', due: { string: '오늘' }, priority: 4, project_id: 'P1' }, { content: '운동', due: { date: '2026-12-03' }, priority: 1 }, { content: '' }] }); }
  if (u.pathname === '/api/v1/tasks' && init.method === 'POST') { seen.created.push(body); return json({ id: 'T1', content: body.content, due: body.due_string ? { string: body.due_string } : null }); }
  return null;
});
let r = await linkOAuth('todoist', ID, SEC);
ok(r.r && r.r.ok && r.r.label === '프라이' && r.authUrl.origin === 'https://todoist.com' && r.authUrl.searchParams.get('scope') === 'data:read_write' && !('grant_type' in seen.tokenBody), '연결(토큰 요청에 grant_type 없음)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === TOK && !JSON.stringify(db.taloric_connections).includes('secret@example.com') && !JSON.stringify(db.taloric_connections).includes(TOK), '암호문, 이메일은 저장하지 않는다');
r = await call('/connections/todoistread', {}); ok(r.j.items.length === 2 && r.j.items[0].priority === 1 && r.j.items[0].project === '집안일' && r.j.items[1].priority === 4 && r.j.items[1].due === '2026-12-03' && seen.filters[0] === 'today | overdue', '기본은 오늘과 밀린 할 일(p1 이 가장 높음)');
r = await call('/connections/todoistread', { filter: 'tomorrow' }); ok(seen.filters[1] === 'tomorrow', '필터');
r = await call('/connections/todoistread', { filter: 'x; drop <script>' }); ok(r.s === 400, '이상한 필터는 거절');
r = await call('/connections/todoistplan', { content: '  ', due: '' }); ok(r.j.status === 'blocked', '빈 내용');
r = await call('/connections/todoistplan', { content: 'x'.repeat(301) }); ok(r.j.status === 'blocked', '300자 초과');
r = await call('/connections/todoistplan', { content: '치과 예약', due: '내일 오후 3시', priority: 2 }); const pl = r.j;
ok(pl.status === 'plan' && pl.priority === 2 && seen.created.length === 0, '추가 카드: 누르기 전엔 만들지 않는다');
r = await call('/connections/todoistrun', { plan_id: pl.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && seen.created.length === 0, '지문이 다르면 거절');
r = await call('/connections/todoistrun', { plan_id: pl.plan_id, hash: pl.hash }); ok(r.j.ok && seen.created.length === 1 && seen.created[0].content === '치과 예약' && seen.created[0].priority === 3 && seen.created[0].due_string === '내일 오후 3시', '추가 실행(p2 는 API 값 3)');
r = await call('/connections/todoistrun', { plan_id: pl.plan_id, hash: pl.hash }); ok(r.s === 409 && seen.created.length === 1, '두 번 눌러도 한 번만');
r = await call('/connections/todoistplan', { content: '나중에' }); const pl2 = r.j; await linkOAuth('todoist', ID, SEC);
r = await call('/connections/todoistrun', { plan_id: pl2.plan_id, hash: pl2.hash }); ok(r.j.error === 'changed' && seen.created.length === 1, '그새 연결을 바꿨으면 계획은 못 쓴다');
db.taloric_conn_log.push(...Array.from({ length: 30 }, () => ({ user_id: uid, service: 'todoist', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/todoistplan', { content: '한도' }); ok(r.s === 429, '하루 한도');
ok(!JSON.stringify(db.taloric_plans).includes(TOK) && !JSON.stringify(db.taloric_conn_log).includes(TOK), '계획과 기록에 토큰이 없다');
await call('/connections/remove', { service: 'todoist' }); r = await call('/connections/todoistread', {}); ok(r.j.error === 'unlinked', '해제');
console.log('todoistconn.test.mjs OK (' + n + ')');
