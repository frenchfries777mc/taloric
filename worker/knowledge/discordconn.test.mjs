// 실행: node worker/knowledge/discordconn.test.mjs   (Discord 는 가짜)
// 웹훅 연결(주소 모양, 다른 사이트 거절), 보내기 계획·실행(카드 한 번만, 지문, 멘션 막기), 2000자, 한도, 주소 비노출.
import assert from 'node:assert';
import { db, call, install, json, uid } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const HOOK = 'https://discord.com/api/webhooks/123456789012345678/' + 'aB3-_'.repeat(13), SECRET = 'aB3-_'.repeat(13);
const dc = { posts: [], gets: 0 };
install(async (url, init) => {
  if (!url.startsWith('https://discord.com/api/webhooks/')) return null;
  if (!url.startsWith(HOOK)) return json({ message: 'Unknown Webhook' }, 404);
  if (init.method === 'GET') { dc.gets++; return json({ id: '123456789012345678', name: '공지방', token: SECRET, channel_id: '1' }); }
  dc.posts.push({ url, body: JSON.parse(init.body) }); return json({ id: '9' });
});
let r = await call('/connections/put', { service: 'discord', token: 'https://evil.test/api/webhooks/123456789012345678/' + SECRET }); ok(r.j.error === 'rejected' && dc.gets === 0, '다른 사이트 주소는 부르지도 않고 거절');
r = await call('/connections/put', { service: 'discord', token: 'https://discord.com/api/webhooks/123456789012345678/' + 'x'.repeat(65) }); ok(r.j.error === 'rejected', '없는 웹훅');
r = await call('/connections/put', { service: 'discord', token: HOOK }); ok(r.j.ok && r.j.label === '공지방', '연결(웹훅 이름이 표시 이름)');
ok(!JSON.stringify(db.taloric_connections).includes(SECRET) && !JSON.stringify((await call('/connections/list', {})).j).includes(SECRET), '주소는 암호문으로만, 목록에 없다');
r = await call('/connections/discordplan', { text: '  ' }); ok(r.j.status === 'blocked', '빈 글');
r = await call('/connections/discordplan', { text: 'x'.repeat(2001) }); ok(r.j.status === 'blocked' && /2000/.test(r.j.why), '2000자 넘으면 막는다');
r = await call('/connections/discordplan', { text: '@everyone 모여요\n링크 https://example.com' }); const pl = r.j;
ok(pl.status === 'plan' && pl.to === '공지방' && dc.posts.length === 0 && !JSON.stringify(pl).includes(SECRET), '카드: 누르기 전엔 보내지 않는다, 주소는 안 보인다');
r = await call('/connections/discordrun', { plan_id: pl.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && dc.posts.length === 0, '지문이 다르면 거절');
r = await call('/connections/discordrun', { plan_id: pl.plan_id, hash: pl.hash }); ok(r.j.ok && r.j.to === '공지방' && dc.posts.length === 1 && dc.posts[0].body.content.startsWith('@everyone') && JSON.stringify(dc.posts[0].body.allowed_mentions) === '{"parse":[]}', '보내기(멘션 알림은 막는다)');
r = await call('/connections/discordrun', { plan_id: pl.plan_id, hash: pl.hash }); ok(r.s === 409 && dc.posts.length === 1, '두 번 눌러도 한 번만');
r = await call('/connections/discordplan', { text: '나중에' }); const pl2 = r.j;
await call('/connections/put', { service: 'discord', token: HOOK });
r = await call('/connections/discordrun', { plan_id: pl2.plan_id, hash: pl2.hash }); ok(r.j.error === 'changed' && dc.posts.length === 1, '그새 연결을 바꿨으면 계획은 못 쓴다');
db.taloric_conn_log.push(...Array.from({ length: 20 }, () => ({ user_id: uid, service: 'discord', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/discordplan', { text: '한도' }); ok(r.s === 429, '하루 한도');
ok(!JSON.stringify(db.taloric_plans).includes(SECRET) && !JSON.stringify(db.taloric_conn_log).includes(SECRET), '계획과 기록에 주소가 없다');
await call('/connections/remove', { service: 'discord' }); r = await call('/connections/discordplan', { text: 'a' }); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('discordconn.test.mjs OK (' + n + ')');
