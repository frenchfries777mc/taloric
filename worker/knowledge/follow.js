// 지켜보기 (/connections/follow*): 채팅에서 "Steam 찜한 게임 세일하면 알려줘", "Codeforces 대회 열리면 알려줘"처럼 말하면, 이미 연결된 서비스(또는 공개 정보)를 주기적으로 확인해서 바뀐 것만 알린다.
// 이 파일이 하는 일: ① 무엇을 지켜볼 수 있는지의 목록(FEEDS)과 값 검사 ② 서비스별 확인과 "무엇이 새로 생겼나" 비교(순수 함수, 시험 가능) ③ 만들기·보기·멈추기·옮기기 길 ④ 10분 크론에서 때가 된 것을 확인하는 followTick.
// 원칙: 무엇을 지켜볼지는 사용자의 말을 AI 가 목록 중에서 고르게 하지만, 서버는 AI 의 답을 믿지 않고 FEEDS 목록과 값 모양으로 다시 검사한다(목록에 없는 것·이상한 값은 거절).
//       확인은 읽기뿐이다. 토큰은 서버 안에서만 풀어 쓰고 알림·로그에 남기지 않는다. 처음 확인 때 이미 있던 것은 알리지 않고 기준으로만 삼는다(알림 폭탄 방지).
// 한도: 사람당 8개, 6시간마다 확인, 하루 알림 10개. 상태 글은 작게만 둔다(DB 용량).
// 확인 못 한 것: 실제 서비스 호출(Steam 찜 목록 API 응답 모양, appdetails 가격 모양은 공식 문서와 알려진 모양을 따랐다). 모양이 바뀌면 확인이 실패로 쌓이다가 멈춘다.
import { registerRoute, loadToken } from './connections.js';
import { http, str } from './oaref.js';
import { parseToken as steamRef } from './steamconn.js';

const UA = 'taloric-knowledge (follow)';
const UUIDRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const FOLLOW_LIMITS = { perUser: 8, notifPerDay: 10, eventsPerTick: 3, batch: 10, intervalMin: 360, failStop: 6, stateMax: 6000, wishMax: 100, chunk: 25 };
const num = (v) => Number(v) || 0;
const getJ = (url, headers) => http(url, { headers: { 'user-agent': UA, accept: 'application/json', ...(headers || {}) } });

// ---------------- 목록과 값 검사 ----------------
// needs: 연결이 있어야 하는 서비스(없으면 공개 정보). name: 사용자에게 보이는 이름.
export const FEEDS = {
  steam_sale: { name: 'Steam 찜 목록 세일', needs: 'steam' },
  cf_contest: { name: 'Codeforces 새 대회', needs: null },
  cf_rating: { name: 'Codeforces 레이팅 변화', needs: 'codeforces' },
  gh_release: { name: 'GitHub 새 릴리스', needs: null }
};
const REPO = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
// → 검사를 통과한 params 또는 null
export function cleanParams(feed, p) {
  if (!Object.prototype.hasOwnProperty.call(FEEDS, feed)) return null;
  p = p && typeof p === 'object' ? p : {};
  if (feed === 'gh_release') { const r = String(p.repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '').replace(/\.git$/, ''); return REPO.test(r) && !r.split('/').some((x) => /^\.+$/.test(x)) ? { repo: r } : null; }
  return {};
}
export const feedLabel = (feed, params) => (FEEDS[feed] ? FEEDS[feed].name + (feed === 'gh_release' && params && params.repo ? ' (' + params.repo + ')' : '') : feed);

// ---------------- 비교(순수) ----------------
// 세일: prev = { sale: { appid: 할인% } }, cur = [{ appid, pct, final, initial }]. 새로 세일이 시작됐거나 할인이 더 커진 것만 알린다.
export function diffSale(prev, cur) {
  const before = prev && prev.sale && typeof prev.sale === 'object' ? prev.sale : null, sale = {}, events = [];
  for (const x of cur) if (x.pct > 0) sale[x.appid] = x.pct;
  if (before) for (const x of cur) if (x.pct > 0 && !(before[x.appid] >= x.pct)) events.push(x);
  return { state: { sale }, events, first: !before };
}
// 대회: prev = { ids: [...] } (예정 대회 번호). 처음 보는 예정 대회만 알린다.
export function diffContests(prev, upcoming) {
  const seen = new Set(prev && Array.isArray(prev.ids) ? prev.ids : []), events = upcoming.filter((c) => !seen.has(c.id));
  return { state: { ids: upcoming.map((c) => c.id).slice(0, 40) }, events: prev && Array.isArray(prev.ids) ? events : [], first: !(prev && Array.isArray(prev.ids)) };
}
// 레이팅: prev = { cid: 마지막으로 본 대회 번호 }. 새 대회 결과가 생기면 알린다.
export function diffRating(prev, last) {
  if (!last) return { state: prev || {}, events: [], first: !(prev && prev.cid != null) };
  const first = !(prev && prev.cid != null);
  return { state: { cid: last.contestId }, events: !first && prev.cid !== last.contestId ? [last] : [], first };
}
// 릴리스: prev = { tag }. 태그가 달라지면 알린다.
export function diffRelease(prev, rel) {
  if (!rel || !rel.tag) return { state: prev || {}, events: [], first: !(prev && prev.tag) };
  const first = !(prev && prev.tag);
  return { state: { tag: rel.tag }, events: !first && prev.tag !== rel.tag ? [rel] : [], first };
}

