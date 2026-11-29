// 사이트 소식 알림: 허브 글 목록(hub-content.json)에서 새 글·바뀐 글을 찾아, 구독한 사람에게만 짧은 요약을 알림함으로 보낸다.
// 감시(watcher)와 같은 Edge Function 안에서 같은 5분 tick 에 얹혀 돌고, 저장소(store)와 바깥(fetch, 판정)은 deps 로 받아서 DB 없이도 시험한다.
// 비용: 같은 주제를 구독한 사람들이 한 번의 AI 호출을 같이 쓰고, 구독자가 없는 주제는 AI를 부르지 않는다.
import { contentHash, diffLines, normalizeLine } from './diff.js';
import { buildSitePrompt } from './judge.js';
import { NIL_USER } from './process.js';

export const SITE_USER = '00000000-0000-0000-0000-000000000002';   // 사이트 소식의 AI 사용량 줄 (전체 합계 NIL_USER 에도 같이 더한다)
export const NEW_GAMES = 'new-games';

export const DEFAULTS = {
  checkEveryMin: 60,           // 허브 파일 확인 간격 (바뀌지 않았으면 304 라서 거의 공짜)
  topicGapMin: 360,            // 같은 주제 알림은 6시간에 한 번까지 (그 사이 바뀐 것은 모아서 한 번에)
  plainAfterH: 12,             // AI를 못 쓰면 12시간 기다렸다가 제목 목록으로라도 알린다
  maxPendingH: 72,             // 3일 넘은 변화는 알리지 않고 버린다
  siteDailyMicro: 50_000,      // 사이트 소식 하루 AI 비용 상한 ($0.05)
  globalDailyMicro: 500_000,   // 감시와 합친 하루 상한 ($0.50, 월 약 $15)
  maxItems: 8,                 // AI에게 보여 주는 글 수
  maxLinesPerItem: 6,
  minKeepRatio: 0.8,           // 파일 속 글이 이 비율 아래로 줄면 파일이 잘못된 것으로 보고 멈춘다
  bulkRatio: 0.4,              // 한 번에 이만큼 바뀌면 전체 개편으로 보고 조용히 기준만 갱신한다
  bulkMin: 60,
  maxBytes: 40 * 1024 * 1024,
  force: false
};

const HUB_HOSTS = ['frenchfries777.com', 'www.frenchfries777.com', 'frenchfries777mc.github.io'];
export const DEFAULT_HUB_URL = 'https://frenchfries777.com/ai/hub-content.json';

export const LABELS = {
  account: '계정·허브 이용', hub: '허브', tools: '도구', educations: '교육', site: '사이트 안내', prototypes: '시제품', [NEW_GAMES]: '새 게임 공개'
};

// ---- 주제 ----------------------------------------------------------------------------------------

export function baseId(id) { return String(id || '').replace(/@[a-z]{2,3}$/, ''); }

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 40) || 'etc';

// wiki/beaconfall/xxx 와 game/beaconfall/card 는 같은 주제(beaconfall), tools/xxx/card 와 wiki/tools/xxx 는 tools
export function topicOf(id) {
  const p = baseId(id).split('/');
  if ((p[0] === 'wiki' || p[0] === 'game') && p[1]) return slug(p[1]);
  return slug(p[0]);
}

const isGameCard = (id) => /^game\/[^/]+\/card$/.test(baseId(id));

// 한 글이 어느 주제들에 알려야 하는지. 새 게임 카드는 "새 게임 공개" 주제에도 알린다.
export function topicsFor(id, kind) {
  const t = [topicOf(id)];
  if (kind === 'new' && isGameCard(id)) t.push(NEW_GAMES);
  return t;
}

// ---- 글 목록 정리 ----------------------------------------------------------------------------------

function validRaw(x) {
  return x && typeof x === 'object' && typeof x.id === 'string' && x.id.length > 0 && x.id.length <= 200 && typeof x.title === 'string' && typeof x.text === 'string' && typeof x.url === 'string';
}

