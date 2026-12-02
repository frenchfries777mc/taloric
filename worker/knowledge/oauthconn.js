// 서비스 연결을 「로그인 → 허용」으로 한다(/connections/oauthstart, oauthfinish, oauthapp, 그리고 서비스가 브라우저를 돌려보내는 GET /connections/callback).
// 토큰을 얻는 방법만 바꾼다: 얻은 토큰은 기존 틀(connections.js saveConnection → taloric_connections, loadToken)에 그대로 암호문으로 저장되고, 서비스별 파일(notionconn.js …)은 그대로다.
// 서비스 정의(SERVICES): 로그인 주소, 토큰 받는 주소, 그리고 받은 응답에서 「저장할 토큰」을 뽑는 함수 pick. 새 서비스는 여기 한 줄을 더하면 된다.
//   notion·dropbox·discord·google·spotify·twitch·reddit·microsoft·slack·todoist = 코드 방식(Taloric 앱의 클라이언트 ID/시크릿 필요), steam = OpenID(앱 등록도 비밀값도 필요 없다).
// 안전: ① state 는 서명되고 15분 뒤 못 쓴다(만든 사람 번호 포함). ② 브라우저가 만든 비밀 값(st)의 해시가 state 에 들어 있어서, 남이 만든 로그인 주소로 내 계정에 연결되는 일을 막는다(GitHub 와 같은 방식).
//   ③ 받은 토큰은 바로 암호문으로 만들어 돌려보내는 주소 끝(#)에만 실리고, 끝내는 길(oauthfinish)이 로그인한 본인과 st 를 확인한 뒤에야 저장한다. ④ 지우기·고치기 기능은 없다(연결 해제는 기존 remove).
//   ⑤ 앱 정보(클라이언트 ID/시크릿)는 관리자만 넣을 수 있고 암호문으로 DB(taloric_oauth_apps)에 둔다. Worker 변수 OAUTH_<서비스>_ID, OAUTH_<서비스>_SECRET 가 있으면 그 값이 먼저다.
// 확인 못 한 것: 실제 계정 시험(경로와 모양은 각 서비스 공식 문서를 따랐다). 토큰이 만료되는 서비스는 Dropbox 처럼 리프레시 토큰을 저장하는 쪽만 담았다.
import { PROVIDERS, registerRoute, saveConnection, setOAuthState, encrypt, decrypt, logAct } from './connections.js';
import { sign, verify, sha256Hex } from './github.js';

const DEFAULT_NEXT = 'https://taloric.frenchfries777.com/connect.html';
const TIMEOUT = 15000;
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const UUIDRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 리프레시 토큰으로 이어 쓰는 서비스가 저장하는 모양: 앱ID:앱시크릿:리프레시토큰
const refreshPick = (j, app) => (typeof j.refresh_token === 'string' && j.refresh_token ? app.id + ':' + app.secret + ':' + j.refresh_token : '');

