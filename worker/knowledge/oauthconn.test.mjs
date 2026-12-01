// 실행: node worker/knowledge/oauthconn.test.mjs   (Notion, Dropbox, Discord, Steam 은 가짜. 실제로는 아무데도 부르지 않는다)
// 로그인+허용 연결: 앱 정보(관리자만, 암호문), 로그인 주소(state, 안 준비됐을 때 409), 돌아오는 길(state 서명·만료·취소·코드 교환), 표가 토큰을 평문으로 안 싣는지, 끝내기(본인+st), 저장 모양, Steam OpenID 되묻기.
import assert from 'node:assert';
import w from './worker.js';
import { db, call, install, json, uid, env } from './connfake.mjs';
import { loadToken, decrypt } from './connections.js';
import { sign } from './github.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const W = 'https://w.test', NEXT = 'https://taloric.frenchfries777.com/connect.html';
db.taloric_oauth_apps = [];
const ID = '76561198000000001', SECRET = 'nsec_' + 'Zz9'.repeat(8), CID = '11111111-2222-4333-8444-555555555555';
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const seen = { tokenCalls: [], steamCheck: 0, steamValid: true };
const deps = { rest: null, authUser: null, isAdmin: null, reply: null, originOk: (o) => /frenchfries777\.com$/.test(o) };
install(async (url, init, body, h, method) => {
  const u = new URL(url);
  if (u.hostname === 'api.notion.com' && u.pathname === '/v1/oauth/token') {
    seen.tokenCalls.push({ svc: 'notion', auth: h.authorization, body, ct: h['content-type'], ver: h['notion-version'] });
    if (h.authorization !== 'Basic ' + btoa(CID + ':' + SECRET) || body.code !== 'good-code') return json({ error: 'invalid_grant' }, 400);
    return json({ access_token: 'ntn_OAUTHTOKEN1234567890abcdef', refresh_token: null, bot_id: 'b', workspace_name: '우리 팀' });
  }
  if (u.hostname === 'api.notion.com' && u.pathname === '/v1/users/me') return json({ object: 'user', type: 'bot', name: '타로릭', bot: { workspace_name: '우리 팀' } });
  if (u.hostname === 'api.dropboxapi.com' && u.pathname === '/oauth2/token') {
    const f = new URLSearchParams(String(init.body));
    seen.tokenCalls.push({ svc: 'dropbox', f: Object.fromEntries(f) });
    if (f.get('grant_type') === 'refresh_token') return json({ access_token: 'sl.' + 'a'.repeat(60) });
    if (f.get('code') === 'rate-code') { seen.rate = (seen.rate || 0) + 1; return seen.rate < 3 ? json({ error: 'request_has_been_rate_limited_see_drl_fs' }, 429) : json({ access_token: 'sl.' + 'a'.repeat(60), refresh_token: 'R'.repeat(64), account_id: 'x' }); }
    return f.get('code') === 'good-code' && f.get('client_secret') === 'dbxsecret123456' ? json({ access_token: 'sl.' + 'a'.repeat(60), refresh_token: 'R'.repeat(64), account_id: 'x' }) : json({}, 400);
  }
  if (u.hostname === 'api.dropboxapi.com' && u.pathname === '/2/users/get_current_account') return seen.dbxFail ? json({ error: 'x' }, 403) : json({ name: { display_name: '드롭 사람' } });
  if (u.hostname === 'oauth2.googleapis.com' && u.pathname === '/token') {
    const f = new URLSearchParams(String(init.body)); seen.tokenCalls.push({ svc: 'google', f: Object.fromEntries(f) });
    if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === 'G'.repeat(50) ? json({ access_token: 'ya29.x', scope: 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/documents' }) : json({}, 400);
    return f.get('code') === 'good-code' && f.get('client_secret') === 'GOCSPX-secret12345' ? json({ access_token: 'ya29.x', refresh_token: 'G'.repeat(50), scope: 'x' }) : json({}, 400);
  }
  if (u.hostname === 'discord.com' && u.pathname === '/api/oauth2/token') {
    const f = new URLSearchParams(String(init.body)); seen.tokenCalls.push({ svc: 'discord', f: Object.fromEntries(f), ct: h['content-type'] });
    return f.get('code') === 'good-code' ? json({ access_token: 'x', webhook: { id: '123456789012345678', token: 'T'.repeat(68), url: 'https://discord.com/api/webhooks/123456789012345678/' + 'T'.repeat(68), name: 'Taloric' } }) : json({}, 400);
  }
  if (u.hostname === 'discord.com' && u.pathname.startsWith('/api/webhooks/')) return json({ id: '123456789012345678', name: '공지 채널 웹훅' });
  if (u.hostname === 'steamcommunity.com' && u.pathname === '/openid/login' && method === 'POST') { seen.steamCheck++; seen.steamBody = new URLSearchParams(String(init.body)); return new Response('ns:http://specs.openid.net/auth/2.0\nis_valid:' + (seen.steamValid ? 'true' : 'false') + '\n'); }
  if (u.hostname === 'steamcommunity.com') {
    if (u.pathname.endsWith('/games')) return new Response('<gamesList><games><game><appID>1</appID><name><![CDATA[Alpha]]></name></game></games></gamesList>');
    return new Response('<profile><steamID64>' + ID + '</steamID64><steamID><![CDATA[프라이]]></steamID><privacyState>public</privacyState></profile>');
  }
  return null;
});
const get = (path) => w.fetch(new Request(W + path, { method: 'GET', headers: { 'cf-connecting-ip': '9.9.9.' + (n % 200) } }), env, { waitUntil() {} });
const stateOf = async (o) => sign(env, { k: 'oauth', u: uid, ...o }, 900);

// ── 앱 정보: 관리자만, 암호문 ──
let r = await call('/connections/list', {});
ok(r.j.available.find((x) => x.service === 'notion').oauth === 'setup' && r.j.available.find((x) => x.service === 'steam').oauth === 'ready' && !r.j.available.find((x) => x.service === 'kaggle').oauth && r.j.admin === false, '처음: Notion 은 준비 필요, Steam 은 바로, Kaggle 은 로그인 방식 아님');
r = await call('/connections/oauthapp', { service: 'notion', client_id: CID, client_secret: SECRET }); ok(r.s === 403, '관리자가 아니면 앱 정보를 못 넣는다');
env.ADMIN_USER_IDS = uid;
r = await call('/connections/oauthapp', { service: 'steam', client_id: CID, client_secret: SECRET }); ok(r.s === 400, 'Steam 은 앱 정보가 필요 없다');
r = await call('/connections/oauthapp', { service: 'notion', client_id: 'a b', client_secret: SECRET }); ok(r.s === 400, '이상한 모양은 거절');
r = await call('/connections/start-nope', {}); ok(r.s === 405, '없는 길');
r = await call('/connections/oauthstart', { service: 'notion', st_hash: await sha('s'), next: NEXT }); ok(r.s === 409 && r.j.error === 'unconfigured', '앱 정보가 없으면 409');
r = await call('/connections/oauthapp', { service: 'notion', client_id: CID, client_secret: SECRET }); ok(r.s === 200 && r.j.ok, '관리자가 넣는다');
ok(db.taloric_oauth_apps.length === 1 && !JSON.stringify(db.taloric_oauth_apps).includes(SECRET) && (await decrypt(env, db.taloric_oauth_apps[0].secret_enc)) === SECRET, '시크릿은 암호문으로만 저장');
r = await call('/connections/list', {}); ok(r.j.admin === true && r.j.available.find((x) => x.service === 'notion').oauth === 'ready' && !JSON.stringify(r.j).includes(SECRET), '이제 준비됨, 목록에 시크릿이 없다');
await call('/connections/oauthapp', { service: 'dropbox', client_id: 'dbxkey123456789', client_secret: 'dbxsecret123456' });
await call('/connections/oauthapp', { service: 'discord', client_id: '123456789012345678', client_secret: 'dcsecret_abcdef-1234' });

// ── 로그인 주소 ──
const stv = 'ab'.repeat(12), h = await sha(stv);
r = await call('/connections/oauthstart', { service: 'notion', st_hash: 'zz', next: NEXT }); ok(r.s === 400, 'st_hash 모양');
r = await call('/connections/oauthstart', { service: 'kaggle', st_hash: h, next: NEXT }); ok(r.s === 400, '로그인 방식이 없는 서비스');
r = await call('/connections/oauthstart', { service: 'notion', st_hash: h, next: NEXT });
const nu = new URL(r.j.url), q = nu.searchParams;
ok(nu.origin + nu.pathname === 'https://api.notion.com/v1/oauth/authorize' && q.get('client_id') === CID && q.get('response_type') === 'code' && q.get('owner') === 'user' && q.get('redirect_uri') === W + '/connections/callback' && q.get('state').includes('.') && !r.j.url.includes(SECRET), 'Notion 로그인 주소');
const du = new URL((await call('/connections/oauthstart', { service: 'dropbox', st_hash: h, next: NEXT })).j.url), cu = new URL((await call('/connections/oauthstart', { service: 'discord', st_hash: h, next: NEXT })).j.url);
ok(du.searchParams.get('token_access_type') === 'offline' && cu.searchParams.get('scope') === 'webhook.incoming' && du.origin === 'https://www.dropbox.com' && cu.origin === 'https://discord.com', 'Dropbox 는 오프라인, Discord 는 웹훅 범위');

// ── 돌아오는 길 ──
const state = q.get('state');
let res = await get('/connections/callback?state=bad&code=x'); ok(res.status === 400, '서명이 틀린 state 는 거절');
res = await get('/connections/callback?state=' + encodeURIComponent(await sign(env, { k: 'oauth', u: uid, s: 'notion', h, n: NEXT }, -5)) + '&code=good-code'); ok(res.status === 400, '만료된 state 는 거절');
res = await get('/connections/callback?state=' + encodeURIComponent(await sign(env, { k: 'conn', u: uid, s: 'notion', h, n: NEXT }, 900)) + '&code=good-code'); ok(res.status === 400, '다른 종류 state 는 거절(GitHub state 를 못 쓴다)');
res = await get('/connections/callback?state=' + encodeURIComponent(state) + '&error=access_denied'); ok(res.status === 302 && res.headers.get('location') === NEXT + '#oacb=err_cancel', '취소하면 취소로 돌아간다');
res = await get('/connections/callback?state=' + encodeURIComponent(state) + '&code=wrong'); ok(res.headers.get('location').startsWith(NEXT + '#oacb=err_code'), '코드가 틀리면 실패로');
res = await get('/connections/callback?state=' + encodeURIComponent(state) + '&code=good-code');
const loc = res.headers.get('location'), ticket = loc.split('#oacb=')[1];
ok(res.status === 302 && loc.startsWith(NEXT + '#oacb=v1.') && !loc.includes('OAUTHTOKEN') && res.headers.get('cache-control') === 'no-store', '성공하면 암호문 표만 돌려보낸다(토큰 평문 없음)');
const tc = seen.tokenCalls.find((x) => x.svc === 'notion' && x.body.code === 'good-code');
ok(tc.ct === 'application/json' && tc.body.grant_type === 'authorization_code' && tc.body.redirect_uri === W + '/connections/callback' && tc.ver, 'Notion 토큰 요청 모양(Basic, JSON, 버전 머리글)');
ok(db.taloric_connections.length === 0, '돌아오기만으로는 아직 저장하지 않는다');

// ── 끝내기 ──
r = await call('/connections/oauthfinish', { ticket, st: 'cd'.repeat(12) }); ok(r.s === 403 && db.taloric_connections.length === 0, '다른 브라우저(st 불일치)는 거절 → 남이 만든 주소로 내 계정에 연결 못 함');
r = await call('/connections/oauthfinish', { ticket: ticket.slice(0, -4) + 'AAAA', st: stv }); ok(r.s === 410 && db.taloric_connections.length === 0, '바꾼 표는 거절');
r = await call('/connections/oauthfinish', { ticket: 'nope', st: stv }); ok(r.s === 400, '모양이 틀린 표');
r = await call('/connections/oauthfinish', { ticket, st: stv });
ok(r.s === 200 && r.j.ok && r.j.service === 'notion' && r.j.label === '우리 팀', '끝내기 성공');
const L = await loadToken(env, { rest: (e, p, i) => fetch(e.SUPABASE_URL + '/rest/v1/' + p, { ...(i || {}), body: i && i.body ? JSON.stringify(i.body) : undefined, headers: { ...((i && i.headers) || {}) } }).then((x) => x.json()) }, uid, 'notion');
ok(L && L.token === 'ntn_OAUTHTOKEN1234567890abcdef' && !JSON.stringify(db.taloric_connections).includes('OAUTHTOKEN'), '기존 틀(taloric_connections, loadToken)에 암호문으로 저장됐다');
r = await call('/connections/list', {}); ok(r.j.items.length === 1 && r.j.items[0].service === 'notion' && !JSON.stringify(r.j).includes('OAUTHTOKEN'), '목록에 토큰이 없다');

// ── Dropbox: 앱키:시크릿:리프레시 ──
db.taloric_connections.length = 0;
const dstate = new URL((await call('/connections/oauthstart', { service: 'dropbox', st_hash: h, next: NEXT })).j.url).searchParams.get('state');
res = await get('/connections/callback?state=' + encodeURIComponent(dstate) + '&code=good-code');
r = await call('/connections/oauthfinish', { ticket: res.headers.get('location').split('#oacb=')[1], st: stv });
ok(r.s === 200 && r.j.label === '드롭 사람', 'Dropbox 연결 끝');
const dl = await decrypt(env, db.taloric_connections[0].tok_enc);
ok(dl === 'dbxkey123456789:dbxsecret123456:' + 'R'.repeat(64), 'Dropbox 는 앱키:앱시크릿:리프레시토큰 모양으로 저장(dropboxconn 이 읽는 모양)');

// 서비스가 「요청이 몰렸다」고 하면 잠깐 쉬었다 다시 부른다(두 번 막혀도 세 번째에 연결)
res = await get('/connections/callback?state=' + encodeURIComponent(dstate) + '&code=rate-code');
ok(/#oacb=v1\./.test(res.headers.get('location')) && seen.rate === 3, '요청이 몰려 막히면 다시 시도해서 연결된다');

seen.dbxFail = true;
res = await get('/connections/callback?state=' + encodeURIComponent(dstate) + '&code=good-code');
ok(/#oacb=v1\./.test(res.headers.get('location')), '계정 이름을 못 읽어도(권한 부족) Dropbox 연결은 끝난다');
r = await call('/connections/oauthfinish', { ticket: res.headers.get('location').split('#oacb=')[1], st: stv });
ok(r.s === 200 && r.j.label === 'Dropbox', '이름 대신 Dropbox 로 표시');
seen.dbxFail = false;

// ── Discord: 웹훅 주소 ──
db.taloric_connections.length = 0;
const cstate = new URL((await call('/connections/oauthstart', { service: 'discord', st_hash: h, next: NEXT })).j.url).searchParams.get('state');
res = await get('/connections/callback?state=' + encodeURIComponent(cstate) + '&code=good-code');
r = await call('/connections/oauthfinish', { ticket: res.headers.get('location').split('#oacb=')[1], st: stv });
ok(r.s === 200 && r.j.label === '공지 채널 웹훅' && (await decrypt(env, db.taloric_connections[0].tok_enc)).startsWith('https://discord.com/api/webhooks/123456789012345678/'), 'Discord 웹훅 연결');
ok(seen.tokenCalls.find((x) => x.svc === 'discord').ct === 'application/x-www-form-urlencoded', 'Discord 는 폼 방식');

// ── Google: 클라이언트ID:시크릿:리프레시토큰 ──
db.taloric_connections.length = 0;
const GID = 'abc123-xyz.apps.googleusercontent.com';
await call('/connections/oauthapp', { service: 'google', client_id: GID, client_secret: 'GOCSPX-secret12345' });
const gu = new URL((await call('/connections/oauthstart', { service: 'google', st_hash: h, next: NEXT })).j.url);
ok(gu.origin + gu.pathname === 'https://accounts.google.com/o/oauth2/v2/auth' && gu.searchParams.get('access_type') === 'offline' && gu.searchParams.get('prompt') === 'consent' && gu.searchParams.get('scope').includes('documents') && !gu.searchParams.get('scope').includes('gmail'), 'Google 로그인 주소(오프라인, Gmail 은 요청하지 않는다)');
res = await get('/connections/callback?state=' + encodeURIComponent(gu.searchParams.get('state')) + '&code=good-code');
r = await call('/connections/oauthfinish', { ticket: res.headers.get('location').split('#oacb=')[1], st: stv });
ok(r.s === 200 && r.j.label === 'Google · Drive, Docs' && (await decrypt(env, db.taloric_connections[0].tok_enc)) === GID + ':GOCSPX-secret12345:' + 'G'.repeat(50), 'Google 연결: 허용된 권한만 라벨에, googleconn 이 읽는 모양으로 저장');

// ── Steam OpenID ──
db.taloric_connections.length = 0;
r = await call('/connections/oauthstart', { service: 'steam', st_hash: h, next: NEXT });
const su = new URL(r.j.url), sq = su.searchParams, rt = sq.get('openid.return_to');
ok(su.origin + su.pathname === 'https://steamcommunity.com/openid/login' && sq.get('openid.mode') === 'checkid_setup' && rt.startsWith(W + '/connections/callback?state='), 'Steam 로그인 주소(앱 등록 없음)');
const sstate = new URL(rt).searchParams.get('state');
const sparams = (o) => new URLSearchParams({ 'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'id_res', 'openid.return_to': rt, 'openid.claimed_id': 'https://steamcommunity.com/openid/id/' + ID, 'openid.identity': 'https://steamcommunity.com/openid/id/' + ID, 'openid.sig': 'x', 'openid.signed': 'y', 'state': sstate, ...o }).toString();
seen.steamValid = false;
res = await get('/connections/callback?' + sparams({})); ok(res.headers.get('location').startsWith(NEXT + '#oacb=err_code') && seen.steamCheck === 1, 'Steam 이 아니라고 하면 실패');
seen.steamValid = true;
res = await get('/connections/callback?' + sparams({ 'openid.claimed_id': 'https://evil.test/openid/id/' + ID })); ok(res.headers.get('location').startsWith(NEXT + '#oacb=err_code') && seen.steamCheck === 1, '다른 사이트의 신원은 Steam 에 묻기 전에 거절');
res = await get('/connections/callback?' + sparams({ 'openid.return_to': 'https://evil.test/x' })); ok(res.headers.get('location').startsWith(NEXT + '#oacb=err_code') && seen.steamCheck === 1, '돌아온 주소가 우리 것이 아니면 거절');
res = await get('/connections/callback?' + sparams({ 'openid.mode': 'cancel' })); ok(res.headers.get('location') === NEXT + '#oacb=err_cancel', 'Steam 에서 취소');
res = await get('/connections/callback?' + sparams({}));
ok(seen.steamCheck === 2 && seen.steamBody.get('openid.mode') === 'check_authentication' && seen.steamBody.get('openid.sig') === 'x' && !seen.steamBody.has('state'), 'Steam 에 openid.* 만 check_authentication 으로 되묻는다');
r = await call('/connections/oauthfinish', { ticket: res.headers.get('location').split('#oacb=')[1], st: stv });
ok(r.s === 200 && r.j.label === '프라이' && (await decrypt(env, db.taloric_connections[0].tok_enc)) === ID, 'Steam ID 가 저장된다');

console.log('oauthconn.test.mjs OK (' + n + ')');
