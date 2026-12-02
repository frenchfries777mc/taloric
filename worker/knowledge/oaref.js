// 로그인+허용(oauthconn.js)으로 받은 「앱ID:앱시크릿:리프레시토큰」 모양 토큰을 쓰는 서비스(Spotify, Twitch, Reddit, Microsoft)의 공통 도우미.
// 액세스 토큰은 저장하지 않고 쓸 때마다 리프레시 토큰으로 새로 받는다. 서비스가 새 리프레시 토큰을 주면 같은 자리에 암호문으로 바꿔 둔다(연결 번호 rev 는 그대로라 열려 있는 확인 카드가 깨지지 않는다).
import { encrypt } from './connections.js';

export const TIMEOUT = 15000;
// ID 와 시크릿에는 콜론이 없다(oauthconn.js setApp 이 [\w.~-] 만 받는다). 첫 두 콜론으로만 자른다.
export function splitRef(t) {
  t = String(t || '');
  const a = t.indexOf(':'), b = a < 0 ? -1 : t.indexOf(':', a + 1);
  if (a < 1 || b <= a + 1) return null;
  const id = t.slice(0, a), secret = t.slice(a + 1, b), refresh = t.slice(b + 1);
  return /^[\w.~-]{6,200}$/.test(id) && /^[\w.~-]{6,300}$/.test(secret) && /^[\w.~/+=-]{10,4000}$/.test(refresh) ? { id, secret, refresh } : null;
}
export const joinRef = (app, refresh) => app.id + ':' + app.secret + ':' + refresh;

export async function http(url, init, wantText) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, redirect: 'manual' });
    const t = await r.text().catch(() => '');
    let j = null; if (!wantText) { try { j = JSON.parse(t); } catch (e) { j = null; } }
    return { s: r.status, j, t: wantText ? t.slice(0, 200000) : '', loc: r.headers.get('location') || '' };
  } catch (e) { return { s: 0, j: null, t: '' }; } finally { clearTimeout(timer); }
}
export const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 404 ? 'nofound' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
export const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

// cfg: { url, basic(true 면 Authorization: Basic, 아니면 본문에 client_id/secret), headers, scope }
// ctx(선택): { env, d, uid, service } 가 있으면 새 리프레시 토큰을 저장한다. 돌려주는 값: 액세스 토큰 글 또는 ''
export async function accessOf(stored, cfg, ctx) {
  const p = splitRef(stored); if (!p) return '';
  const f = { grant_type: 'refresh_token', refresh_token: p.refresh };
  const headers = { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', ...(cfg.headers || {}) };
  if (cfg.scope) f.scope = cfg.scope;
  if (cfg.basic) headers.authorization = 'Basic ' + btoa(p.id + ':' + p.secret); else { f.client_id = p.id; f.client_secret = p.secret; }
  const r = await http(cfg.url, { method: 'POST', headers, body: new URLSearchParams(f).toString() });
  if (r.s !== 200 || !r.j || typeof r.j.access_token !== 'string' || !r.j.access_token) return '';
  const nr = r.j.refresh_token;
  if (ctx && typeof nr === 'string' && nr && nr !== p.refresh && /^[\w.~/+=-]{10,4000}$/.test(nr)) {
    try { await ctx.d.rest(ctx.env, 'taloric_connections?user_id=eq.' + ctx.uid + '&service=eq.' + encodeURIComponent(ctx.service), { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: { tok_enc: await encrypt(ctx.env, p.id + ':' + p.secret + ':' + nr) } }); } catch (e) { /* 다음에 옛 토큰으로 다시 받는다 */ }
  }
  return r.j.access_token;
}
// 분당 읽기 한도(사용자별)
export function limiter(max) {
  const recent = new Map();
  return (uid) => {
    const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
    if (hits.length >= max) return false;
    hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
    return true;
  };
}