// 파일 속 글을 한국어 글 중심으로 정리한다: 번역본(@en)은 한국어 글이 있으면 버린다(같은 변화를 두 번 알리지 않으려고).
export async function prepareDocs(raw) {
  if (!Array.isArray(raw)) return [];
  const list = raw.filter(validRaw);
  const ko = new Set(list.filter((x) => x.lang === 'ko' || !/@[a-z]{2,3}$/.test(x.id)).map((x) => baseId(x.id)));
  const seen = new Set();
  const out = [];
  for (const x of list) {
    const isTranslation = /@[a-z]{2,3}$/.test(x.id) && x.lang !== 'ko';
    if (isTranslation && ko.has(baseId(x.id))) continue;
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    const text = x.text.slice(0, 60_000);
    out.push({ id: x.id, topic: topicOf(x.id), title: x.title.slice(0, 200), url: x.url.slice(0, 500), text, hash: await contentHash(text.split('\n')), card: isGameCard(x.id) });
  }
  return out;
}

// 주제 목록: 이름은 게임 카드 제목을 쓰고, 없으면 정해 둔 이름, 그것도 없으면 주소 조각 그대로
export function buildTopics(docs) {
  const m = new Map();
  for (const d of docs) {
    const t = m.get(d.topic) || { topic: d.topic, label: '', doc_count: 0 };
    t.doc_count++;
    if (d.card && !t.label) t.label = d.title.slice(0, 60);
    m.set(d.topic, t);
  }
  const out = [];
  for (const t of m.values()) out.push({ topic: t.topic, label: t.label || LABELS[t.topic] || t.topic, doc_count: t.doc_count });
  out.push({ topic: NEW_GAMES, label: LABELS[NEW_GAMES], doc_count: docs.filter((d) => d.card).length });
  return out;
}

// ---- 바뀐 곳 찾기 ----------------------------------------------------------------------------------

const cleanLines = (lines, n) => lines.map((l) => String(l).replace(/^::\s*/, '').trim()).filter((l) => l).slice(0, n).map((l) => l.slice(0, 300));

// oldIndex: Map(id → {hash,title,topic,url}), docs: prepareDocs 결과, getTexts(ids) → Map(id → 예전 글)
// 돌려주는 값: { added:[doc], changed:[{doc, added, removed}], removed:[row], ignored }
export async function detect(oldIndex, docs, getTexts, opts = {}) {
  const added = [], hashChanged = [], seen = new Set();
  for (const d of docs) {
    seen.add(d.id);
    const o = oldIndex.get(d.id);
    if (!o) added.push(d);
    else if (o.hash !== d.hash || o.title !== d.title) hashChanged.push({ d, o });
  }
  const removed = [];
  for (const [id, o] of oldIndex) if (!seen.has(id)) removed.push({ id, ...o });

  const oldTexts = hashChanged.length ? await getTexts(hashChanged.map((x) => x.d.id)) : new Map();
  const changed = [];
  let ignored = 0;
  for (const { d, o } of hashChanged) {
    const before = oldTexts.has(d.id) ? oldTexts.get(d.id) : null;
    let ad = [], rm = [];
    if (before != null) { const df = diffLines(before.split('\n'), d.text.split('\n')); ad = df.added; rm = df.removed; }
    if (o.title !== d.title) { ad = ['(제목) ' + d.title].concat(ad); rm = ['(제목) ' + o.title].concat(rm); }
    const size = ad.concat(rm).reduce((n, l) => n + normalizeLine(l).length, 0);
    if (before != null && size < (opts.minChars == null ? 6 : opts.minChars)) { ignored++; continue; }   // 시계·조회수 같은 잔 변화
    changed.push({ doc: d, added: cleanLines(ad, 40), removed: cleanLines(rm, 40) });
  }
  return { added, changed, removed, ignored };
}

// ---- 허브 파일 받기 --------------------------------------------------------------------------------

export function checkHubUrl(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return { ok: false }; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') || HUB_HOSTS.indexOf(u.hostname) < 0) return { ok: false };
  return { ok: true, url: u.toString() };
}

