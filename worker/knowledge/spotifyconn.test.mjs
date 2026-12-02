// 실행: node worker/knowledge/spotifyconn.test.mjs   (Spotify 는 가짜. 실제로는 아무데도 부르지 않는다)
// 로그인+허용 연결(리프레시 토큰 저장 모양), 지금 듣는 곡, 아무것도 안 들을 때(204), 최근 곡, 새 리프레시 토큰 바꿔 저장, 토큰 비노출, 한도.
import assert from 'node:assert';
import { db, call, install, json, uid } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
import { env } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = 'spotclientid123', SEC = 'spotsecret_456789', RT = 'RT' + 'a1'.repeat(20);
const sp = { token: [], now: 'playing', refreshed: 0, rotate: false, me: 200 };
install(async (url, init, body, h) => {
  const u = new URL(url), f = u.hostname === 'accounts.spotify.com' ? new URLSearchParams(String(init.body)) : null;
  if (u.hostname === 'accounts.spotify.com' && u.pathname === '/api/token') {
    sp.token.push({ auth: h.authorization, f: Object.fromEntries(f) });
    if (h.authorization !== 'Basic ' + btoa(ID + ':' + SEC)) return json({ error: 'invalid_client' }, 401);
    if (f.get('grant_type') === 'refresh_token') { sp.refreshed++; return [RT, 'NEW' + RT].includes(f.get('refresh_token')) ? json({ access_token: 'AT-' + sp.refreshed, ...(sp.rotate ? { refresh_token: 'NEW' + RT } : {}) }) : json({ error: 'invalid_grant' }, 400); }
    return f.get('code') === 'good-code' ? json({ access_token: 'AT-0', refresh_token: RT, scope: 'x' }) : json({ error: 'invalid_grant' }, 400);
  }
  if (u.hostname !== 'api.spotify.com') return null;
  if (!/^Bearer AT-\d+$/.test(h.authorization || '')) return json({}, 401);
  if (u.pathname === '/v1/me') return sp.me === 200 ? json({ id: 'u1', display_name: '프라이', email: 'secret@example.com' }) : json({ error: 'x' }, sp.me);
  if (u.pathname === '/v1/me/player/currently-playing') return sp.now === 'none' ? new Response(null, { status: 204 }) : sp.now === 'ad' ? json({ is_playing: true, item: null }) : json({ is_playing: sp.now === 'playing', progress_ms: 65000, item: { name: '노래', artists: [{ name: '가수' }, { name: '게스트' }], album: { name: '앨범' }, duration_ms: 200000, external_urls: { spotify: 'https://open.spotify.com/track/1' } } });
  if (u.pathname === '/v1/me/player/recently-played') return json({ items: [{ played_at: '2026-12-01T00:00:00Z', track: { name: '어제 노래', artists: [{ name: '가수' }], album: { name: 'A' }, duration_ms: 1000 } }, { track: null }] });
  return null;
});
let r = await linkOAuth('spotify', ID, SEC);
ok(r.r && r.r.ok && r.r.label === '프라이' && r.authUrl.searchParams.get('scope').includes('user-read-currently-playing') && r.authUrl.origin === 'https://accounts.spotify.com', '로그인 주소와 연결(표시 이름이 이름표)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':' + RT, '앱ID:앱시크릿:리프레시토큰 모양으로 저장');
ok(!JSON.stringify(db.taloric_connections).includes(RT) && !JSON.stringify(db.taloric_connections).includes('secret@example.com') && !JSON.stringify((await call('/connections/list', {})).j).includes(RT), '암호문이고 이메일은 저장하지 않는다');
r = await call('/connections/spotifyread', { kind: 'now' });
ok(r.j.status === 'playing' && r.j.track.name === '노래' && r.j.track.artists === '가수, 게스트' && r.j.track.seconds === 200 && r.j.progress === 65 && r.j.track.url.startsWith('https://open.spotify.com/'), '지금 듣는 곡');
sp.now = 'paused'; r = await call('/connections/spotifyread', { kind: 'now' }); ok(r.j.status === 'paused', '일시정지');
sp.now = 'none'; r = await call('/connections/spotifyread', { kind: 'now' }); ok(r.j.status === 'none', '아무것도 안 들을 때(204)');
sp.now = 'ad'; r = await call('/connections/spotifyread', { kind: 'now' }); ok(r.j.status === 'none', '곡 정보가 없는 구간(광고)');
r = await call('/connections/spotifyread', { kind: 'recent' }); ok(r.j.status === 'recent' && r.j.items.length === 1 && r.j.items[0].name === '어제 노래', '최근 곡(빈 줄은 뺀다)');
sp.rotate = true; await call('/connections/spotifyread', { kind: 'now' });
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':NEW' + RT && db.taloric_connections[0].rev === 1, '서비스가 새 리프레시 토큰을 주면 바꿔 저장(연결 번호는 그대로)');
const lim = await Promise.all(Array.from({ length: 25 }, () => call('/connections/spotifyread', { kind: 'now' }))); ok(lim.some((x) => x.s === 429), '분당 한도');
r = await call('/connections/put', { service: 'spotify', token: 'x'.repeat(30) }); ok(r.j.error === 'rejected', '붙여넣기로는 연결되지 않는다');
await call('/connections/remove', { service: 'spotify' }); r = await call('/connections/spotifyread', { kind: 'now' }); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
sp.me = 403; db.taloric_conn_log.length = 0; r = await linkOAuth('spotify', ID, SEC); ok(r.err && /err_check/.test(r.err) && db.taloric_connections.length === 0, '개발 모드 앱이 허용하지 않은 계정(403)은 연결하지 않는다');
console.log('spotifyconn.test.mjs OK (' + n + ')');