export const SERVICES = {
  notion: {
    kind: 'code', authorize: 'https://api.notion.com/v1/oauth/authorize', extra: { owner: 'user' },
    token: 'https://api.notion.com/v1/oauth/token', auth: 'basic', body: 'json', headers: { 'notion-version': '2026-03-11' },
    pick: (j) => (typeof j.access_token === 'string' ? j.access_token : '')
  },
  dropbox: {   // 리프레시 토큰을 「앱키:앱시크릿:리프레시토큰」 모양으로 저장한다(dropboxconn.js 가 이미 이 모양을 읽는다)
    kind: 'code', authorize: 'https://www.dropbox.com/oauth2/authorize', extra: { token_access_type: 'offline' },
    token: 'https://api.dropboxapi.com/oauth2/token', auth: 'body', body: 'form',
    pick: (j, app) => (typeof j.refresh_token === 'string' && j.refresh_token ? app.id + ':' + app.secret + ':' + j.refresh_token : '')
  },
  discord: {   // webhook.incoming: 사용자가 고른 채널에 웹훅이 하나 만들어져 돌아온다(discordconn.js 가 읽는 웹훅 주소 모양)
    kind: 'code', authorize: 'https://discord.com/oauth2/authorize', extra: { scope: 'webhook.incoming' },
    token: 'https://discord.com/api/oauth2/token', auth: 'body', body: 'form',
    pick: (j) => {
      const w = j && j.webhook; if (!w) return '';
      if (typeof w.url === 'string') return w.url;
      return w.id && w.token ? 'https://discord.com/api/webhooks/' + w.id + '/' + w.token : '';
    }
  },
  google: {   // Drive 읽기, Docs·Sheets(덧붙이기까지). Gmail 은 뺐다: 구글이 가장 까다롭게 심사하는 권한이라 모든 사용자에게 열 수 없다(본인 앱으로 직접 붙여 넣는 예전 방식은 그대로 Gmail 까지 된다). 리프레시 토큰을 「클라이언트ID:시크릿:리프레시토큰」 모양으로 저장한다(googleconn.js 가 읽는 모양)
    kind: 'code', authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    extra: { access_type: 'offline', prompt: 'consent', scope: ['drive.file', 'documents', 'spreadsheets', 'calendar.events', 'presentations.readonly'].map((x) => 'https://www.googleapis.com/auth/' + x).join(' ') },
    token: 'https://oauth2.googleapis.com/token', auth: 'body', body: 'form',
    pick: (j, app) => (typeof j.refresh_token === 'string' && j.refresh_token ? app.id + ':' + app.secret + ':' + j.refresh_token : '')
  },
  spotify: {   // 리프레시 토큰을 「앱ID:앱시크릿:리프레시토큰」 모양으로 저장한다(oaref.js 가 읽는 모양). Spotify 개발 모드 앱은 사용자 관리에 넣은 25명만 쓸 수 있다
    kind: 'code', authorize: 'https://accounts.spotify.com/authorize', extra: { scope: 'user-read-currently-playing user-read-playback-state user-read-recently-played' },
    token: 'https://accounts.spotify.com/api/token', auth: 'basic', body: 'form', pick: refreshPick
  },
  twitch: {
    kind: 'code', authorize: 'https://id.twitch.tv/oauth2/authorize', extra: { scope: 'user:read:follows' },
    token: 'https://id.twitch.tv/oauth2/token', auth: 'body', body: 'form', pick: refreshPick
  },
  reddit: {   // duration=permanent 라야 리프레시 토큰이 온다. 토큰 주소는 앱ID:시크릿 Basic 이고 설명이 있는 User-Agent 를 요구한다
    kind: 'code', authorize: 'https://www.reddit.com/api/v1/authorize', extra: { duration: 'permanent', scope: 'identity mysubreddits read' },
    token: 'https://www.reddit.com/api/v1/access_token', auth: 'basic', body: 'form', headers: { 'user-agent': 'web:taloric-knowledge:v1 (by /u/taloric-app)' }, pick: refreshPick
  },
  microsoft: {   // 개인 계정과 회사·학교 계정 모두(common). offline_access 가 있어야 리프레시 토큰이 온다
    kind: 'code', authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', extra: { scope: 'offline_access User.Read Calendars.Read Files.Read' },
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', auth: 'body', body: 'form', pick: refreshPick
  },
  slack: {   // 사용자 토큰(user_scope). 응답의 authed_user.access_token 을 저장한다
    kind: 'code', authorize: 'https://slack.com/oauth/v2/authorize', extra: { user_scope: 'channels:read,groups:read,channels:history,groups:history,users:read' },
    token: 'https://slack.com/api/oauth.v2.access', auth: 'body', body: 'form',
    pick: (j) => (j && j.authed_user && typeof j.authed_user.access_token === 'string' ? j.authed_user.access_token : '')
  },
  todoist: {   // 만료 없는 토큰. 토큰 요청에는 grant_type 을 보내지 않는다
    kind: 'code', authorize: 'https://todoist.com/oauth/authorize', extra: { scope: 'data:read_write' },
    token: 'https://todoist.com/oauth/access_token', auth: 'body', body: 'form', noGrant: true,
    pick: (j) => (typeof j.access_token === 'string' ? j.access_token : '')
  },
  kakao: {   // 동의항목 talk_message(카카오톡 메시지 전송). REST API 키 + 클라이언트 시크릿(기본 켜짐)을 본문에 보낸다
    kind: 'code', authorize: 'https://kauth.kakao.com/oauth/authorize', extra: { scope: 'talk_message' },
    token: 'https://kauth.kakao.com/oauth/token', auth: 'body', body: 'form', pick: refreshPick
  },
  steam: { kind: 'openid', login: 'https://steamcommunity.com/openid/login' }
};