// 돌려주는 값: {ok:true, notModified:true} | {ok:true, raw, etag, lastModified} | {ok:false, reason}
export async function fetchHub({ fetch: f = globalThis.fetch, url = DEFAULT_HUB_URL, etag, lastModified, maxBytes = DEFAULTS.maxBytes, timeoutMs = 45_000 }) {
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const c = checkHubUrl(cur);
    if (!c.ok) return { ok: false, reason: 'bad-url' };
    const headers = { 'user-agent': 'TaloricSiteWatcher', accept: 'application/json' };
    if (etag) headers['if-none-match'] = etag;
    if (lastModified) headers['if-modified-since'] = lastModified;
    let res;
    try { res = await f(c.url, { headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) }); } catch (e) { return { ok: false, reason: 'net' }; }
    if (res.status === 304) return { ok: true, notModified: true };
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { ok: false, reason: 'redirect' };
      try { cur = new URL(loc, c.url).toString(); } catch (e) { return { ok: false, reason: 'redirect' }; }
      continue;
    }
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };
    const len = Number(res.headers.get('content-length') || 0);
    if (len > maxBytes) return { ok: false, reason: 'too-big' };
    let buf;
    try { buf = await res.arrayBuffer(); } catch (e) { return { ok: false, reason: 'net' }; }
    if (buf.byteLength > maxBytes) return { ok: false, reason: 'too-big' };
    let raw;
    try { raw = JSON.parse(new TextDecoder().decode(buf)); } catch (e) { return { ok: false, reason: 'json' }; }
    return { ok: true, raw, etag: res.headers.get('etag') || null, lastModified: res.headers.get('last-modified') || null };
  }
  return { ok: false, reason: 'redirect' };
}

// ---- 알림 글 -----------------------------------------------------------------------------------------

const KIND_KO = { new: '새 글', changed: '바뀐 글', removed: '없어진 글' };

// AI를 못 쓸 때: 글 제목 목록
export function plainSummary(label, items, more = 0) {
  const lines = items.slice(0, 6).map((it) => '· ' + KIND_KO[it.kind] + ': ' + it.title);
  const n = items.length + more;
  return { title: (label + '에 소식 ' + n + '건').slice(0, 80), body: (lines.join('\n') + (n > lines.length ? '\n… 외 ' + (n - lines.length) + '건' : '')).slice(0, 600) };
}

// 같은 글의 변화가 여러 번 쌓였으면 마지막 것만, 단 처음이 "새 글"이었으면 계속 "새 글"
function collapse(rows) {
  const byDoc = new Map();
  for (const r of rows) {
    const p = byDoc.get(r.doc_id);
    byDoc.set(r.doc_id, p && p.kind === 'new' && r.kind === 'changed' ? { ...r, kind: 'new' } : r);
  }
  return Array.from(byDoc.values());
}

const addMs = (d, ms) => new Date(d.getTime() + ms);

// ---- 한 번의 확인 ------------------------------------------------------------------------------------

