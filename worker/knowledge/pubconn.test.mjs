// 실행: node worker/knowledge/pubconn.test.mjs   (공개 API 는 모두 가짜)
import assert from 'node:assert';
import { call, install, json } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const seen = [];
install(async (url, init, body) => {
  const u = new URL(url); seen.push(u.hostname); const p = u.pathname, q = u.searchParams;
  if (u.hostname === 'solved.ac') return q.get('handle') === 'pri' ? json({ handle: 'pri', tier: 13, rating: 1500, solvedCount: 300, rank: 1234, maxStreak: 20 }) : json({}, 404);
  if (u.hostname === 'codeforces.com') {
    if (p === '/api/user.info') return q.get('handles') === 'pri' ? json({ status: 'OK', result: [{ handle: 'pri', rating: 1400, maxRating: 1500, rank: 'specialist', maxRank: 'expert' }] }) : json({ status: 'FAILED' }, 400);
    if (p === '/api/user.rating') return json({ status: 'OK', result: [{ contestName: '대회1', oldRating: 1300, newRating: 1400, rank: 50 }] });
    if (p === '/api/user.status') return json({ status: 'OK', result: [{ verdict: 'OK', problem: { name: '문제 A', rating: 800 } }] });
  }
  if (u.hostname === 'graphql.anilist.co') return body.variables.n === 'pri' ? json({ data: { User: { name: 'pri' } } }) : body.variables.u === 'pri' ? json({ data: { MediaListCollection: { lists: [{ entries: [{ score: 8, progress: 12, media: { title: { romaji: 'Low', english: null }, episodes: 12 } }, { score: 10, progress: 3, media: { title: { romaji: 'Top', english: 'Top EN' }, episodes: null } }] }] } } }) : json({ data: { User: null } });
  if (u.hostname === 'api.opendota.com') {
    if (p === '/api/players/1234567') return json({ profile: { personaname: '프라이' } });
    if (p === '/api/players/1234567/recentMatches') return json([{ player_slot: 0, radiant_win: true, hero_id: 1, kills: 5, deaths: 2, assists: 9, duration: 1800 }, { player_slot: 130, radiant_win: true, hero_id: 2, kills: 1, deaths: 8, assists: 3, duration: 2400 }]);
    if (p === '/api/heroes') return json([{ id: 1, localized_name: 'Anti-Mage' }, { id: 2, localized_name: 'Axe' }]);
    if (p === '/api/players/1234567/wl') return json({ win: 10, lose: 5 });
    return json({}, 404);
  }
  if (u.hostname === 'www.speedrun.com') return p === '/api/v1/users/pri' ? json({ data: { names: { international: 'Pri' } } }) : json({ data: [{ place: 3, game: { data: { names: { international: '게임' } } }, category: { data: { name: 'Any%' } }, run: { times: { primary_t: 3725 } } }] });
  if (u.hostname === 'dev.to') return p === '/api/users/by_username' ? (q.get('url') === 'pri' ? json({ username: 'pri', name: '프라이' }) : json({}, 404)) : json([{ title: 'A', public_reactions_count: 1, comments_count: 0 }, { title: 'B', public_reactions_count: 9, comments_count: 2 }]);
  if (u.hostname === 'lemmy.test') return q.get('username') === 'pri' ? json({ person_view: { person: { display_name: '프라이' }, counts: { post_count: 4 } }, posts: [{ post: { name: '글' }, counts: { score: 5, comments: 1 }, community: { name: 'c' } }] }) : json({ error: 'couldnt_find_that_username_or_email' }, 400);
  if (u.hostname === 'lobste.rs') return json([{ title: '글', score: 20, comment_count: 3, url: 'https://www.a.com/x' }]);
  if (u.hostname === 'pokeapi.co') {
    if (p === '/api/v2/pokemon/pikachu') return json({ name: 'pikachu', types: [{ type: { name: 'electric' } }] });
    if (p === '/api/v2/pokemon/charizard') return json({ name: 'charizard', types: [{ type: { name: 'fire' } }, { type: { name: 'flying' } }] });
    if (p === '/api/v2/type/electric') return json({ damage_relations: { double_damage_from: [{ name: 'ground' }], half_damage_from: [{ name: 'flying' }, { name: 'electric' }, { name: 'steel' }], no_damage_from: [] } });
    if (p === '/api/v2/type/fire') return json({ damage_relations: { double_damage_from: [{ name: 'water' }, { name: 'ground' }, { name: 'rock' }], half_damage_from: [{ name: 'fire' }, { name: 'grass' }], no_damage_from: [] } });
    if (p === '/api/v2/type/flying') return json({ damage_relations: { double_damage_from: [{ name: 'electric' }, { name: 'ice' }, { name: 'rock' }], half_damage_from: [{ name: 'grass' }], no_damage_from: [{ name: 'ground' }] } });
    return json({}, 404);
  }
  return null;
});
const link = async (service, token) => (await call('/connections/put', { service, token })).j;
ok((await link('solvedac', 'nobody')).error === 'rejected' && (await link('solvedac', 'pri')).ok, 'solved.ac 연결(없는 핸들 거절)');
let r = await call('/connections/solvedacread', { kind: 'stats' }); ok(r.j.title === 'pri' && r.j.rows[0][1] === 'Gold 3' && r.j.rows.find((x) => x[0] === '푼 문제')[1] === '300', 'solved.ac 티어(13 은 Gold 3)');
ok(!!(await link('codeforces', 'bad name')).error && (await link('codeforces', 'pri')).ok, 'Codeforces 연결');
r = await call('/connections/codeforcesread', { kind: 'stats' }); ok(r.j.rows[1][1] === '1400' && r.j.items[0].t === '대회1' && r.j.items[0].m === '1300 → 1400 · 50위', 'Codeforces 레이팅과 대회 기록');
r = await call('/connections/codeforcesread', { kind: 'recent' }); ok(r.j.items[0].t === '문제 A' && r.j.items[0].m === 'OK · 800', 'Codeforces 최근 제출');
ok((await link('anilist', 'pri')).ok, 'AniList 연결');
r = await call('/connections/anilistread', { kind: 'completed' }); ok(r.j.items[0].t === 'Top EN' && r.j.items[0].m === '점수 10', 'AniList 점수 높은 순');
r = await call('/connections/anilistread', { kind: 'watching' }); ok(r.j.items[1].m === '12/12화' && r.j.items[0].m === '3/?화', 'AniList 보는 중');
ok((await link('opendota', '76561198000000001')).error === 'rejected' && (await link('opendota', '1234567')).ok, 'OpenDota 연결(Steam ID 64 는 32 로 바꾼다. 여기선 없는 계정 거절, 계정 번호는 연결)');
r = await call('/connections/opendotaread', { kind: 'recent' }); ok(r.j.items[0].t === '승 · Anti-Mage' && r.j.items[1].t === '패 · Axe' && r.j.rows[0][1] === '10승 5패', 'OpenDota 최근 경기(슬롯으로 진영 판단)');
ok((await link('speedrun', 'pri')).ok, 'Speedrun 연결'); r = await call('/connections/speedrunread', {}); ok(r.j.items[0].m === '3위 · 1:02:05', 'Speedrun 기록');
ok((await link('devto', 'pri')).ok, 'Dev.to 연결'); r = await call('/connections/devtoread', {}); ok(r.j.items[0].t === 'B' && r.j.rows[1][1] === '10', 'Dev.to 반응 순');
ok((await link('lemmy', 'pri@127.0.0.1')).error === 'rejected' && (await link('lemmy', 'nobody@lemmy.test')).error === 'rejected' && (await link('lemmy', 'pri@lemmy.test')).ok, 'Lemmy 이름@서버(IP 주소는 거절)');
r = await call('/connections/lemmyread', {}); ok(r.j.items[0].m === '점수 5 · 댓글 1 · c', 'Lemmy 글');
r = await call('/connections/lobstersread', {}); ok(r.j.items[0].m === '20점 · 댓글 3 · a.com', 'Lobsters(연결 없이)');
r = await call('/connections/pokemonread', { q: 'Charizard' }); ok(r.j.rows.find((x) => x[0] === '약점')[1] === '물, 바위(4배), 전기, 얼음' && r.j.rows.find((x) => x[0] === '효과 없음')[1] === '땅' && r.j.rows.find((x) => x[0] === '잘 막는 타입')[1] === '불꽃, 풀(1/4)', 'PokeAPI 리자몽: 바위 4배, 땅 효과 없음, 풀 1/4');
r = await call('/connections/pokemonread', { q: 'nopokemon' }); ok(r.j.error === 'nofound', '없는 포켓몬');
r = await call('/connections/pokemonread', { q: '../x' }); ok(r.s === 400, '이상한 이름');
const lim = await Promise.all(Array.from({ length: 25 }, () => call('/connections/lobstersread', {}))); ok(lim.some((x) => x.s === 429), '분당 한도');
console.log('pubconn.test.mjs OK (' + n + ')');
