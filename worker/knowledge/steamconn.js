// Steam 연결 (/connections/steamlibrary). 내 게임 목록과 플레이 시간을 읽는다(읽기만 한다. 쓰기·구매·친구 요청은 없다).
// 붙여 넣는 것(셋 중 하나): ① Steam ID 숫자 17자리 ② 프로필 주소(steamcommunity.com/profiles/… 또는 /id/…) ③ 「API키:Steam ID」(키는 steamcommunity.com/dev/apikey 에서 무료).
// 키가 없으면 공개 프로필의 게임 목록(xml)을 읽고, 키가 있으면 공식 Web API 를 쓴다. 어느 쪽이든 프로필의 「게임 세부 정보」가 공개여야 시간이 보인다.
// 확인 못 한 것: 실제 계정 시험(경로는 공식 문서의 IPlayerService/GetOwnedGames, ISteamUser/GetPlayerSummaries·ResolveVanityURL 과 공개 프로필 xml 모양을 따랐다), 요청 한도.
import { registerProvider, registerRoute, loadToken } from './connections.js';

export const STEAM_LIMITS = { top: 40, recent: 10, readMin: 12, timeoutMs: 15000, xmlMax: 2_000_000 };
const API = 'https://api.steampowered.com', COMMUNITY = 'https://steamcommunity.com';
const recent = new Map();
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

// 토큰 → { key, kind: 'id'|'vanity', v } 또는 null
export function parseToken(token) {
  const t = String(token || '').trim();
  let m = /^([0-9A-Fa-f]{32}):(7656\d{13})$/.exec(t); if (m) return { key: m[1], kind: 'id', v: m[2] };
  m = /^([0-9A-Fa-f]{32}):([A-Za-z0-9_-]{2,32})$/.exec(t); if (m) return { key: m[1], kind: 'vanity', v: m[2] };
  m = /^(7656\d{13})$/.exec(t); if (m) return { key: '', kind: 'id', v: m[1] };
  m = /^https:\/\/steamcommunity\.com\/(profiles|id)\/([A-Za-z0-9_-]{2,40})\/?$/.exec(t);
  if (m) return m[1] === 'profiles' ? (/^7656\d{13}$/.test(m[2]) ? { key: '', kind: 'id', v: m[2] } : null) : { key: '', kind: 'vanity', v: m[2] };
  return null;
}