// ---------------- 앱 정보 ----------------
async function appsRows(env, d) {
  try { const r = await d.rest(env, 'taloric_oauth_apps?select=service,client_id,secret_enc&limit=20'); return Array.isArray(r) ? r : []; } catch (e) { return []; }
}
async function appOf(env, d, service) {
  const E = service.toUpperCase();
  if (env['OAUTH_' + E + '_ID'] && env['OAUTH_' + E + '_SECRET']) return { id: String(env['OAUTH_' + E + '_ID']), secret: String(env['OAUTH_' + E + '_SECRET']) };
  const r = (await appsRows(env, d)).find((x) => x.service === service);
  if (!r) return null;
  try { return { id: String(r.client_id), secret: await decrypt(env, r.secret_enc) }; } catch (e) { return null; }
}
// 서비스마다 'ready'(로그인 단추로 바로) 또는 'setup'(관리자가 앱 정보를 한 번 넣어야 함). 연결 페이지 목록에 실려 간다.
setOAuthState(async (env, d) => {
  const have = new Set((await appsRows(env, d)).map((x) => x.service)), out = {};
  for (const s of Object.keys(SERVICES)) {
    if (!Object.prototype.hasOwnProperty.call(PROVIDERS, s)) continue;
    out[s] = SERVICES[s].kind === 'openid' || have.has(s) || (env['OAUTH_' + s.toUpperCase() + '_ID'] && env['OAUTH_' + s.toUpperCase() + '_SECRET']) ? 'ready' : 'setup';
  }
  return out;
});

const callbackOf = (req) => new URL(req.url).origin + '/connections/callback';
function nextOf(env, d, v) {
  try { const u = new URL(String(v)); if (/^https?:$/.test(u.protocol) && d.originOk(u.origin, env) && !u.search) return u.origin + (u.pathname || '/'); } catch (e) { /* 아래로 */ }
  return DEFAULT_NEXT;
}

// ---------------- 1. 로그인 주소 만들기 ----------------
async function start(env, d, uid, b, req) {
  const service = str(b.service, 20), def = Object.prototype.hasOwnProperty.call(SERVICES, service) ? SERVICES[service] : null, h = str(b.st_hash, 64);
  if (!def || !Object.prototype.hasOwnProperty.call(PROVIDERS, service) || !/^[0-9a-f]{64}$/.test(h)) return { s: 400, body: { error: 'bad' } };
  const cb = callbackOf(req), state = await sign(env, { k: 'oauth', u: uid, s: service, h, n: nextOf(env, d, b.next) }, 900);
  if (def.kind === 'openid') {
    const rt = cb + '?state=' + encodeURIComponent(state), p = new URLSearchParams({ 'openid.ns': 'http://specs.openid.net/auth/2.0', 'openid.mode': 'checkid_setup', 'openid.return_to': rt, 'openid.realm': new URL(req.url).origin + '/', 'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select', 'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select' });
    return { body: { url: def.login + '?' + p.toString() } };
  }
  const app = await appOf(env, d, service);
  if (!app) return { s: 409, body: { error: 'unconfigured' } };
  const p = new URLSearchParams({ client_id: app.id, response_type: 'code', redirect_uri: cb, state, ...def.extra });
  return { body: { url: def.authorize + '?' + p.toString() } };
}

