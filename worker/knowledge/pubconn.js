// 공개 정보를 읽는 앱들(등록·심사·키·로그인 없음). 계정 이름만 넣는 것: solved.ac, Codeforces, AniList, OpenDota, Speedrun.com, Dev.to, Lemmy. 연결 없이 되는 것: Lobsters, PokeAPI.
// 모두 읽기만 한다. 길 이름은 <앱>read 이고 {kind, q} 를 받아 화면이 그대로 그리는 모양 { title, rows: [[이름, 값]], items: [{ t, m }] } 로 돌려준다.
// 확인 못 한 것: 실제 시험(경로는 각 서비스 공개 API 문서를 따랐다). 응답 모양이 바뀌면 「가져오지 못했어요」가 된다.
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { http, failOf, str, limiter } from './oaref.js';

const UA = 'taloric-knowledge (public record lookup)';
const ok = limiter(20);
const num = (v) => Number(v) || 0;
const get = (url, headers) => http(url, { headers: { 'user-agent': UA, accept: 'application/json', ...(headers || {}) } });
const out = (title, rows, items) => ({ body: { title: str(title, 100), rows: rows.filter((r) => r[1] !== '' && r[1] != null).map((r) => [str(r[0], 30), str(String(r[1]), 120)]), items: (items || []).slice(0, 12).map((x) => ({ t: str(x.t, 160), m: str(x.m, 120) })) } });

// 계정 이름을 받는 앱 하나를 등록한다: reg = { id, name, min, re, label(token)→Promise<라벨|''>, read(name, kind, q)→Promise<out(...)|{error}> }
function account(reg) {
  registerProvider(reg.id, {
    name: reg.name, minLen: reg.min,
    async check(token) {
      if (!reg.re.test(token)) throw new Error('shape');
      const label = await reg.label(token); if (!label) throw new Error('rejected');
      return { label: str(label, 60), meta: {} };
    }
  });
  registerRoute(reg.id + 'read', async (env, d, uid, b) => {
    const c = await loadToken(env, d, uid, reg.id);
    if (!c || !reg.re.test(c.token)) return { body: { error: 'unlinked' } };
    if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
    return reg.read(c.token, str(b.kind, 12), str(b.q, 60), c.label);
  });
}
const fail = (r) => ({ body: { error: failOf(r) } });

// ---------- solved.ac (백준 핸들) ----------
const TIERS = ['Unrated', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby'];
const tierName = (t) => (t <= 0 ? 'Unrated' : TIERS[Math.ceil(t / 5)] + ' ' + (5 - ((t - 1) % 5)));
account({
  id: 'solvedac', name: 'solved.ac', min: 2, re: /^[A-Za-z0-9_]{2,20}$/,
  label: async (h) => { const r = await get('https://solved.ac/api/v3/user/show?handle=' + h); return r.s === 200 && r.j && r.j.handle ? r.j.handle : ''; },
  read: async (h) => {
    const r = await get('https://solved.ac/api/v3/user/show?handle=' + h); if (r.s !== 200 || !r.j) return fail(r);
    return out(r.j.handle, [['티어', tierName(num(r.j.tier))], ['레이팅', num(r.j.rating)], ['푼 문제', num(r.j.solvedCount)], ['순위', num(r.j.rank) ? num(r.j.rank) + '위' : ''], ['최장 연속', num(r.j.maxStreak) ? num(r.j.maxStreak) + '일' : '']], []);
  }
});

// ---------- Codeforces ----------
account({
  id: 'codeforces', name: 'Codeforces', min: 3, re: /^[A-Za-z0-9_.-]{3,24}$/,
  label: async (h) => { const r = await get('https://codeforces.com/api/user.info?handles=' + h); return r.s === 200 && r.j && r.j.status === 'OK' && r.j.result[0] ? r.j.result[0].handle : ''; },
  read: async (h, kind) => {
    if (kind === 'recent') {
      const r = await get('https://codeforces.com/api/user.status?handle=' + h + '&from=1&count=10'); if (r.s !== 200 || !r.j || r.j.status !== 'OK') return fail(r);
      return out(h + ' 최근 제출', [], r.j.result.map((x) => ({ t: str(x.problem && x.problem.name, 80), m: str(x.verdict, 30) + (x.problem && x.problem.rating ? ' · ' + x.problem.rating : '') })));
    }
    const [i, c] = await Promise.all([get('https://codeforces.com/api/user.info?handles=' + h), get('https://codeforces.com/api/user.rating?handle=' + h)]);
    const u = i.s === 200 && i.j && i.j.status === 'OK' ? i.j.result[0] : null; if (!u) return fail(i);
    const hist = c.s === 200 && c.j && c.j.status === 'OK' ? c.j.result.slice(-5).reverse() : [];
    return out(u.handle, [['등급', str(u.rank, 30)], ['레이팅', num(u.rating) || '미참가'], ['최고', num(u.maxRating) ? num(u.maxRating) + ' (' + str(u.maxRank, 30) + ')' : '']], hist.map((x) => ({ t: str(x.contestName, 100), m: num(x.oldRating) + ' → ' + num(x.newRating) + ' · ' + num(x.rank) + '위' })));
  }
});

// ---------- AniList (애니·만화 목록, GraphQL 공개) ----------
const AL_Q = 'query($u:String,$s:MediaListStatus){MediaListCollection(userName:$u,type:ANIME,status:$s,sort:SCORE_DESC){lists{entries{score progress media{title{romaji english} episodes}}}}}';
account({
  id: 'anilist', name: 'AniList', min: 2, re: /^[A-Za-z0-9_]{2,20}$/,
  label: async (n) => { const r = await http('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': UA }, body: JSON.stringify({ query: 'query($n:String){User(name:$n){name}}', variables: { n } }) }); return r.s === 200 && r.j && r.j.data && r.j.data.User ? r.j.data.User.name : ''; },
  read: async (n, kind) => {
    const status = kind === 'watching' ? 'CURRENT' : 'COMPLETED';
    const r = await http('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': UA }, body: JSON.stringify({ query: AL_Q, variables: { u: n, s: status } }) });
    const lists = r.s === 200 && r.j && r.j.data && r.j.data.MediaListCollection ? r.j.data.MediaListCollection.lists : null; if (!lists) return fail(r);
    const entries = [].concat(...lists.map((l) => l.entries || [])).sort((a, b) => num(b.score) - num(a.score));
    return out(n + (status === 'CURRENT' ? ' 보는 중' : ' 높은 점수 순'), [['목록', entries.length + '개']], entries.map((e) => ({ t: str(e.media && e.media.title && (e.media.title.english || e.media.title.romaji), 100), m: status === 'CURRENT' ? e.progress + '/' + (num(e.media && e.media.episodes) || '?') + '화' : num(e.score) ? '점수 ' + e.score : '점수 없음' })));
  }
});

