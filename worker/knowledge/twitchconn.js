// Twitch 연결 (/connections/twitchlive). 내가 팔로우하는 채널 중 지금 방송 중인 것을 읽는다(읽기만 한다. 팔로우·채팅·구독은 없다).
// 권한: user:read:follows. 로그인+허용으로 받은 「앱ID:앱시크릿:리프레시토큰」을 저장하고 쓸 때마다 새 액세스 토큰을 받는다(oaref.js). Helix 는 Client-Id 헤더도 필요해서 앱ID 를 같이 보낸다.
// 확인 못 한 것: 실제 계정 시험(경로는 공식 문서의 /helix/users, /helix/streams/followed 를 따랐다).
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { accessOf, splitRef, http, failOf, str, limiter } from './oaref.js';

export const TW_LIMITS = { max: 40, readMin: 20 };
export const TW_REFRESH = { url: 'https://id.twitch.tv/oauth2/token', basic: false };
const API = 'https://api.twitch.tv/helix';
const ok = limiter(TW_LIMITS.readMin);
const get = (at, id, path) => http(API + path, { headers: { authorization: 'Bearer ' + at, 'client-id': id } });

registerProvider('twitch', {
  name: 'Twitch',
  async check(token) {
    const p = splitRef(token); if (!p) throw new Error('shape');
    const at = await accessOf(token, TW_REFRESH); if (!at) throw new Error('rejected');
    const r = await get(at, p.id, '/users'); const u = r.s === 200 && r.j && Array.isArray(r.j.data) ? r.j.data[0] : null;
    if (!u || !u.id) throw new Error('rejected');
    return { label: str(u.display_name, 80) || str(u.login, 80) || 'Twitch', meta: { uid: str(u.id, 30) } };   // 이메일은 저장하지 않는다
  }
});

async function live(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'twitch'), p = c && splitRef(c.token);
  if (!c || !p) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const at = await accessOf(c.token, TW_REFRESH, { env, d, uid, service: 'twitch' }); if (!at) return { body: { error: 'denied' } };
  let me = str(c.meta && c.meta.uid, 30);
  if (!/^\d{1,20}$/.test(me)) { const u = await get(at, p.id, '/users'); me = u.s === 200 && u.j && u.j.data && u.j.data[0] ? str(u.j.data[0].id, 30) : ''; }
  if (!/^\d{1,20}$/.test(me)) return { body: { error: 'denied' } };
  const r = await get(at, p.id, '/streams/followed?user_id=' + me + '&first=' + TW_LIMITS.max);
  if (r.s !== 200 || !r.j || !Array.isArray(r.j.data)) return { body: { error: failOf(r) } };
  return { body: { items: r.j.data.map((x) => ({ name: str(x.user_name, 60), login: /^\w{1,40}$/.test(str(x.user_login, 40)) ? x.user_login : '', game: str(x.game_name, 100), title: str(x.title, 200), viewers: Number(x.viewer_count) || 0, started: str(x.started_at, 30) })).filter((x) => x.name) } };
}
registerRoute('twitchlive', live);
