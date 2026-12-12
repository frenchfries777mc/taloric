// 계정 이름으로 연결하는 게임 서비스: Chess.com(/connections/chesscomread), Lichess(/connections/lichessread). 개발자 앱 등록도 키도 로그인도 필요 없다: 공개 프로필 API 를 쓰므로 계정 이름만 넣는다.
// 읽기만 한다(전적, 최근 대국). 이름은 비밀이 아니지만 다른 연결과 같은 자리(taloric_connections)에 암호문으로 둔다. 남의 계정 이름도 넣을 수 있다(공개 정보라서)는 점은 같다.
// 확인 못 한 것: 실제 시험(경로는 각 서비스 공개 API 문서를 따랐다: api.chess.com/pub/player/…, lichess.org/api/user/…, /api/games/user/…).
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { http, failOf, str, limiter } from './oaref.js';

export const NAME_LIMITS = { games: 10, readMin: 20 };
const UA = 'taloric-knowledge (game record lookup)';
const ok = limiter(NAME_LIMITS.readMin);
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

// ---------- Chess.com ----------
const CC_NAME = /^[A-Za-z0-9_-]{3,25}$/, CC = 'https://api.chess.com/pub/player/';
const ccGet = (path) => http(CC + path, { headers: { 'user-agent': UA, accept: 'application/json' } });
registerProvider('chesscom', {
  name: 'Chess.com', minLen: 3,
  async check(token) {
    if (!CC_NAME.test(token)) throw new Error('shape');
    const r = await ccGet(token.toLowerCase()); if (r.s !== 200 || !r.j || !r.j.username) throw new Error('rejected');
    return { label: str(r.j.username, 40), meta: {} };
  }
});
const rate = (o) => (o && o.last && Number(o.last.rating)) || 0;
async function ccRead(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'chesscom');
  if (!c || !CC_NAME.test(c.token)) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const me = c.token.toLowerCase();
  if (b.kind === 'games') {
    const a = await ccGet(me + '/games/archives'), list = a.s === 200 && a.j && Array.isArray(a.j.archives) ? a.j.archives : null;
    if (!list) return { body: { error: failOf(a) } };
    let games = [];
    for (const url of list.slice(-2).reverse()) {   // 가장 최근 두 달
      if (!url.startsWith(CC + me + '/games/')) continue;
      const r = await http(url, { headers: { 'user-agent': UA } });
      if (r.s === 200 && r.j && Array.isArray(r.j.games)) games = games.concat(r.j.games.slice().reverse());
      if (games.length >= NAME_LIMITS.games) break;
    }
    return { body: { name: c.label, items: games.slice(0, NAME_LIMITS.games).map((g) => {
      const mine = g.white && str(g.white.username, 40).toLowerCase() === me ? g.white : g.black, opp = mine === g.white ? g.black : g.white;
      if (!mine || !opp) return null;
      const res = str(mine.result, 20);
      return { speed: str(g.time_class, 12), rating: Number(mine.rating) || 0, opp: str(opp.username, 40), oppRating: Number(opp.rating) || 0, result: res === 'win' ? 'win' : DRAWS.has(res) ? 'draw' : 'loss', at: Number(g.end_time) || 0 };
    }).filter(Boolean) } };
  }
  const r = await ccGet(me + '/stats'); if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const rec = (k) => r.j[k] && r.j[k].record ? { win: Number(r.j[k].record.win) || 0, loss: Number(r.j[k].record.loss) || 0, draw: Number(r.j[k].record.draw) || 0 } : null;
  return { body: { name: c.label, perfs: [['rapid', 'chess_rapid'], ['blitz', 'chess_blitz'], ['bullet', 'chess_bullet'], ['daily', 'chess_daily']].map(([n, k]) => ({ name: n, rating: rate(r.j[k]), record: rec(k) })).filter((x) => x.rating), puzzle: Number(r.j.tactics && r.j.tactics.highest && r.j.tactics.highest.rating) || 0 } };
}
registerRoute('chesscomread', ccRead);

