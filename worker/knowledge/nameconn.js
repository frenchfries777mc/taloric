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
