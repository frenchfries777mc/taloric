// 실행: node worker/knowledge/kakaoconn.test.mjs   (카카오는 가짜)
import assert from 'node:assert';
import { db, call, install, json, env, uid } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = 'a'.repeat(32), SEC = 'b1'.repeat(16), RT = 'kakaorefresh' + 'x'.repeat(40), seen = { sent: [], rotate: false, scopeOn: true };
install(async (url, init, body, h) => {
  const u = new URL(url);
  if (u.hostname === 'kauth.kakao.com' && u.pathname === '/oauth/token') {
    const f = new URLSearchParams(String(init.body));
    if (f.get('client_id') !== ID || f.get('client_secret') !== SEC) return json({ error: 'invalid_client' }, 401);
    if (f.get('grant_type') === 'refresh_token') return [RT, 'NEW' + RT].includes(f.get('refresh_token')) ? json({ access_token: 'KAT', expires_in: 43199, ...(seen.rotate ? { refresh_token: 'NEW' + RT } : {}) }) : json({ error: 'invalid_grant' }, 400);
    return f.get('code') === 'good-code' ? json({ access_token: 'KAT', refresh_token: RT, refresh_token_expires_in: 5184000 }) : json({ error: 'invalid_grant' }, 400);
  }
  if (u.hostname !== 'kapi.kakao.com') return null;
  if (h.authorization !== 'Bearer KAT') return json({ code: -401 }, 401);
  if (u.pathname === '/v1/user/access_token_info') return json({ id: 123456789, expires_in: 100 });
  if (u.pathname === '/v2/api/talk/memo/default/send') { if (!seen.scopeOn) return json({ code: -3 }, 403); seen.sent.push(JSON.parse(new URLSearchParams(String(init.body)).get('template_object'))); return json({ result_code: 0 }); }
  return null;
});
let r = await linkOAuth('kakao', ID, SEC);
ok(r.r && r.r.ok && r.authUrl.origin === 'https://kauth.kakao.com' && r.authUrl.searchParams.get('scope') === 'talk_message', '연결(권한은 메시지 전송뿐)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':' + RT && !JSON.stringify(db.taloric_connections).includes('123456789'), '저장 모양, 회원번호는 저장하지 않는다');
r = await call('/connections/kakaoplan', { text: '  ' }); ok(r.j.status === 'blocked', '빈 글');
r = await call('/connections/kakaoplan', { text: 'x'.repeat(201) }); ok(r.j.status === 'blocked', '200자 초과');
r = await call('/connections/kakaoplan', { text: '오늘 8시에 모여요' }); const pl = r.j; ok(pl.status === 'plan' && seen.sent.length === 0, '카드: 누르기 전엔 보내지 않는다');
r = await call('/connections/kakaorun', { plan_id: pl.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && seen.sent.length === 0, '지문이 다르면 거절');
seen.rotate = true; r = await call('/connections/kakaorun', { plan_id: pl.plan_id, hash: pl.hash });
ok(r.j.ok && seen.sent.length === 1 && seen.sent[0].object_type === 'text' && seen.sent[0].text === '오늘 8시에 모여요', '보내기 실행(나에게 text 템플릿)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':NEW' + RT, '새 리프레시 토큰이 오면 바꿔 저장');
r = await call('/connections/kakaorun', { plan_id: pl.plan_id, hash: pl.hash }); ok(r.s === 409 && seen.sent.length === 1, '두 번 눌러도 한 번만');
seen.scopeOn = false; r = await call('/connections/kakaoplan', { text: '또' }); const p2 = r.j; r = await call('/connections/kakaorun', { plan_id: p2.plan_id, hash: p2.hash }); ok(r.j.error === 'denied', '동의항목이 꺼져 있으면(403) denied');
db.taloric_conn_log.push(...Array.from({ length: 20 }, () => ({ user_id: uid, service: 'kakao', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/kakaoplan', { text: '한도' }); ok(r.s === 429, '하루 한도');
await call('/connections/remove', { service: 'kakao' }); r = await call('/connections/kakaoplan', { text: 'a' }); ok(r.j.error === 'unlinked', '해제');
console.log('kakaoconn.test.mjs OK (' + n + ')');
