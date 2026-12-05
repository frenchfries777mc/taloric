// 실행: node worker/knowledge/modrinthconn.test.mjs   (Modrinth 는 가짜. 실제로는 아무데도 부르지 않는다)
// 로그인+허용 연결(시크릿을 Authorization 에 그대로, 클라이언트 ID 는 본문), 프로젝트·컬렉션 읽기, 기간 끝남(401), 이메일·토큰 비노출, 한도.
import assert from 'node:assert';
import { db, call, install, json, env } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = 'modclientid1', SEC = 'modsecret_456789', AT = 'mra_' + 'a1b2'.repeat(8);
const mr = { token: [], me: 200, live: true, writes: [] };
install(async (url, init, body, h, method) => {
  const u = new URL(url);
  if (u.hostname === 'api.modrinth.com' && u.pathname === '/_internal/oauth/token') {
    const f = new URLSearchParams(String(init.body)); mr.token.push({ auth: h.authorization, f: Object.fromEntries(f) });
    if (h.authorization !== SEC || f.get('client_id') !== ID) return json({ error: 'invalid_client' }, 401);
    return f.get('code') === 'good-code' && f.get('grant_type') === 'authorization_code' ? json({ access_token: AT, token_type: 'Bearer', expires_in: 1209600 }) : json({ error: 'invalid_grant' }, 400);
  }
  if (u.hostname !== 'api.modrinth.com') return null;
  if (h.authorization !== AT || !h['user-agent']) return json({ error: 'unauthorized' }, 401);
  if (!mr.live) return json({ error: 'unauthorized' }, 401);
  if (method === 'POST' && u.pathname === '/v2/project') { const data = JSON.parse(await init.body.get('data').text()); mr.writes.push(['create', data]); return data.slug === 'taken' ? json({ error: 'invalid_input' }, 400) : json({ id: 'NEW12345', slug: data.slug }); }
  if (method === 'PATCH' && u.pathname === '/v2/project/PROJBIG1') { mr.writes.push(['edit', body]); return new Response(null, { status: 204 }); }
  if (method === 'PATCH' && u.pathname === '/v2/version/VERS0002') { mr.writes.push(['version', body]); return new Response(null, { status: 204 }); }
  if (u.pathname === '/v2/project/PROJBIG1/version') return json([{ id: 'VERS0002', name: '신버전', version_number: '1.2.0' }, { id: 'VERS0001', name: '구버전', version_number: '1.0.0' }]);
  if (u.pathname === '/v2/user') return mr.me === 200 ? json({ id: 'AABBCCDD', username: '제작자', email: 'secret@example.com' }) : json({}, mr.me);
  if (u.pathname === '/v2/user/AABBCCDD/projects') return json([{ id: 'PROJSML1', slug: 'small', description: '작은', title: '작은 모드', project_type: 'mod', downloads: 10, followers: 1, status: 'approved', updated: '2026-12-01T00:00:00Z' }, { id: 'PROJBIG1', slug: 'big-mod', description: '큰 설명', title: '큰 모드', project_type: 'mod', downloads: 5000, followers: 40, updated: '2026-11-01T00:00:00Z' }, { title: '' }]);
  if (u.pathname === '/v2/user/AABBCCDD/collections') return json([{ name: '내 모음', projects: ['a', 'b'], updated: '2026-12-02T00:00:00Z' }]);
  return null;
});
let r = await linkOAuth('modrinth', ID, SEC);
ok(r.r && r.r.ok && r.r.label === '제작자' && r.authUrl.origin === 'https://modrinth.com' && r.authUrl.pathname === '/auth/authorize' && r.authUrl.searchParams.get('scope') === 'USER_READ PROJECT_READ PROJECT_CREATE PROJECT_WRITE VERSION_READ VERSION_WRITE COLLECTION_READ' && r.authUrl.searchParams.get('client_id') === ID, '로그인 주소와 연결(사용자 이름이 이름표)');
ok(mr.token[0].auth === SEC && mr.token[0].f.client_id === ID && !('client_secret' in mr.token[0].f), '시크릿은 Authorization 헤더에 그대로, 본문엔 client_id 만');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === AT, '액세스 토큰 저장');
ok(!JSON.stringify(db.taloric_connections).includes(AT) && !JSON.stringify(db.taloric_connections).includes('secret@example.com') && !JSON.stringify((await call('/connections/list', {})).j).includes(AT), '암호문이고 이메일은 저장하지 않는다');
r = await call('/connections/modrinthread', { kind: 'projects' });
ok(r.j.status === 'projects' && r.j.items.length === 2 && r.j.items[0].title === '큰 모드' && r.j.items[0].updated === '2026-11-01' && r.j.totalDownloads === 5010 && r.j.user === '제작자', '프로젝트(다운로드 많은 순, 빈 이름 제외)');
r = await call('/connections/modrinthread', { kind: 'collections' }); ok(r.j.status === 'collections' && r.j.items[0].count === 2, '컬렉션');
// ---- 쓰기 ----
const P = (b) => call('/connections/modrinthplan', b), R = (p) => call('/connections/modrinthrun', { plan_id: p.j.plan_id, hash: p.j.hash });
let pl = await P({ op: 'edit', project: '큰 모드', summary: '새 한 줄' });
ok(pl.j.status === 'plan' && pl.j.rows[0][1].includes('큰 설명 → 새 한 줄') && mr.writes.length === 0, '고치기 계획은 보여 주기만 한다(아직 안 바뀜)');
r = await R(pl); ok(r.j.ok && mr.writes[0][0] === 'edit' && JSON.stringify(mr.writes[0][1]) === '{"description":"새 한 줄"}', '확인 후 고친다');
r = await R(pl); ok(r.s === 409, '같은 계획은 두 번 못 쓴다');
pl = await P({ op: 'edit', project: '없는 것', title: '새 이름이다' }); ok(pl.j.status === 'blocked', '없는 프로젝트');
pl = await P({ op: 'edit', project: '모드', title: '새 이름이다' }); ok(pl.j.status === 'blocked' && /여러 개/.test(pl.j.why), '이름이 겹치면 고르지 않고 되묻는다');
pl = await P({ op: 'edit', project: 'big-mod' }); ok(pl.j.status === 'blocked', '바꿀 내용이 없으면 막는다');
pl = await P({ op: 'edit', project: 'big-mod', title: 'ab' }); ok(pl.j.status === 'blocked', '이름 길이');
pl = await P({ op: 'version', project: '큰 모드', changelog: '버그 고침' });
ok(pl.j.status === 'plan' && pl.j.rows[1][1] === '1.2.0', '버전 말이 없으면 가장 최근'); r = await R(pl); ok(r.j.ok && mr.writes[1][0] === 'version' && mr.writes[1][1].changelog === '버그 고침', '버전 변경 내용 고치기');
pl = await P({ op: 'version', project: '큰 모드', version: '9.9', changelog: 'x' }); ok(pl.j.status === 'blocked', '없는 버전');
pl = await P({ op: 'create', title: 'Fresh Mod', summary: '새 모드', type: 'plugin' });
ok(pl.j.status === 'plan' && pl.j.rows.some((x) => /초안/.test(x[1])), '만들기 계획'); r = await R(pl);
const cd = mr.writes[2][1]; ok(r.j.ok && r.j.slug === 'fresh-mod' && cd.is_draft === true && cd.slug === 'fresh-mod' && cd.project_type === 'plugin' && Array.isArray(cd.initial_versions) && cd.initial_versions.length === 0, '항상 초안으로 만든다');
pl = await P({ op: 'create', title: '한글만', summary: 'x' }); ok(pl.j.status === 'blocked', '주소를 못 만드는 이름은 영어 이름을 요청');
pl = await P({ op: 'create', title: 'Small', summary: 'x' }); ok(pl.j.status === 'blocked', '내 프로젝트와 주소가 겹치면 막는다');
pl = await P({ op: 'create', title: 'Taken', summary: 'x' }); r = await R(pl); ok(r.j.error === 'rejected', 'Modrinth 가 거절하면 이유 이름');
mr.live = false; r = await call('/connections/modrinthread', { kind: 'projects' }); ok(r.j.error === 'expired', '14일이 지나 401 이면 expired');
mr.live = true;
const lim = await Promise.all(Array.from({ length: 25 }, () => call('/connections/modrinthread', { kind: 'projects' }))); ok(lim.some((x) => x.s === 429), '분당 한도');
r = await call('/connections/put', { service: 'modrinth', token: 'x'.repeat(30) }); ok(r.j.error === 'rejected', '붙여넣기로는 연결되지 않는다');
await call('/connections/remove', { service: 'modrinth' }); r = await call('/connections/modrinthread', { kind: 'projects' }); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('modrinthconn.test.mjs OK (' + n + ')');