// ---------- OpenDota (스팀 ID 로 Dota 2 최근 경기) ----------
const SID64 = 76561197960265728n;
const dotaId = (t) => (/^\d{17}$/.test(t) ? String(BigInt(t) - SID64) : /^\d{1,10}$/.test(t) ? t : '');
account({
  id: 'opendota', name: 'OpenDota', min: 5, re: /^\d{5,17}$/,
  label: async (t) => { const r = await get('https://api.opendota.com/api/players/' + dotaId(t)); return r.s === 200 && r.j && r.j.profile ? str(r.j.profile.personaname, 40) || 'Dota 2' : ''; },
  read: async (t) => {
    const id = dotaId(t), [m, h, p] = await Promise.all([get('https://api.opendota.com/api/players/' + id + '/recentMatches'), get('https://api.opendota.com/api/heroes'), get('https://api.opendota.com/api/players/' + id + '/wl')]);
    if (m.s !== 200 || !Array.isArray(m.j)) return fail(m);
    const hero = {}; (h.s === 200 && Array.isArray(h.j) ? h.j : []).forEach((x) => { hero[x.id] = x.localized_name; });
    return out('최근 20경기', [['전적', p.s === 200 && p.j ? num(p.j.win) + '승 ' + num(p.j.lose) + '패' : '']], m.j.slice(0, 10).map((x) => { const radiant = num(x.player_slot) < 128; return { t: (radiant === !!x.radiant_win ? '승' : '패') + ' · ' + (hero[x.hero_id] || '영웅 ' + num(x.hero_id)), m: num(x.kills) + '/' + num(x.deaths) + '/' + num(x.assists) + ' · ' + Math.round(num(x.duration) / 60) + '분' }; }));
  }
});