// ---------------- 서비스별 확인 ----------------
const won = (s) => str(String(s || ''), 30);
async function steamId(ref) {
  if (ref.kind === 'id') return ref.v;
  if (ref.key) { const r = await getJ('https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=' + ref.key + '&vanityurl=' + encodeURIComponent(ref.v)); const id = r.j && r.j.response && r.j.response.steamid; return /^7656\d{13}$/.test(String(id)) ? String(id) : ''; }
  const r = await http('https://steamcommunity.com/id/' + encodeURIComponent(ref.v) + '/?xml=1', { headers: { 'user-agent': UA } }, true);
  const m = /<steamID64>(\d{17})<\/steamID64>/.exec(r.t || ''); return m ? m[1] : '';
}
async function pollSteam(f, ctx) {
  const c = await ctx.token(f.user_id, 'steam'); if (!c) return { error: 'unlinked' };
  const ref = steamRef(c.token); if (!ref) return { error: 'unlinked' };
  const id = await steamId(ref); if (!id) return { error: 'upstream' };
  const w = await getJ('https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=' + id);
  if (w.s !== 200 || !w.j || !w.j.response) return { error: w.s === 403 ? 'private' : 'upstream' };
  const ids = (Array.isArray(w.j.response.items) ? w.j.response.items : []).map((x) => num(x.appid)).filter((x) => x > 0).slice(0, FOLLOW_LIMITS.wishMax);
  const cur = [];
  for (let i = 0; i < ids.length; i += FOLLOW_LIMITS.chunk) {
    const part = ids.slice(i, i + FOLLOW_LIMITS.chunk);
    const r = await getJ('https://store.steampowered.com/api/appdetails?filters=price_overview&cc=kr&l=korean&appids=' + part.join(','));
    if (r.s !== 200 || !r.j) return { error: 'upstream' };
    for (const a of part) { const p = r.j[a] && r.j[a].success && r.j[a].data && r.j[a].data.price_overview; if (p) cur.push({ appid: a, pct: num(p.discount_percent), final: won(p.final_formatted), initial: won(p.initial_formatted) }); }
  }
  const d = diffSale(f.state, cur), events = [];
  for (const x of d.events.slice(0, FOLLOW_LIMITS.eventsPerTick)) {
    const n = await getJ('https://store.steampowered.com/api/appdetails?filters=basic&cc=kr&l=korean&appids=' + x.appid), name = str(n.j && n.j[x.appid] && n.j[x.appid].data && n.j[x.appid].data.name, 80) || 'Steam 게임 ' + x.appid;
    events.push({ title: name + ' ' + x.pct + '% 세일', body: (x.initial && x.final ? x.initial + ' → ' + x.final : '') + (x.pct ? ' (' + x.pct + '% 할인)' : ''), url: 'https://store.steampowered.com/app/' + x.appid });
  }
  const now = cur.filter((x) => x.pct > 0).length;
  return { state: d.state, events: d.first ? [] : events, first: d.first, intro: '찜 목록 ' + ids.length + '개 중 지금 세일 중인 건 ' + now + '개예요.' };
}
async function pollContest(f, ctx) {
  const r = await ctx.get('https://codeforces.com/api/contest.list?gym=false'); if (r.s !== 200 || !r.j || r.j.status !== 'OK' || !Array.isArray(r.j.result)) return { error: 'upstream' };
  const up = r.j.result.filter((c) => c.phase === 'BEFORE').sort((a, b) => num(a.startTimeSeconds) - num(b.startTimeSeconds)).map((c) => ({ id: num(c.id), name: str(c.name, 100), at: num(c.startTimeSeconds), min: Math.round(num(c.durationSeconds) / 60) }));
  const d = diffContests(f.state, up), kst = (s) => new Date(s * 1000 + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');
  return {
    state: d.state, first: d.first,
    events: d.events.slice(0, FOLLOW_LIMITS.eventsPerTick).map((c) => ({ title: c.name, body: (c.at ? '시작 ' + kst(c.at) + ' (한국 시간)' : '') + ' · ' + c.min + '분', url: 'https://codeforces.com/contests/' + c.id })),
    intro: up.length ? '지금 예정된 대회: ' + up.slice(0, 2).map((c) => c.name + (c.at ? ' (' + kst(c.at) + ')' : '')).join(', ') + '.' : '지금 예정된 대회는 없어요.'
  };
}
async function pollRating(f, ctx) {
  const c = await ctx.token(f.user_id, 'codeforces'); if (!c || !/^[A-Za-z0-9_.-]{3,24}$/.test(c.token)) return { error: 'unlinked' };
  const r = await ctx.get('https://codeforces.com/api/user.rating?handle=' + encodeURIComponent(c.token)); if (r.s !== 200 || !r.j || r.j.status !== 'OK' || !Array.isArray(r.j.result)) return { error: 'upstream' };
  const last = r.j.result[r.j.result.length - 1] || null, d = diffRating(f.state, last);
  return {
    state: d.state, first: d.first,
    events: d.events.map((x) => ({ title: '레이팅 ' + num(x.oldRating) + ' → ' + num(x.newRating), body: str(x.contestName, 100) + ' · ' + num(x.rank) + '위', url: 'https://codeforces.com/profile/' + encodeURIComponent(c.token) })),
    intro: last ? '지금 레이팅은 ' + num(last.newRating) + '이에요.' : '아직 대회 기록이 없어요.'
  };
}
async function pollRelease(f, ctx) {
  const repo = cleanParams('gh_release', f.params); if (!repo) return { error: 'bad' };
  const r = await ctx.get('https://api.github.com/repos/' + repo.repo + '/releases/latest', { accept: 'application/vnd.github+json' });
  if (r.s === 404) { const t = await ctx.get('https://api.github.com/repos/' + repo.repo + '/tags?per_page=1', { accept: 'application/vnd.github+json' }); if (t.s === 200 && Array.isArray(t.j) && t.j[0]) { const d = diffRelease(f.state, { tag: str(t.j[0].name, 80) }); return { state: d.state, first: d.first, events: d.events.map((x) => ({ title: repo.repo + ' ' + x.tag, body: '새 태그가 생겼어요.', url: 'https://github.com/' + repo.repo + '/tags' })), intro: '지금 최신 태그는 ' + str(t.j[0].name, 80) + '예요.' }; } return { error: 'nofound' }; }
  if (r.s !== 200 || !r.j) return { error: r.s === 403 || r.s === 429 ? 'limit' : 'upstream' };
  const rel = { tag: str(r.j.tag_name, 80), name: str(r.j.name, 100), url: str(r.j.html_url, 300) }, d = diffRelease(f.state, rel);
  return { state: d.state, first: d.first, events: d.events.map((x) => ({ title: repo.repo + ' ' + x.tag, body: x.name && x.name !== x.tag ? x.name : '새 릴리스가 나왔어요.', url: /^https:\/\/github\.com\//.test(x.url) ? x.url : 'https://github.com/' + repo.repo + '/releases' })), intro: '지금 최신 릴리스는 ' + rel.tag + '예요.' };
}
export const POLL = { steam_sale: pollSteam, cf_contest: pollContest, cf_rating: pollRating, gh_release: pollRelease };

// 한 번 확인: { error } 또는 { state, events, first, intro }. 상태가 너무 크면 버린다.
export async function pollOne(f, ctx) {
  const fn = POLL[f.feed]; if (!fn) return { error: 'bad' };
  try { const r = await fn(f, ctx); if (r && r.state && JSON.stringify(r.state).length > FOLLOW_LIMITS.stateMax) r.state = {}; return r; } catch (e) { return { error: 'upstream' }; }
}
function makeCtx(env, d) {
  const cache = new Map();   // 같은 주소는 이번 확인 안에서 한 번만 부른다(대회 목록처럼 모두가 같은 것)
  return {
    get: (url, headers) => { const k = url + JSON.stringify(headers || {}); if (!cache.has(k)) cache.set(k, getJ(url, headers)); return cache.get(k); },
    token: (uid, service) => loadToken(env, d, uid, service)
  };
}

// ---------------- 길 ----------------
const bodyOf = (b) => ({ body: b });
const iso = (ms) => new Date(ms).toISOString();
const COLS = 'id,feed,params,note,project_id,conv_id,status,created_at,last_checked_at,last_notified_at';
const brief = (r) => ({ id: r.id, feed: r.feed, label: feedLabel(r.feed, r.params), note: r.note, project_id: r.project_id || null, conv_id: r.conv_id || null, status: r.status, last_checked_at: r.last_checked_at || null, last_notified_at: r.last_notified_at || null });

registerRoute('followadd', async (env, d, uid, b) => {
  const feed = str(b.feed, 30), params = cleanParams(feed, b.params);
  if (!params) return bodyOf({ error: 'bad' });
  const rows = (await d.rest(env, 'taloric_follows?select=' + COLS + '&user_id=eq.' + uid + '&status=neq.stopped&limit=50')) || [];
  if (rows.length >= FOLLOW_LIMITS.perUser) return bodyOf({ error: 'full', max: FOLLOW_LIMITS.perUser });
  const same = rows.find((r) => r.feed === feed && JSON.stringify(r.params || {}) === JSON.stringify(params));
  if (same) return bodyOf({ error: 'dup', follow: brief(same) });
  let project = null;
  if (b.project_id != null && b.project_id !== '') {
    if (!UUIDRE.test(String(b.project_id))) return bodyOf({ error: 'bad' });
    const p = await d.rest(env, 'taloric_projects?select=id&id=eq.' + b.project_id + '&user_id=eq.' + uid + '&limit=1');
    project = p && p[0] ? p[0].id : null;
  }
  const row = { user_id: uid, feed, params, note: str(String(b.note || '').replace(/\s+/g, ' ').trim(), 200), project_id: project, conv_id: /^[\w-]{1,64}$/.test(String(b.conv_id || '')) ? String(b.conv_id) : null, interval_min: FOLLOW_LIMITS.intervalMin, next_check_at: iso(Date.now() + FOLLOW_LIMITS.intervalMin * 60000) };
  // 만들기 전에 한 번 확인한다: 연결이 없거나 읽을 수 없으면 만들지 않고 이유를 돌려준다. 이때 본 것이 "기준"이다.
  const ctx = makeCtx(env, d), first = await pollOne({ ...row, state: {} }, ctx);
  if (first.error) return bodyOf({ error: first.error, need: FEEDS[feed].needs });
  const made = await d.rest(env, 'taloric_follows', { method: 'POST', headers: { prefer: 'return=representation' }, body: { ...row, state: first.state || {}, last_checked_at: iso(Date.now()) } });
  const f = made && made[0]; if (!f) return bodyOf({ error: 'fail' });
  return bodyOf({ ok: true, follow: brief(f), intro: str(first.intro, 300) });
});

registerRoute('followlist', async (env, d, uid) => bodyOf({ items: ((await d.rest(env, 'taloric_follows?select=' + COLS + '&user_id=eq.' + uid + '&status=neq.stopped&order=created_at.desc&limit=20')) || []).map(brief) }));

registerRoute('followstop', async (env, d, uid, b) => {
  if (!UUIDRE.test(String(b.id || ''))) return bodyOf({ error: 'bad' });
  const r = await d.rest(env, 'taloric_follows?id=eq.' + b.id + '&user_id=eq.' + uid + '&status=neq.stopped', { method: 'PATCH', headers: { prefer: 'return=representation' }, body: { status: 'stopped' } });
  return r && r[0] ? bodyOf({ ok: true, follow: brief(r[0]) }) : bodyOf({ error: 'gone' });
});

// 옮기기: project_id 를 주면 그 프로젝트로(null 이면 프로젝트에서 빼서 일반으로), conv_id 를 주면 알림을 받을 대화를 바꾼다. 안 준 것은 그대로 둔다.
registerRoute('followmove', async (env, d, uid, b) => {
  if (!UUIDRE.test(String(b.id || ''))) return bodyOf({ error: 'bad' });
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(b, 'project_id')) {
    if (b.project_id == null || b.project_id === '') patch.project_id = null;
    else {
      if (!UUIDRE.test(String(b.project_id))) return bodyOf({ error: 'bad' });
      const p = await d.rest(env, 'taloric_projects?select=id&id=eq.' + b.project_id + '&user_id=eq.' + uid + '&limit=1');
      if (!p || !p[0]) return bodyOf({ error: 'noproject' });
      patch.project_id = p[0].id;
    }
    if (!Object.prototype.hasOwnProperty.call(b, 'conv_id')) patch.conv_id = null;   // 프로젝트를 바꾸면 알림은 그 프로젝트의 대화로 간다
  }
  if (Object.prototype.hasOwnProperty.call(b, 'conv_id')) patch.conv_id = b.conv_id == null || b.conv_id === '' ? null : /^[\w-]{1,64}$/.test(String(b.conv_id)) ? String(b.conv_id) : undefined;
  if (patch.conv_id === undefined && Object.prototype.hasOwnProperty.call(patch, 'conv_id')) return bodyOf({ error: 'bad' });
  if (!Object.keys(patch).length) return bodyOf({ error: 'bad' });
  const r = await d.rest(env, 'taloric_follows?id=eq.' + b.id + '&user_id=eq.' + uid + '&status=neq.stopped', { method: 'PATCH', headers: { prefer: 'return=representation' }, body: patch });
  return r && r[0] ? bodyOf({ ok: true, follow: brief(r[0]) }) : bodyOf({ error: 'gone' });
});

// ---------------- 크론: 때가 된 지켜보기를 확인한다 ----------------
// deps: { rest(env, path, init) }. 한 번에 batch 개까지만(Worker 하위 요청 수 한도 때문에). 처리 전에 다음 확인 시각을 먼저 미뤄 두어 중간에 끊겨도 겹치지 않는다.
export async function followTick(env, d, now) {
  const t = now || Date.now(), stats = { due: 0, notified: 0, failed: 0 }, ctx = makeCtx(env, d);
  const due = (await d.rest(env, 'taloric_follows?select=*&status=eq.active&next_check_at=lte.' + encodeURIComponent(iso(t)) + '&order=next_check_at&limit=' + FOLLOW_LIMITS.batch)) || [];
  stats.due = due.length;
  const patch = (id, body) => d.rest(env, 'taloric_follows?id=eq.' + id, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body }).catch(() => null);
  for (const f of due) await patch(f.id, { next_check_at: iso(t + 20 * 60000) });
  const day = iso(t - 24 * 3600e3), counts = new Map();
  for (const f of due) {
    const r = await pollOne(f, ctx);
    if (r.error) {
      stats.failed++;
      const fc = (f.fail_count || 0) + 1, stop = fc >= FOLLOW_LIMITS.failStop || r.error === 'unlinked';
      await patch(f.id, { fail_count: fc, next_check_at: iso(t + Math.min(24 * 60, f.interval_min * 2) * 60000), status: stop ? 'paused' : 'active' });
      if (stop) await d.rest(env, 'taloric_notifications', { method: 'POST', headers: { prefer: 'return=minimal' }, body: { user_id: f.user_id, follow_id: f.id, kind: 'follow', title: '지켜보기를 멈췄어요', body: (FEEDS[f.feed] ? FEEDS[f.feed].name : '') + (r.error === 'unlinked' ? ': 연결이 끊겼어요. 연결 화면에서 다시 연결해 주세요.' : ': 계속 확인하지 못했어요.') } }).catch(() => null);
      continue;
    }
    let sent = 0;
    if (r.events.length) {
      if (!counts.has(f.user_id)) { const c = await d.rest(env, 'taloric_notifications?select=id&user_id=eq.' + f.user_id + '&kind=eq.follow&created_at=gte.' + encodeURIComponent(day) + '&limit=' + FOLLOW_LIMITS.notifPerDay).catch(() => []); counts.set(f.user_id, (c || []).length); }
      for (const e of r.events) {
        if (counts.get(f.user_id) >= FOLLOW_LIMITS.notifPerDay) break;
        await d.rest(env, 'taloric_notifications', { method: 'POST', headers: { prefer: 'return=minimal' }, body: { user_id: f.user_id, follow_id: f.id, kind: 'follow', title: str(e.title, 120), body: str(e.body, 300), url: /^https:\/\//.test(e.url || '') ? str(e.url, 500) : null } }).then(() => { sent++; counts.set(f.user_id, counts.get(f.user_id) + 1); }).catch(() => null);
      }
    }
    stats.notified += sent;
    await patch(f.id, { state: r.state || {}, fail_count: 0, last_checked_at: iso(t), next_check_at: iso(t + f.interval_min * 60000), ...(sent ? { last_notified_at: iso(t) } : {}) });
  }
  return stats;
}
