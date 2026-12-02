// Spotify 연결 (/connections/spotifyread). 지금 듣는 곡과 최근 들은 곡을 읽는다(읽기만 한다. 재생·일시정지·곡 바꾸기는 없다).
// 로그인+허용으로 받은 「앱ID:앱시크릿:리프레시토큰」을 저장하고 쓸 때마다 새 액세스 토큰을 받는다(oaref.js).
// 권한: user-read-currently-playing, user-read-playback-state, user-read-recently-played. 확인 못 한 것: 실제 계정 시험(경로는 공식 Web API 문서를 따랐다).
// 주의: Spotify 개발 모드 앱은 앱 대시보드의 「User Management」에 넣은 사람(25명까지)만 쓸 수 있다. 그 밖의 계정은 계정 확인에서 403 이 되어 「허용은 됐지만 계정을 확인하지 못했어요」가 나온다.
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { accessOf, splitRef, http, failOf, str, limiter } from './oaref.js';

export const SP_LIMITS = { recentMax: 10, readMin: 20 };
export const SP_REFRESH = { url: 'https://accounts.spotify.com/api/token', basic: true };
const API = 'https://api.spotify.com/v1';
const ok = limiter(SP_LIMITS.readMin);
const get = (at, path) => http(API + path, { headers: { authorization: 'Bearer ' + at } });

registerProvider('spotify', {
  name: 'Spotify',
  async check(token) {
    if (!splitRef(token)) throw new Error('shape');
    const at = await accessOf(token, SP_REFRESH); if (!at) throw new Error('rejected');
    const r = await get(at, '/me'); if (r.s !== 200 || !r.j) throw new Error('rejected');
    const name = str(r.j.display_name, 80) || str(r.j.id, 80) || 'Spotify';
    return { label: name, meta: {} };   // 이메일은 저장하지 않는다
  }
});

const artistsOf = (a) => (Array.isArray(a) ? a.map((x) => str(x && x.name, 80)).filter(Boolean).slice(0, 4).join(', ') : '');
const track = (t) => (t && typeof t === 'object' && t.name ? { name: str(t.name, 200), artists: artistsOf(t.artists), album: str(t.album && t.album.name, 200), url: /^https:\/\/open\.spotify\.com\//.test(str(t.external_urls && t.external_urls.spotify, 300)) ? t.external_urls.spotify : '', seconds: Math.round((Number(t.duration_ms) || 0) / 1000) } : null);

async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'spotify');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const at = await accessOf(c.token, SP_REFRESH, { env, d, uid, service: 'spotify' }); if (!at) return { body: { error: 'denied' } };
  if (b.kind === 'recent') {
    const r = await get(at, '/me/player/recently-played?limit=' + SP_LIMITS.recentMax);
    if (r.s !== 200 || !r.j || !Array.isArray(r.j.items)) return { body: { error: failOf(r) } };
    return { body: { status: 'recent', items: r.j.items.map((x) => ({ ...track(x.track), at: str(x.played_at, 30) })).filter((x) => x.name) } };
  }
  const r = await get(at, '/me/player/currently-playing');
  if (r.s === 204) return { body: { status: 'none' } };   // 아무것도 안 듣는 중
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const t = track(r.j.item);   // 광고나 팟캐스트 광고 구간은 item 이 없다
  if (!t) return { body: { status: 'none' } };
  return { body: { status: r.j.is_playing ? 'playing' : 'paused', track: t, progress: Math.round((Number(r.j.progress_ms) || 0) / 1000) } };
}
registerRoute('spotifyread', read);