export async function runSiteTick(deps) {
  const cfg = Object.assign({}, DEFAULTS, deps.config || {});
  const store = deps.store;
  const clock = deps.now || (() => new Date());
  const log = deps.log || (() => {});
  const stats = { checked: false, notModified: false, docs: 0, added: 0, changed: 0, removed: 0, ignored: 0, events: 0, bulk: false, published: 0, deferred: 0, judged: 0, micro: 0, error: null };

  try { await detectStep(); } catch (e) { stats.error = String(e && e.message || e).slice(0, 200); log('site-detect', stats.error); }
  try { await publishStep(); } catch (e) { stats.error = stats.error || String(e && e.message || e).slice(0, 200); log('site-publish', String(e && e.message || e)); }
  return stats;

  async function detectStep() {
    const now = clock();
    const state = await store.getState();
    if (state && state.last_check_at && now.getTime() - Date.parse(state.last_check_at) < cfg.checkEveryMin * 60_000) return;
    stats.checked = true;
    const r = await deps.fetchHub({ etag: state && state.etag, lastModified: state && state.last_modified });
    const stamp = now.toISOString();
    if (!r.ok) { await store.saveState({ last_check_at: stamp, last_error: r.reason }); stats.error = r.reason; return; }
    if (r.notModified) { stats.notModified = true; await store.saveState({ last_check_at: stamp, last_error: null }); return; }

    const docs = await prepareDocs(r.raw);
    stats.docs = docs.length;
    if (!docs.length) { await store.saveState({ last_check_at: stamp, last_error: 'empty' }); stats.error = 'empty'; return; }
    const oldIndex = await store.getDocIndex();
    const baseline = oldIndex.size === 0;
    if (!baseline && docs.length < oldIndex.size * cfg.minKeepRatio && !cfg.force) {
      await store.saveState({ last_check_at: stamp, last_error: 'shrunk:' + oldIndex.size + '->' + docs.length });
      stats.error = 'shrunk';
      return;
    }

    const d = await detect(oldIndex, docs, (ids) => store.getDocTexts(ids));
    stats.added = d.added.length; stats.changed = d.changed.length; stats.removed = d.removed.length; stats.ignored = d.ignored;
    const total = d.added.length + d.changed.length + d.removed.length;

    // 처음이거나 한꺼번에 너무 많이 바뀌면(전체 개편) 알림 없이 기준만 새로 잡는다
    stats.bulk = !baseline && total > Math.max(cfg.bulkMin, docs.length * cfg.bulkRatio);
    if (!baseline && !stats.bulk && total > 0) {
      const subscribed = new Set(await store.activeTopics());
      const events = [];
      const push = (kind, id, title, url, hash, added, removed) => {
        for (const topic of topicsFor(id, kind)) if (subscribed.has(topic)) events.push({ topic, kind, doc_id: id, title, url, hash, added, removed, detected_at: stamp });
      };
      for (const x of d.added) push('new', x.id, x.title, x.url, x.hash, cleanLines(x.text.split('\n'), cfg.maxLinesPerItem), []);
      for (const x of d.changed) push('changed', x.doc.id, x.doc.title, x.doc.url, x.doc.hash, x.added.slice(0, cfg.maxLinesPerItem), x.removed.slice(0, cfg.maxLinesPerItem));
      for (const x of d.removed) push('removed', x.id, x.title, x.url, x.hash, [], []);
      if (events.length) await store.insertChanges(events);   // 같은 변화는 (글, 지문, 주제)로 한 번만 들어간다: 이어서 실패해도 다시 돌 때 중복되지 않는다
      stats.events = events.length;
    }

    const write = d.added.concat(d.changed.map((x) => x.doc));
    if (write.length) await store.upsertDocs(write);
    if (d.removed.length) await store.deleteDocs(d.removed.map((x) => x.id));
    await store.upsertTopics(buildTopics(docs));
    await store.saveState({ last_check_at: stamp, last_ok_at: stamp, etag: r.etag || null, last_modified: r.lastModified || null, doc_count: docs.length, last_error: null });
  }

  async function publishStep() {
    const now = clock();
    const since = addMs(now, -cfg.maxPendingH * 3600_000).toISOString();
    const pending = await store.listPending(since);
    if (!pending.length) return;
    const meta = new Map((await store.getTopics()).map((t) => [t.topic, t]));
    const byTopic = new Map();
    for (const r of pending) { if (!byTopic.has(r.topic)) byTopic.set(r.topic, []); byTopic.get(r.topic).push(r); }
    const day = now.toISOString().slice(0, 10);

    for (const [topic, rows] of byTopic) {
      const m = meta.get(topic) || { label: topic };
      if (m.last_digest_at && now.getTime() - Date.parse(m.last_digest_at) < cfg.topicGapMin * 60_000) { stats.deferred++; continue; }
      const items = collapse(rows);
      const ids = rows.map((r) => r.id);
      const shown = items.slice(0, cfg.maxItems), more = items.length - shown.length;
      const link = (shown.find((x) => x.url) || {}).url || null;
      const oldestH = (now.getTime() - Math.min(...rows.map((r) => Date.parse(r.detected_at)))) / 3600_000;

      let out = null;
      const [su, gu] = await Promise.all([store.getUsage(day, SITE_USER), store.getUsage(day, NIL_USER)]);
      if (deps.judge && su.micro < cfg.siteDailyMicro && gu.micro < cfg.globalDailyMicro) {
        const prompt = buildSitePrompt({ label: m.label, items: shown.map((x) => ({ kind: x.kind, title: x.title, added: x.added || [], removed: x.removed || [] })), more });
        const r = await deps.judge(prompt);
        stats.judged++;
        if (r.micro) { stats.micro += r.micro; await store.addUsage(day, SITE_USER, 1, r.micro); await store.addUsage(day, NIL_USER, 1, r.micro); }
        if (r.ok) out = { title: (m.label + ': ' + r.verdict.title).slice(0, 80), body: r.verdict.summary };
      }
      if (!out) {
        if (oldestH < cfg.plainAfterH) { stats.deferred++; continue; }      // AI가 다시 되면 요약으로, 계속 안 되면 제목 목록으로
        out = plainSummary(m.label, shown.map((x) => ({ kind: x.kind, title: x.title })), more);
      }
      const n = await store.publish({ topic, title: out.title, body: out.body, url: link, ids });
      stats.published += n > 0 ? 1 : 0;
    }
  }
}