async function get(url, wantText) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), STEAM_LIMITS.timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'manual', headers: { 'accept-language': 'en' } });
    if (wantText) { const t = (await r.text().catch(() => '')).slice(0, STEAM_LIMITS.xmlMax); return { s: r.status, t }; }
    return { s: r.status, j: await r.json().catch(() => null) };
  } catch (e) { return { s: 0, j: null, t: '' }; } finally { clearTimeout(timer); }
}
const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const cdata = (s) => String(s || '').replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '').trim();
const tag = (xml, name) => { const m = new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>').exec(xml); return m ? cdata(m[1]) : ''; };
const hoursOf = (s) => Math.round((parseFloat(String(s || '0').replace(/,/g, '')) || 0) * 60);

// → { name, games: [{ name, min, recent }] } | { error }
export async function fetchLibrary(ref) {
  if (ref.key) {
    let id = ref.v;
    if (ref.kind === 'vanity') {
      const r = await get(API + '/ISteamUser/ResolveVanityURL/v1/?key=' + ref.key + '&vanityurl=' + encodeURIComponent(ref.v));
      if (r.s !== 200) return { error: failOf(r) };
      if (!r.j || !r.j.response || r.j.response.success !== 1 || !/^7656\d{13}$/.test(String(r.j.response.steamid))) return { error: 'nofound' };
      id = r.j.response.steamid;
    }
    const p = await get(API + '/ISteamUser/GetPlayerSummaries/v2/?key=' + ref.key + '&steamids=' + id);
    if (p.s !== 200) return { error: failOf(p) };
    const pl = p.j && p.j.response && p.j.response.players && p.j.response.players[0];
    if (!pl) return { error: 'nofound' };
    const name = str(pl.personaname, 60) || 'Steam';
    const g = await get(API + '/IPlayerService/GetOwnedGames/v1/?key=' + ref.key + '&steamid=' + id + '&include_appinfo=1&include_played_free_games=1&format=json');
    if (g.s !== 200) return { error: failOf(g) };
    const list = g.j && g.j.response && g.j.response.games;
    if (!Array.isArray(list)) return { error: 'private', name };   // 게임 세부 정보가 비공개면 games 가 비어 온다
    return { name, games: list.map((x) => ({ id: Number(x.appid) || 0, name: str(x.name, 120), min: Number(x.playtime_forever) || 0, recent: Number(x.playtime_2weeks) || 0 })).filter((x) => x.name) };
  }
  const base = COMMUNITY + (ref.kind === 'id' ? '/profiles/' : '/id/') + encodeURIComponent(ref.v);
  const p = await get(base + '/?xml=1', true);
  if (p.s !== 200) return { error: failOf(p) };
  if (!/<profile>/.test(p.t) || /<error>/.test(p.t)) return { error: 'nofound' };
  const name = tag(p.t, 'steamID').slice(0, 60) || 'Steam';
  if (/<privacyState>(?!public)/.test(p.t)) return { error: 'private', name };
  const g = await get(base + '/games?tab=all&xml=1', true);
  if (g.s !== 200) return { error: failOf(g) };
  if (!/<gamesList>/.test(g.t)) return { error: 'private', name };
  const games = [];
  for (const m of g.t.matchAll(/<game>([\s\S]*?)<\/game>/g)) {
    const nm = tag(m[1], 'name').slice(0, 120); if (!nm) continue;
    games.push({ id: Number(tag(m[1], 'appID')) || 0, name: nm, min: hoursOf(tag(m[1], 'hoursOnRecord')), recent: hoursOf(tag(m[1], 'hoursLast2Weeks')) });
  }
  return { name, games };
}

registerProvider('steam', {
  name: 'Steam',
  async check(token) {
    const ref = parseToken(token); if (!ref) throw new Error('shape');
    const lib = await fetchLibrary(ref);
    if (lib.error) throw new Error(lib.error);
    return { label: lib.name, meta: { name: lib.name, keyed: !!ref.key } };   // Steam ID 와 키는 저장 meta 에 넣지 않는다
  }
});

// ---- 도전과제 (/connections/steamachieve): 내가 못 딴 것을 전 세계 달성률 높은 순(쉬운 순)으로 ----
export const ACH_LIMITS = { max: 30 };
const unent = (t) => String(t || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
const clip = (s, n) => String(s || '').slice(0, n);

// 전 세계 달성률(키 없이 된다): { apiname → % }
async function globalPercents(appid) {
  const r = await get(API + '/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=' + appid);
  const list = r.s === 200 && r.j && r.j.achievementpercentages && r.j.achievementpercentages.achievements;
  const m = {}; if (Array.isArray(list)) for (const a of list) if (a && a.name != null) m[String(a.name)] = Number(a.percent) || 0;
  return m;
}
// 공개 도전과제 페이지(내 정보 없이 이름·설명·달성률). 내 게임 세부 정보가 비공개일 때 「이 게임에서 쉬운 것」으로만 쓴다
export function parseAchievePage(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<div class="achieveRow\s*[^"]*">([\s\S]*?)<\/div>\s*<div style="clear/g)) {
    const b = m[1], pct = /achievePercent[^>]*>\s*([0-9.]+)\s*%/.exec(b), nm = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(b), ds = /<h5[^>]*>([\s\S]*?)<\/h5>/.exec(b);
    if (nm && pct) out.push({ n: clip(unent(nm[1]), 80), d: clip(unent(ds && ds[1]), 160), p: Number(pct[1]) });
  }
  return out;
}
const byEasy = (a, b) => (b.p - a.p) || a.n.localeCompare(b.n);
// → { total, done, left: [{ n, d, p }], hasMine } | { error }   (error: private | noach | nofound | denied | limit | net | upstream)
export async function fetchAchievements(ref, appid) {
  const pcts = await globalPercents(appid);
  let rows = null;   // [{ api, n, d, got }]
  if (ref.key) {
    let id = ref.v;
    if (ref.kind === 'vanity') {
      const r = await get(API + '/ISteamUser/ResolveVanityURL/v1/?key=' + ref.key + '&vanityurl=' + encodeURIComponent(ref.v));
      if (r.s !== 200) return { error: failOf(r) };
      if (!r.j || !r.j.response || r.j.response.success !== 1) return { error: 'nofound' };
      id = r.j.response.steamid;
    }
    const a = await get(API + '/ISteamUserStats/GetPlayerAchievements/v1/?key=' + ref.key + '&steamid=' + id + '&appid=' + appid + '&l=koreana');
    if (a.s === 403) return { error: 'private' };
    if (a.s !== 200 && a.s !== 400) return { error: failOf(a) };
    const ps = a.j && a.j.playerstats;
    if (!ps || ps.success === false || !Array.isArray(ps.achievements)) return { error: /not public|private/i.test(String(ps && ps.error)) ? 'private' : 'noach' };
    rows = ps.achievements.map((x) => ({ api: String(x.apiname), n: clip(unent(x.name) || x.apiname, 80), d: clip(unent(x.description), 160), got: x.achieved === 1 }));
  } else {
    const base = COMMUNITY + (ref.kind === 'id' ? '/profiles/' : '/id/') + encodeURIComponent(ref.v);
    const r = await get(base + '/stats/' + appid + '/?xml=1&l=koreana', true);
    if (r.s !== 200) return { error: failOf(r) };
    if (/<privacyState>(?!public)/.test(r.t) || /<error>[^<]*private/i.test(r.t)) return { error: 'private' };
    rows = [];
    for (const m of r.t.matchAll(/<achievement closed="(\d)">([\s\S]*?)<\/achievement>/g)) {
      const api = tag(m[2], 'apiname'); if (!api) continue;
      rows.push({ api, n: clip(unent(tag(m[2], 'name')) || api, 80), d: clip(unent(tag(m[2], 'description')), 160), got: m[1] === '1' });
    }
    if (!rows.length) return { error: /<error>/.test(r.t) ? 'private' : 'noach' };
  }
  const left = rows.filter((x) => !x.got).map((x) => ({ n: x.n, d: x.d, p: Math.round((pcts[x.api] || 0) * 10) / 10 })).sort(byEasy);
  return { total: rows.length, done: rows.length - left.length, left: left.slice(0, ACH_LIMITS.max), hasMine: true };
}
// 내 게임 세부 정보가 비공개일 때: 이 게임에서 달성률이 높은(쉬운) 도전과제만
export async function fetchEasyOnly(appid) {
  const r = await get(COMMUNITY + '/stats/' + appid + '/achievements/?l=koreana', true);
  if (r.s !== 200) return { error: failOf(r) };
  const rows = parseAchievePage(r.t); if (!rows.length) return { error: 'private' };
  rows.sort(byEasy);
  return { total: rows.length, done: 0, left: rows.slice(0, ACH_LIMITS.max), hasMine: false };
}

