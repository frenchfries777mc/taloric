// 실행: node worker/knowledge/nameconn.test.mjs   (Chess.com·Lichess 는 가짜)
// 계정 이름만으로 연결(등록·키 없음), 전적, 최근 대국, 이상한 이름 거절, 한도, 읽기 말고는 없음.
import assert from 'node:assert';
import { db, call, install, json } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const seen = [];
install(async (url, init, body, h) => {
  const u = new URL(url); seen.push(u.hostname + u.pathname);
  if (u.hostname === 'api.chess.com') {
    if (!h['user-agent']) return json({}, 403);
    const p = u.pathname;
    if (p === '/pub/player/pri') return json({ username: 'Pri', joined: 1 });
    if (p.startsWith('/pub/player/nobody')) return json({ code: 0 }, 404);
    if (p === '/pub/player/pri/stats') return json({ chess_rapid: { last: { rating: 1200 }, record: { win: 10, loss: 8, draw: 2 } }, chess_blitz: { last: { rating: 1100 }, record: { win: 1, loss: 2, draw: 0 } }, chess_bullet: {}, tactics: { highest: { rating: 1800 } } });
    if (p === '/pub/player/pri/games/archives') return json({ archives: ['https://api.chess.com/pub/player/pri/games/2026/11', 'https://api.chess.com/pub/player/pri/games/2026/12', 'https://evil.test/x'] });
    if (p === '/pub/player/pri/games/2026/12') return json({ games: [{ time_class: 'rapid', end_time: 100, white: { username: 'Pri', rating: 1200, result: 'win' }, black: { username: 'Foe', rating: 1250, result: 'checkmated' } }, { time_class: 'blitz', end_time: 200, white: { username: 'Foe2', rating: 1100, result: 'win' }, black: { username: 'pri', rating: 1105, result: 'resigned' } }, { time_class: 'rapid', end_time: 300, white: { username: 'pri', rating: 1200, result: 'stalemate' }, black: { username: 'Foe3', rating: 1200, result: 'stalemate' } }] });
    if (p === '/pub/player/pri/games/2026/11') return json({ games: [] });
    return json({}, 404);
  }
  if (u.hostname === 'lichess.org') {
    const p = u.pathname;
    if (p.toLowerCase() === '/api/user/pri2') return json({ username: 'Pri2', perfs: { rapid: { games: 5, rating: 1500 }, blitz: { games: 0, rating: 1500 }, puzzle: { games: 9, rating: 1900 } }, count: { win: 4, loss: 3, draw: 1 } });
    if (p === '/api/user/pri2') return json({ username: 'Pri2', perfs: { rapid: { games: 5, rating: 1500 }, blitz: { games: 0, rating: 1500 }, puzzle: { games: 9, rating: 1900 } }, count: { win: 4, loss: 3, draw: 1 } });
    if (p.startsWith('/api/user/')) return json({ error: 'Not found' }, 404);
    if (p === '/api/games/user/Pri2') return new Response([{ speed: 'blitz', createdAt: 5000, winner: 'white', players: { white: { user: { name: 'Pri2', id: 'pri2' }, rating: 1500 }, black: { user: { name: 'Foe', id: 'foe' }, rating: 1450 } } }, { speed: 'rapid', createdAt: 6000, players: { white: { user: { name: 'Foe', id: 'foe' }, rating: 1450 }, black: { user: { name: 'Pri2', id: 'pri2' }, rating: 1500 } } }, { speed: 'rapid', createdAt: 7000, winner: 'white', players: { white: { user: { name: 'Pri2', id: 'pri2' }, rating: 1500 }, black: { aiLevel: 3 } } }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  }
  return null;
});
let r = await call('/connections/put', { service: 'chesscom', token: 'ab' }); ok(r.j.error === 'token', '너무 짧은 이름');
r = await call('/connections/put', { service: 'chesscom', token: 'a/../b' }); ok(r.j.error === 'rejected', '이상한 이름');
r = await call('/connections/put', { service: 'chesscom', token: 'nobody' }); ok(r.j.error === 'rejected', '없는 계정은 거절');
r = await call('/connections/put', { service: 'chesscom', token: 'Pri' }); ok(r.j.ok && r.j.label === 'Pri' && r.j.service === 'chesscom', '이름만으로 연결(짧은 이름 허용)');
r = await call('/connections/chesscomread', { kind: 'stats' }); ok(r.j.perfs.length === 2 && r.j.perfs[0].name === 'rapid' && r.j.perfs[0].record.win === 10 && r.j.puzzle === 1800, '전적(없는 종류는 뺀다)');
r = await call('/connections/chesscomread', { kind: 'games' }); ok(r.j.items.map((x) => x.result).join() === 'draw,loss,win' && r.j.items[1].opp === 'Foe2' && r.j.items[1].rating === 1105 && !seen.includes('evil.test/x'), '최근 대국(최신부터, 내 쪽 기준, 남의 주소는 안 부른다)');
r = await call('/connections/put', { service: 'lichess', token: 'zz' }); ok(r.j.error === 'rejected', 'Lichess 없는 계정');
r = await call('/connections/put', { service: 'lichess', token: 'Pri2' }); ok(r.j.ok && r.j.label === 'Pri2', 'Lichess 연결');
r = await call('/connections/lichessread', { kind: 'stats' }); ok(r.j.perfs.map((x) => x.name).join() === 'rapid,puzzle' && r.j.record.win === 4, 'Lichess 전적(안 둔 종류는 뺀다)');
r = await call('/connections/lichessread', { kind: 'games' }); ok(r.j.items.map((x) => x.result).join() === 'win,draw,win' && r.j.items[1].rating === 1500 && r.j.items[2].opp === 'AI', 'Lichess 최근 대국(흰/검 쪽 기준, 컴퓨터 상대는 AI)');
const lim = await Promise.all(Array.from({ length: 25 }, () => call('/connections/lichessread', { kind: 'stats' }))); ok(lim.some((x) => x.s === 429), '분당 한도');
ok(db.taloric_connections.every((x) => !x.tok_enc.includes('Pri2') && x.tok_enc.startsWith('v1.')), '이름은 암호문으로 저장(표시 이름만 평문)');
await call('/connections/remove', { service: 'chesscom' }); r = await call('/connections/chesscomread', {}); ok(r.j.error === 'unlinked', '해제');
console.log('nameconn.test.mjs OK (' + n + ')');
