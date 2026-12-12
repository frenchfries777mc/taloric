// 실행: node worker/knowledge/slackconn.test.mjs   (Slack 은 가짜)
import assert from 'node:assert';
import { db, call, install, json, env } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = '1234567890.1234567890', SEC = 'slacksecret0123456789abcdef', TOK = 'xoxp-1111-2222-3333-abcdef', seen = { calls: [], oauth: null };
install(async (url, init, body, h) => {
  const u = new URL(url);
  if (u.hostname === 'slack.com' && u.pathname === '/api/oauth.v2.access') {
    const f = new URLSearchParams(String(init.body)); seen.oauth = Object.fromEntries(f);
    return f.get('code') === 'good-code' && f.get('client_secret') === SEC ? json({ ok: true, access_token: 'xoxb-bot', authed_user: { id: 'UAAA1', access_token: TOK } }) : json({ ok: false, error: 'invalid_code' });
  }
  if (u.hostname !== 'slack.com' || !u.pathname.startsWith('/api/')) return null;
  const m = u.pathname.slice(5); seen.calls.push(m);
  if (h.authorization !== 'Bearer ' + TOK) return json({ ok: false, error: 'invalid_auth' });
  if (m === 'auth.test') return json({ ok: true, team: '우리 팀', user: 'pri' });
  if (m === 'users.conversations') return json({ ok: true, channels: [{ id: 'C111', name: 'general' }, { id: 'G222', name: 'dev-team' }, { id: 'bad', name: 'x' }] });
  if (m === 'conversations.history') return u.searchParams.get('channel') === 'C111'
    ? json({ ok: true, messages: [{ type: 'message', user: 'UAAA2', text: '두 번째 <@UAAA1> 확인 <https://a.test|링크> <!here>', ts: '1700000002.0' }, { type: 'message', user: 'UAAA1', text: '첫 번째 글', ts: '1700000001.0' }, { type: 'message', subtype: 'channel_join', user: 'UAAA3', text: '입장', ts: '1' }, { type: 'message', user: 'UAAA9', text: '', ts: '2' }] })
    : json({ ok: true, messages: [] });
  if (m === 'users.info') return json({ ok: true, user: { name: 'u', real_name: '실명' + u.searchParams.get('user'), profile: { display_name: u.searchParams.get('user') === 'UAAA2' ? '영희' : '' } } });
  return null;
});
let r = await linkOAuth('slack', ID, SEC);
ok(r.r && r.r.ok && r.r.label === '우리 팀 · pri' && r.authUrl.origin === 'https://slack.com' && r.authUrl.searchParams.get('user_scope') === 'channels:read,groups:read,channels:history,groups:history,users:read' && !r.authUrl.searchParams.get('scope'), '연결(사용자 권한, 읽기만, DM 권한 없음)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === TOK && !JSON.stringify(db.taloric_connections).includes(TOK), '사용자 토큰을 암호문으로 저장(봇 토큰은 저장하지 않는다)');
r = await call('/connections/slackread', { channel: '#General', hours: 12 });
ok(r.j.status === 'ok' && r.j.channel === 'general' && r.j.hours === 12 && r.j.items.length === 2 && r.j.items[0].text === '첫 번째 글' && r.j.items[0].who === '실명UAAA1', '채널 대화(오래된 것부터, 입장 알림·빈 글은 뺀다)');
ok(r.j.items[1].who === '영희' && r.j.items[1].text === '두 번째 @실명UAAA1 확인 링크 @here', '이름·링크·멘션을 읽기 좋게');
r = await call('/connections/slackread', { channel: 'dev' }); ok(r.j.status === 'ok' && r.j.channel === 'dev-team' && r.j.items.length === 0, '이름 일부로도 찾는다(들어가 있는 채널 안에서만)');
r = await call('/connections/slackread', { channel: '없는채널' }); ok(r.j.status === 'nochan' && r.j.channels.join() === 'general,dev-team', '못 찾으면 채널 이름 목록');
r = await call('/connections/slackread', {}); ok(r.j.status === 'nochan', '채널을 안 말하면 목록');
r = await call('/connections/slackread', { channel: 'general', hours: 99999 }); ok(r.j.hours === 168, '기간은 7일까지');
ok(!seen.calls.some((x) => /^(chat\.|reactions\.|conversations\.(create|invite|join|open)|files\.)/.test(x)) && !seen.calls.includes('im.list'), '읽기 말고 부른 것이 없다');
const lim = await Promise.all(Array.from({ length: 15 }, () => call('/connections/slackread', {}))); ok(lim.some((x) => x.s === 429), '분당 한도');
r = await call('/connections/put', { service: 'slack', token: 'xoxp-bad-token-0000000' }); ok(r.j.error === 'rejected', '틀린 토큰은 거절');
await call('/connections/remove', { service: 'slack' }); r = await call('/connections/slackread', {}); ok(r.j.error === 'unlinked', '해제');
const bad = await linkOAuth('slack', ID, SEC, 'wrong'); ok(bad.err && /err_code\.invalid_code/.test(bad.err), 'Slack 이 200 으로 준 실패(ok:false)도 실패 이유가 남는다');
console.log('slackconn.test.mjs OK (' + n + ')');