const h1 = (min) => Math.round(min / 6) / 10;   // 분 → 시간(소수 한 자리)
export function summarize(games) {
  const played = games.filter((g) => g.min > 0).sort((a, b) => b.min - a.min);
  const rec = games.filter((g) => g.recent > 0).sort((a, b) => b.recent - a.recent);
  const total = games.reduce((s, g) => s + g.min, 0);
  return {
    total: games.length, played: played.length, unplayed: games.length - played.length, hours: Math.round(total / 60),
    top: played.slice(0, STEAM_LIMITS.top).map((g) => ({ name: g.name, hours: h1(g.min), recent: h1(g.recent) })),
    recent: rec.slice(0, STEAM_LIMITS.recent).map((g) => ({ name: g.name, hours: h1(g.recent) })),
    all: [...games].sort((a, b) => b.min - a.min).slice(0, 300).filter((g) => g.id).map((g) => [g.id, g.name]),   // 어느 게임인지 고를 때만 쓴다(AI 에게 이름과 번호를 준다)
    unplayedNames: games.filter((g) => g.min === 0).slice(0, 20).map((g) => g.name)
  };
}

async function library(env, d, uid) {
  const c = await loadToken(env, d, uid, 'steam');
  if (!c) return { body: { error: 'unlinked' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= STEAM_LIMITS.readMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const ref = parseToken(c.token); if (!ref) return { body: { error: 'denied' } };
  const lib = await fetchLibrary(ref);
  if (lib.error) return { body: { error: lib.error } };
  return { body: { name: lib.name, ...summarize(lib.games) } };
}
registerRoute('steamlibrary', library);

async function achievements(env, d, uid, body) {
  const appid = Number(body && body.appid);
  if (!Number.isInteger(appid) || appid < 1 || appid > 100000000) return { s: 400, body: { error: 'bad' } };
  const c = await loadToken(env, d, uid, 'steam');
  if (!c) return { body: { error: 'unlinked' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= STEAM_LIMITS.readMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits);
  const ref = parseToken(c.token); if (!ref) return { body: { error: 'denied' } };
  let r = await fetchAchievements(ref, appid);
  if (r.error === 'private') r = await fetchEasyOnly(appid).then((x) => (x.error ? { error: 'private' } : { ...x, private: true }));
  return { body: r };
}
registerRoute('steamachieve', achievements);