// ---------- Speedrun.com ----------
account({
  id: 'speedrun', name: 'Speedrun.com', min: 2, re: /^[A-Za-z0-9_.-]{2,30}$/,
  label: async (n) => { const r = await get('https://www.speedrun.com/api/v1/users/' + encodeURIComponent(n)); return r.s === 200 && r.j && r.j.data && r.j.data.names ? r.j.data.names.international : ''; },
  read: async (n) => {
    const r = await get('https://www.speedrun.com/api/v1/users/' + encodeURIComponent(n) + '/personal-bests?embed=game,category'); if (r.s !== 200 || !r.j || !Array.isArray(r.j.data)) return fail(r);
    const clock = (s) => { s = Math.round(num(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
    return out(n + ' 기록', [['기록 수', r.j.data.length + '개']], r.j.data.sort((a, b) => num(a.place) - num(b.place)).map((x) => ({ t: str(x.game && x.game.data && x.game.data.names && x.game.data.names.international, 60) + ' · ' + str(x.category && x.category.data && x.category.data.name, 50), m: num(x.place) + '위 · ' + clock(x.run && x.run.times && x.run.times.primary_t) })));
  }
});

// ---------- Dev.to ----------
account({
  id: 'devto', name: 'Dev.to', min: 2, re: /^[A-Za-z0-9_]{2,30}$/,
  label: async (n) => { const r = await get('https://dev.to/api/users/by_username?url=' + n); return r.s === 200 && r.j && r.j.username ? r.j.name || r.j.username : ''; },
  read: async (n) => {
    const r = await get('https://dev.to/api/articles?username=' + n + '&per_page=15'); if (r.s !== 200 || !Array.isArray(r.j)) return fail(r);
    const arts = r.j.slice().sort((a, b) => num(b.public_reactions_count) - num(a.public_reactions_count));
    return out(n + ' 글', [['글', r.j.length + '개(최근 15)'], ['반응 합계', r.j.reduce((s, x) => s + num(x.public_reactions_count), 0)]], arts.map((x) => ({ t: str(x.title, 100), m: '반응 ' + num(x.public_reactions_count) + ' · 댓글 ' + num(x.comments_count) })));
  }
});

// ---------- Lemmy (이름@서버) ----------
const LM = /^([A-Za-z0-9_]{1,40})@((?:[a-z0-9-]+\.)+[a-z]{2,})$/i;
account({
  id: 'lemmy', name: 'Lemmy', min: 7, re: LM,
  label: async (t) => { const m = LM.exec(t), r = await get('https://' + m[2].toLowerCase() + '/api/v3/user?username=' + m[1] + '&limit=1'); return r.s === 200 && r.j && r.j.person_view ? str(r.j.person_view.person.display_name, 40) || m[1] : ''; },
  read: async (t) => {
    const m = LM.exec(t), r = await get('https://' + m[2].toLowerCase() + '/api/v3/user?username=' + m[1] + '&sort=New&limit=20'); if (r.s !== 200 || !r.j || !Array.isArray(r.j.posts)) return fail(r);
    return out(m[1] + ' 글', [['글', num(r.j.person_view && r.j.person_view.counts && r.j.person_view.counts.post_count) + '개']], r.j.posts.map((x) => ({ t: str(x.post && x.post.name, 120), m: '점수 ' + num(x.counts && x.counts.score) + ' · 댓글 ' + num(x.counts && x.counts.comments) + ' · ' + str(x.community && x.community.name, 40) })));
  }
});

// ---------- 연결 없이: Lobsters, PokeAPI ----------
registerRoute('lobstersread', async (env, d, uid) => {
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const r = await get('https://lobste.rs/hottest.json'); if (r.s !== 200 || !Array.isArray(r.j)) return fail(r);
  return out('Lobsters 인기 글', [], r.j.slice(0, 15).map((x) => { let h = ''; try { h = new URL(x.url).hostname.replace(/^www\./, ''); } catch (e) { h = ''; } return { t: str(x.title, 120), m: num(x.score) + '점 · 댓글 ' + num(x.comment_count) + (h ? ' · ' + h : '') }; }));
});
const TYPE_KO = { normal: '노말', fire: '불꽃', water: '물', electric: '전기', grass: '풀', ice: '얼음', fighting: '격투', poison: '독', ground: '땅', flying: '비행', psychic: '에스퍼', bug: '벌레', rock: '바위', ghost: '고스트', dragon: '드래곤', dark: '악', steel: '강철', fairy: '페어리' };
registerRoute('pokemonread', async (env, d, uid, b) => {
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const name = str(b.q, 40).trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9-]{1,40}$/.test(name)) return { s: 400, body: { error: 'bad' } };
  const p = await get('https://pokeapi.co/api/v2/pokemon/' + name); if (p.s !== 200 || !p.j || !Array.isArray(p.j.types)) return p.s === 404 ? { body: { error: 'nofound' } } : fail(p);
  const types = p.j.types.map((t) => str(t.type && t.type.name, 20)), mult = {};
  for (const t of types) {
    const r = await get('https://pokeapi.co/api/v2/type/' + t); const dr = r.s === 200 && r.j && r.j.damage_relations; if (!dr) return fail(r);
    [['double_damage_from', 2], ['half_damage_from', 0.5], ['no_damage_from', 0]].forEach(([k, f]) => (dr[k] || []).forEach((x) => { mult[x.name] = (mult[x.name] === undefined ? 1 : mult[x.name]) * f; }));
  }
  const list = (f) => Object.keys(mult).filter((k) => f(mult[k])).map((k) => (TYPE_KO[k] || k) + (mult[k] === 4 ? '(4배)' : mult[k] === 0.25 ? '(1/4)' : '')).join(', ');
  return out(str(p.j.name, 40), [['타입', types.map((t) => TYPE_KO[t] || t).join(', ')], ['약점', list((m) => m > 1)], ['잘 막는 타입', list((m) => m < 1 && m > 0)], ['효과 없음', list((m) => m === 0)]], []);
});