// ---------- Lichess ----------
const LI_NAME = /^[A-Za-z0-9_-]{2,30}$/, LI = 'https://lichess.org/api/';
registerProvider('lichess', {
  name: 'Lichess', minLen: 2,
  async check(token) {
    if (!LI_NAME.test(token)) throw new Error('shape');
    const r = await http(LI + 'user/' + token, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (r.s !== 200 || !r.j || !r.j.username || r.j.closed || r.j.disabled) throw new Error('rejected');
    return { label: str(r.j.username, 40), meta: {} };
  }
});
async function liRead(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'lichess');
  if (!c || !LI_NAME.test(c.token)) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const me = c.token.toLowerCase();
  if (b.kind === 'games') {
    const r = await http(LI + 'games/user/' + c.token + '?max=' + NAME_LIMITS.games + '&moves=false', { headers: { 'user-agent': UA, accept: 'application/x-ndjson' } }, true);
    if (r.s !== 200) return { body: { error: failOf(r) } };
    const items = r.t.split('\n').map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter((g) => g && g.players).slice(0, NAME_LIMITS.games).map((g) => {
      const color = g.players.white && g.players.white.user && str(g.players.white.user.id, 40) === me ? 'white' : 'black', other = color === 'white' ? 'black' : 'white', o = g.players[other] || {}, m = g.players[color] || {};
      return { speed: str(g.speed, 14), rating: Number(m.rating) || 0, opp: str(o.user && o.user.name, 40) || 'AI', oppRating: Number(o.rating) || 0, result: !g.winner ? 'draw' : g.winner === color ? 'win' : 'loss', at: Math.floor((Number(g.createdAt) || 0) / 1000) };
    });
    return { body: { name: c.label, items } };
  }
  const r = await http(LI + 'user/' + c.token, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const p = r.j.perfs || {};
  return { body: { name: c.label, perfs: ['rapid', 'blitz', 'bullet', 'classical', 'puzzle'].filter((k) => p[k] && Number(p[k].games) > 0).map((k) => ({ name: k, rating: Number(p[k].rating) || 0, games: Number(p[k].games) || 0 })), record: r.j.count ? { win: Number(r.j.count.win) || 0, loss: Number(r.j.count.loss) || 0, draw: Number(r.j.count.draw) || 0 } : null } };
}
registerRoute('lichessread', liRead);

// ---------- Bluesky (핸들만. 공개 프로필·글 API) ----------
const BS = 'https://public.api.bsky.app/xrpc/', BS_NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{1,60}\.[A-Za-z]{2,}$/;
registerProvider('bluesky', {
  name: 'Bluesky', minLen: 5,
  async check(token) {
    if (!BS_NAME.test(token)) throw new Error('shape');
    const r = await http(BS + 'app.bsky.actor.getProfile?actor=' + encodeURIComponent(token.toLowerCase()), { headers: { 'user-agent': UA } });
    if (r.s !== 200 || !r.j || !r.j.handle) throw new Error('rejected');
    return { label: str(r.j.displayName, 60) || str(r.j.handle, 60), meta: {} };
  }
});
async function bsRead(env, d, uid) {
  const c = await loadToken(env, d, uid, 'bluesky');
  if (!c || !BS_NAME.test(c.token)) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const a = encodeURIComponent(c.token.toLowerCase());
  const [p, f] = await Promise.all([http(BS + 'app.bsky.actor.getProfile?actor=' + a, { headers: { 'user-agent': UA } }), http(BS + 'app.bsky.feed.getAuthorFeed?actor=' + a + '&limit=30&filter=posts_no_replies', { headers: { 'user-agent': UA } })]);
  if (p.s !== 200 || !p.j) return { body: { error: failOf(p) } };
  const feed = f.s === 200 && f.j && Array.isArray(f.j.feed) ? f.j.feed : [];
  const posts = feed.filter((x) => x && x.post && !x.reason && x.post.record && x.post.record.text).map((x) => ({ text: str(x.post.record.text, 300), at: str(x.post.record.createdAt, 30), likes: Number(x.post.likeCount) || 0, reposts: Number(x.post.repostCount) || 0, replies: Number(x.post.replyCount) || 0 }));
  return { body: { name: c.label, handle: str(p.j.handle, 60), followers: Number(p.j.followersCount) || 0, following: Number(p.j.followsCount) || 0, postCount: Number(p.j.postsCount) || 0, posts } };
}
registerRoute('blueskyread', bsRead);

// ---------- Mastodon (이름@서버. 공개 계정 API) ----------
const MA_NAME = /^([A-Za-z0-9_]{1,40})@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})$/i;
const maApi = (host, path) => http('https://' + host + '/api/v1/' + path, { headers: { 'user-agent': UA, accept: 'application/json' } });
const strip = (h) => str(h, 4000).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim().slice(0, 300);
registerProvider('mastodon', {
  name: 'Mastodon', minLen: 7,
  async check(token) {
    const m = MA_NAME.exec(token); if (!m) throw new Error('shape');
    const r = await maApi(m[2].toLowerCase(), 'accounts/lookup?acct=' + encodeURIComponent(m[1]));
    if (r.s !== 200 || !r.j || !r.j.id) throw new Error('rejected');
    return { label: str(r.j.display_name, 60) || str(r.j.acct, 60) + '@' + m[2].toLowerCase(), meta: {} };
  }
});
async function maRead(env, d, uid) {
  const c = await loadToken(env, d, uid, 'mastodon'), m = c && MA_NAME.exec(c.token);
  if (!m) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const host = m[2].toLowerCase(), a = await maApi(host, 'accounts/lookup?acct=' + encodeURIComponent(m[1]));
  if (a.s !== 200 || !a.j || !/^\d{1,20}$/.test(str(a.j.id, 30))) return { body: { error: failOf(a) } };
  const s = await maApi(host, 'accounts/' + a.j.id + '/statuses?limit=20&exclude_replies=true&exclude_reblogs=true');
  const posts = s.s === 200 && Array.isArray(s.j) ? s.j.map((x) => ({ text: strip(x.content), at: str(x.created_at, 30), likes: Number(x.favourites_count) || 0, reposts: Number(x.reblogs_count) || 0, replies: Number(x.replies_count) || 0 })).filter((x) => x.text) : [];
  return { body: { name: c.label, handle: m[1] + '@' + host, followers: Number(a.j.followers_count) || 0, following: Number(a.j.following_count) || 0, postCount: Number(a.j.statuses_count) || 0, posts } };
}
registerRoute('mastodonread', maRead);

// ---------- Hacker News (연결 없이: 공개 검색 API 로 첫 화면 글) ----------
async function hnRead(env, d, uid) {
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const r = await http('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=20', { headers: { 'user-agent': UA } });
  if (r.s !== 200 || !r.j || !Array.isArray(r.j.hits)) return { body: { error: failOf(r) } };
  return { body: { items: r.j.hits.filter((x) => x && x.title).map((x) => { let host = ''; try { host = new URL(x.url).hostname.replace(/^www\./, ''); } catch (e) { host = ''; } return { title: str(x.title, 200), points: Number(x.points) || 0, comments: Number(x.num_comments) || 0, host: str(host, 60), id: /^\d{1,12}$/.test(str(x.objectID, 20)) ? x.objectID : '' }; }) } };
}
registerRoute('hnread', hnRead);