// ---------------- 2. 서비스가 돌려보내는 곳(브라우저 이동: origin 이 없어 서명된 state 로 확인한다) ----------------
async function post(url, init) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try { const r = await fetch(url, { ...init, signal: ctl.signal, redirect: 'manual' }); return { s: r.status, t: await r.text().catch(() => '') }; }
  catch (e) { return { s: 0, t: '', n: String((e && e.name) || '').slice(0, 20) }; } finally { clearTimeout(timer); }
}
async function exchangeOnce(def, app, code, cb) {
  const fields = { grant_type: 'authorization_code', code, redirect_uri: cb };
  if (def.noGrant) delete fields.grant_type;
  const headers = { accept: 'application/json', ...(def.headers || {}) };
  if (def.auth === 'basic') headers.authorization = 'Basic ' + btoa(app.id + ':' + app.secret); else { fields.client_id = app.id; fields.client_secret = app.secret; }
  let body;
  if (def.body === 'json') { headers['content-type'] = 'application/json'; body = JSON.stringify(fields); } else { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(fields).toString(); }
  const r = await post(def.token, { method: 'POST', headers, body });
  let j = null; try { j = JSON.parse(r.t); } catch (e) { j = null; }
  if (r.s === 200 && j && typeof j === 'object' && j.ok !== false) return { j };   // Slack 은 실패도 200 + ok:false 로 준다
  const why = j && typeof j === 'object' && typeof j.error === 'string' ? j.error : r.s === 0 ? 'net_' + (r.n || 'x') : 'http' + r.s;
  return { why };   // 이유는 돌려보내는 주소 끝에 짧게 붙어 화면에 나온다(비밀은 없다: 서비스가 준 오류 이름이나 상태 번호뿐)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 서비스가 「요청이 몰렸다」(429, rate_limited)고 하면 잠깐 쉬었다 두 번까지 다시 부른다(인증 코드는 성공해야 쓰이므로 다시 써도 된다)
async function exchange(def, app, code, cb) {
  let ex = await exchangeOnce(def, app, code, cb);
  for (const ms of [1500, 3500]) {
    if (ex.j || !/rate_limit|http429/.test(String(ex.why || ''))) break;
    await wait(ms); ex = await exchangeOnce(def, app, code, cb);
  }
  return ex;
}
const slug = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40) || 'x';
// Steam OpenID: 돌려받은 openid.* 값을 Steam 에 그대로 되묻는다(check_authentication). 맞다는 답이고, 돌아온 주소가 우리 것이고, 알린 사람 번호가 Steam ID 모양일 때만 믿는다.
async function steamId(q, cb, state) {
  if (q.get('openid.mode') !== 'id_res' || q.get('openid.return_to') !== cb + '?state=' + encodeURIComponent(state)) return '';
  const m = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656\d{13})$/.exec(q.get('openid.claimed_id') || '');
  if (!m || q.get('openid.identity') !== q.get('openid.claimed_id')) return '';
  const p = new URLSearchParams();
  for (const [k, v] of q.entries()) if (k.startsWith('openid.')) p.set(k, v);
  p.set('openid.mode', 'check_authentication');
  const r = await post(SERVICES.steam.login, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: p.toString() });
  return r.s === 200 && /(^|\n)is_valid\s*:\s*true\s*(\n|$)/.test(r.t) ? m[1] : '';
}

