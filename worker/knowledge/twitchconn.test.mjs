// 실행: node worker/knowledge/twitchconn.test.mjs   (Twitch 는 가짜)
import assert from 'node:assert';
import { db, call, install, json, env } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = 'twitchclientid12345', SEC = 'twitchsecret_abcdef', RT = 'twrefresh' + 'z'.repeat(40), seen = { follows: [], live: true };
install(async (url, init, body, h) => {
  const u = new URL(url);
  if (u.hostname === 'id.twitch.tv' && u.pathname === '/oauth2/token') {
    const f = new URLSearchParams(String(init.body));
    if (f.get('client_id') !== ID || f.get('client_secret') !== SEC) return json({ message: 'invalid client' }, 400);
    if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === RT ? json({ access_token: 'TWAT', refresh_token: RT }) : json({ message: 'Invalid refresh token' }, 400);
    return f.get('code') === 'good-code' ? json({ access_token: 'TWAT', refresh_token: RT, scope: ['user:read:follows'] }) : json({}, 400);
  }
  if (u.hostname !== 'api.twitch.tv') return null;
  if (h.authorization !== 'Bearer TWAT' || h['client-id'] !== ID) return json({}, 401);
  if (u.pathname === '/helix/users') return json({ data: [{ id: '4242', login: 'pri', display_name: '프라이', email: 'secret@example.com' }] });
  if (u.pathname === '/helix/streams/followed') { seen.follows.push(u.searchParams.get('user_id')); return json({ data: seen.live ? [{ user_name: '스트리머', user_login: 'streamer', game_name: '게임', title: '<img src=x> 방송', viewer_count: 321, started_at: '2026-12-01T00:00:00Z' }, { user_login: 'x' }] : [] }); }
  return null;
});
let r = await linkOAuth('twitch', ID, SEC);
ok(r.r && r.r.ok && r.r.label === '프라이' && r.authUrl.origin === 'https://id.twitch.tv' && r.authUrl.searchParams.get('scope') === 'user:read:follows', '연결(권한은 팔로우 읽기뿐)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':' + RT && db.taloric_connections[0].meta.uid === '4242' && !JSON.stringify(db.taloric_connections).includes('secret@example.com'), '저장 모양, 이메일은 저장하지 않는다');
r = await call('/connections/twitchlive', {}); ok(r.j.items.length === 1 && r.j.items[0].name === '스트리머' && r.j.items[0].viewers === 321 && r.j.items[0].login === 'streamer' && seen.follows[0] === '4242', '방송 중인 팔로우 채널(이름 없는 줄은 뺀다)');
seen.live = false; r = await call('/connections/twitchlive', {}); ok(r.j.items.length === 0, '아무도 방송 안 하면 빈 목록');
const lim = await Promise.all(Array.from({ length: 25 }, () => call('/connections/twitchlive', {}))); ok(lim.some((x) => x.s === 429), '분당 한도');
await call('/connections/remove', { service: 'twitch' }); r = await call('/connections/twitchlive', {}); ok(r.j.error === 'unlinked', '해제');
console.log('twitchconn.test.mjs OK (' + n + ')');
