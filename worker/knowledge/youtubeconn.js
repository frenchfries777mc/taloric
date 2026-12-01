// YouTube 연결 (/connections/youtubecaps). 영상 링크의 자막 글을 가져온다(읽기만 한다). 자막이 없으면 없다고 돌려준다.
// 자막은 키 없이 가져온다: 공개 영상의 안드로이드 플레이어 응답(youtubei/v1/player)에서 자막 목록을 얻고, 못 얻으면 영상 페이지의 ytInitialPlayerResponse 를 읽는다.
// 연결(선택): YouTube Data API 키를 붙여 넣으면 제목·채널·길이를 공식 API(videos.list)로 받는다. 키가 없어도 자막 요약은 된다.
// 확인 못 한 것: 실제 시험(YouTube 가 서버 주소를 막거나 형식을 바꾸면 「가져오지 못했어요」가 된다. 이 파일은 그 경우 거짓으로 채우지 않는다).
import { registerProvider, registerRoute, loadToken } from './connections.js';

export const YT_LIMITS = { textMax: 60000, readMin: 10, timeoutMs: 15000, pageMax: 3_000_000 };
const UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';
const recent = new Map();
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const KEY_RE = /^AIza[\w-]{35}$/;

export function videoId(s) {   // 링크 또는 11자 아이디 → 아이디 | ''
  s = String(s || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u; try { u = new URL(s); } catch (e) { return ''; }
  if (u.protocol !== 'https:') return '';
  const h = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id = '';
  if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (h === 'youtube.com') id = u.pathname === '/watch' ? u.searchParams.get('v') || '' : (/^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname) || [])[1] || '';
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}

async function call(url, init, wantText) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), YT_LIMITS.timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, redirect: 'manual' });
    if (wantText) return { s: r.status, t: (await r.text().catch(() => '')).slice(0, YT_LIMITS.pageMax) };
    return { s: r.status, j: await r.json().catch(() => null) };
  } catch (e) { return { s: 0, j: null, t: '' }; } finally { clearTimeout(timer); }
}

// 플레이어 응답에서 자막 목록과 제목을 뽑는다.
function readPlayer(j) {
  if (!j || typeof j !== 'object') return null;
  const tr = j.captions && j.captions.playerCaptionsTracklistRenderer, vd = j.videoDetails || {};
  const tracks = Array.isArray(tr && tr.captionTracks) ? tr.captionTracks.map((t) => ({ url: str(t.baseUrl, 2000), lang: str(t.languageCode, 12), auto: t.kind === 'asr' })).filter((t) => t.url) : [];
  return { tracks, title: str(vd.title, 200), channel: str(vd.author, 100), seconds: parseInt(vd.lengthSeconds, 10) || 0, status: str(j.playabilityStatus && j.playabilityStatus.status, 30) };
}
async function player(id) {
  const r = await call('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA, 'x-youtube-client-name': '3', 'x-youtube-client-version': '20.10.38' },
    body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, hl: 'ko', gl: 'KR' } }, videoId: id, contentCheckOk: true, racyCheckOk: true }) });
  const p = r.s === 200 ? readPlayer(r.j) : null;
  if (p && (p.tracks.length || p.status === 'OK')) return p;
  const w = await call('https://www.youtube.com/watch?v=' + id + '&hl=ko', { headers: { 'accept-language': 'ko,en;q=0.8', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' } }, true);
  const m = /ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:var\s|<\/script>)/.exec(w.t || '');
  if (m) { try { const q = readPlayer(JSON.parse(m[1])); if (q) return q; } catch (e) { /* 아래에서 실패로 */ } }
  return p || null;
}
function pickTrack(tracks) {   // 사람이 단 자막 > 자동 자막, 한국어 > 영어 > 첫 번째
  const rank = (t) => (t.auto ? 10 : 0) + (/^ko/.test(t.lang) ? 0 : /^en/.test(t.lang) ? 1 : 2);
  return tracks.slice().sort((a, b) => rank(a) - rank(b))[0] || null;
}
function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && /^(?:www\.)?youtube\.com$/.test(x.hostname) ? x : null; } catch (e) { return null; }
}
export function textOfJson3(j) {   // fmt=json3 → 줄글(줄바꿈은 공백으로)
  const ev = j && Array.isArray(j.events) ? j.events : [];
  return ev.map((e) => (Array.isArray(e.segs) ? e.segs.map((s) => (typeof s.utf8 === 'string' ? s.utf8 : '')).join('') : '')).join(' ').replace(/\s+/g, ' ').trim();
}

registerProvider('youtube', {
  name: 'YouTube',
  async check(token) {
    if (!KEY_RE.test(token)) throw new Error('shape');
    const r = await call('https://www.googleapis.com/youtube/v3/videos?part=id&id=dQw4w9WgXcQ&key=' + encodeURIComponent(token));
    if (r.s !== 200 || !r.j || !Array.isArray(r.j.items)) throw new Error('rejected');
    return { label: 'YouTube', meta: {} };
  }
});

async function apiMeta(key, id) {   // 키가 있을 때 제목·채널·길이(실패해도 자막은 계속)
  const r = await call('https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=' + id + '&key=' + encodeURIComponent(key));
  const it = r.s === 200 && r.j && Array.isArray(r.j.items) ? r.j.items[0] : null;
  if (!it) return null;
  const d = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(str(it.contentDetails && it.contentDetails.duration, 30)) || [];
  return { title: str(it.snippet && it.snippet.title, 200), channel: str(it.snippet && it.snippet.channelTitle, 100), seconds: (+d[1] || 0) * 3600 + (+d[2] || 0) * 60 + (+d[3] || 0) };
}

async function caps(env, d, uid, b) {
  const id = videoId(b.url);
  if (!id) return { s: 400, body: { error: 'bad' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= YT_LIMITS.readMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const c = await loadToken(env, d, uid, 'youtube');   // 없어도 된다
  const p = await player(id);
  if (!p) return { body: { error: 'upstream' } };
  if (!p.tracks.length && p.status && p.status !== 'OK') return { body: { error: 'unavailable', title: p.title } };   // 비공개·삭제·연령 제한 등
  let meta = { title: p.title, channel: p.channel, seconds: p.seconds };
  if (c && KEY_RE.test(c.token)) { const m = await apiMeta(c.token, id).catch(() => null); if (m) meta = { title: m.title || meta.title, channel: m.channel || meta.channel, seconds: m.seconds || meta.seconds }; }
  const t = pickTrack(p.tracks);
  if (!t) return { body: { status: 'nocaps', id, ...meta } };
  const u = safeUrl(t.url);
  if (!u) return { body: { error: 'upstream' } };
  u.searchParams.set('fmt', 'json3');
  const r = await call(u.toString(), { headers: { 'user-agent': UA } });
  const text = r.s === 200 ? textOfJson3(r.j) : '';
  if (!text) return { body: { status: 'nocaps', id, ...meta } };
  const cut = text.length > YT_LIMITS.textMax;
  return { body: { status: 'ok', id, ...meta, lang: t.lang, auto: t.auto, text: text.slice(0, YT_LIMITS.textMax), cut } };
}
registerRoute('youtubecaps', caps);