export const isOAuthNav = (req, parts) => req.method === 'GET' && parts.length === 2 && parts[0] === 'connections' && parts[1] === 'callback';
export async function oauthNav(req, env, d) {
  const url = new URL(req.url), q = url.searchParams, rawState = q.get('state') || '';
  const st = await verify(env, rawState);
  if (!st || st.k !== 'oauth' || !UUIDRE.test(String(st.u || '')) || !Object.prototype.hasOwnProperty.call(SERVICES, st.s)) return new Response('연결 시간이 지났어요. Taloric 에서 다시 해 주세요.', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const next = nextOf(env, d, st.n), go = (tag) => new Response(null, { status: 302, headers: { location: next + '#oacb=' + tag, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  const def = SERVICES[st.s], cb = callbackOf(req), go0 = go;
  const note = (k, ref) => logAct(env, d, st.u, st.s, k, ref).catch(() => null);   // 어디서 막혔는지 남긴다(서비스 이름, 짧은 원인만. 비밀 없음)
  const goL = async (tag) => { await note('oauth.' + String(tag).split('.')[0].slice(0, 20), String(tag).split('.')[1] || ''); return go0(tag); };
  try {
    let token = '';
    if (def.kind === 'openid') {
      token = await steamId(q, cb, rawState);
      if (!token) return goL(q.get('openid.mode') === 'cancel' ? 'err_cancel' : 'err_code');
    } else {
      const code = q.get('code');
      if (!code) return goL('err_cancel');
      const app = await appOf(env, d, st.s);
      if (!app) return goL('err_off');
      const ex = await exchange(def, app, code, cb);
      if (!ex.j) return goL('err_code.' + slug(ex.why));
      token = def.pick(ex.j, app);
      if (!token) return goL('err_code.notoken');
    }
    let info = null, why = 'x';
    try { info = await PROVIDERS[st.s].check(token, env, { oauth: true }); } catch (e) { info = null; why = slug(e && e.message); }
    if (!info || typeof info !== 'object') return goL('err_check.' + why);   // 토큰은 받았지만 그 서비스가 계정 확인을 거절했다(권한 범위가 모자라는 경우 등)
    const exp = Date.now() + 600000, label = str(info.label, 80), meta = info.meta && typeof info.meta === 'object' ? info.meta : {};
    await note('oauth.cb', 'ok'); return go(await encrypt(env, JSON.stringify({ u: st.u, s: st.s, h: st.h, t: token, l: label, m: meta, e: exp })));
  } catch (e) { return goL('err_fail.' + slug(e && e.message)); }
}

// ---------------- 3. 끝내기: 로그인한 본인이고 이 브라우저가 시작한 것일 때만 저장 ----------------
async function finish(env, d, uid, b) {
  const say = (k, ref) => logAct(env, d, uid, 'oauth', k, ref).catch(() => null);   // 끝내기에서 막힌 이유(짧은 이름만)
  const ticket = str(b.ticket, 2000), stv = str(b.st, 80);
  if (!/^v1\.[\w-]+\.[\w-]+$/.test(ticket) || !/^[0-9a-f]{8,64}$/.test(stv)) { await say('oauth.fin', 'bad'); return { s: 400, body: { error: 'bad' } }; }
  let t; try { t = JSON.parse(await decrypt(env, ticket)); } catch (e) { await say('oauth.fin', 'decrypt'); return { s: 410, body: { error: 'stale' } }; }
  if (!t || t.u !== uid || typeof t.e !== 'number' || t.e < Date.now() || !Object.prototype.hasOwnProperty.call(SERVICES, t.s)) { await say('oauth.fin', t && t.u !== uid ? 'otheruser' : 'stale'); return { s: 410, body: { error: 'stale' } }; }
  if ((await sha256Hex(stv)) !== t.h) { await say('oauth.fin', 'mismatch'); return { s: 403, body: { error: 'mismatch' } }; }
  try { await saveConnection(env, d, uid, t.s, String(t.t), str(t.l, 80), t.m && typeof t.m === 'object' ? t.m : {}); } catch (e) { await say('oauth.fin', 'save'); throw e; }
  await say('oauth.fin', 'ok');
  return { body: { ok: true, service: t.s, label: str(t.l, 80) } };
}

// ---------------- 4. 앱 정보 넣기(관리자만, 서비스마다 한 번) ----------------
async function setApp(env, d, uid, b) {
  if (!(await d.isAdmin(env, uid))) return { s: 403, body: { error: 'admin' } };
  const service = str(b.service, 20), id = str(b.client_id, 220).trim(), secret = str(b.client_secret, 320).trim();
  if (!Object.prototype.hasOwnProperty.call(SERVICES, service) || SERVICES[service].kind === 'openid') return { s: 400, body: { error: 'service' } };
  if (!/^[\w.~-]{6,200}$/.test(id) || !/^[\w.~-]{6,300}$/.test(secret)) return { s: 400, body: { error: 'shape' } };
  await d.rest(env, 'taloric_oauth_apps?on_conflict=service', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: { service, client_id: id, secret_enc: await encrypt(env, secret), set_by: uid, set_at: new Date().toISOString() } });
  return { body: { ok: true } };
}

registerRoute('oauthstart', start);
registerRoute('oauthfinish', finish);
registerRoute('oauthapp', setApp);
