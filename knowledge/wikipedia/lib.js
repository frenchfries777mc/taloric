// 위키백과 후보 모으기·크기 재기 (순수 함수 + 얇은 API 호출). 네트워크는 fetch 를 주입받아 시험에서 가짜로 바꾼다.
// 후보: 영어 위키백과 "Vital articles"(Level 4, 5)에 오른 글 중 한국어판이 있는 글. 주제는 Vital 쪽 분류를 그대로 쓴다.
// 중요도: Level 4 가 먼저, 같은 Level 안에서는 한국어판 최근 60일 조회수 순.
'use strict';
const crypto = require('crypto');

const UA_BASE = 'knowledge-collector/1.0 (offline study index';
// 연락처(WIKI_CONTACT)를 밝히는 건 사장님이 허락했을 때만(워크플로 입력 identify). 없으면 이름 없는 요청이라 위키백과가 속도를 강하게 제한한다.
const uaFor = (contact) => UA_BASE + (contact ? '; ' + contact : '; low rate') + ')';
const UA = uaFor(process.env.WIKI_CONTACT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// api(base)(params) → JSON. 429/5xx/maxlag 는 늦춰서 다시 보낸다.
function apiClient(o) {
  const f = o.fetch || fetch, gap = o.gap == null ? 1000 : o.gap, retries = o.retries == null ? 8 : o.retries;
  let last = 0;
  return async function api(base, params) {
    const u = new URL(base);
    Object.entries({ format: 'json', formatversion: '2', maxlag: '5', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    let err;
    for (let a = 0; a <= retries; a++) {
      const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait);
      last = Date.now();
      try {
        const r = await f(u.toString(), { headers: { 'user-agent': UA, 'accept-encoding': 'gzip' } });
        if (r.status === 429 || r.status >= 500) {
          const ra = Number(r.headers && r.headers.get && r.headers.get('retry-after'));
          throw Object.assign(new Error('HTTP ' + r.status), { retryAfter: Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : 0 });
        }
        if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status + ' ' + u.hostname), { fatal: true });
        const j = await r.json();
        if (j && j.error) { if (j.error.code === 'maxlag') throw new Error('maxlag'); throw Object.assign(new Error('API ' + j.error.code), { fatal: true }); }
        return j;
      } catch (e) { err = e; if (e.fatal) throw e; await sleep(Math.max(e.retryAfter || 0, Math.min((o.wait == null ? 3000 : o.wait) * Math.pow(2, a), 60000))); }
    }
    throw new Error('재시도 끝: ' + (err && err.message));
  };
}

const EN = 'https://en.wikipedia.org/w/api.php', KO = 'https://ko.wikipedia.org/w/api.php';

async function continued(api, base, params, pick) {
  const out = []; let cont = null;
  for (let i = 0; i < 200; i++) {
    const j = await api(base, { ...params, ...(cont || {}) });
    pick(j).forEach((x) => out.push(x));
    if (!j.continue) break;
    cont = j.continue;
  }
  return out;
}

// 진짜 목록 쪽: "Wikipedia:Vital articles/Level 4/Technology" 처럼 띄어쓰기 쓴 이름(옛 "Level/4/..." 이름은 전부 리다이렉트라서 nonredirects 만 본다).
// 알림·보관·삭제 목록 같은 관리용 쪽은 뺀다.
const SKIP = /Article alerts|\/Archive|\/Removed|\/Draft|\/Talk|\/Assessment|\/Log|\/Proposals|\/Sandbox|\/$/i;
async function vitalPages(api, level) {
  const all = await continued(api, EN, { action: 'query', list: 'allpages', apnamespace: '4', apprefix: 'Vital articles/Level ' + level + '/', aplimit: 'max', apfilterredir: 'nonredirects' }, (j) => (j.query && j.query.allpages || []).map((p) => p.title));
  return all.filter((t) => !SKIP.test(t));
}

// 한 쪽에서 본문 링크로 걸린 문서(이름공간 0)
async function pageLinks(api, title) {
  return continued(api, EN, { action: 'query', generator: 'links', titles: title, gpllimit: 'max', gplnamespace: '0', prop: 'info' }, (j) => (j.query && j.query.pages || []).filter((p) => !p.missing).map((p) => p.title));
}

const TOPICS = { 'biology and health sciences': 'bio', 'people': 'people', 'history': 'history', 'geography': 'geography', 'arts': 'arts', 'philosophy and religion': 'philosophy', 'everyday life': 'everyday', 'society and social sciences': 'society', 'biological and health sciences': 'bio', 'physical sciences': 'physical', 'technology': 'tech', 'mathematics': 'math' };
function topicOf(pageTitle) {
  const m = /Vital articles\/Level[ /]\d(?:\/([^/]+))?/.exec(pageTitle || '');
  const k = m && m[1] ? m[1].toLowerCase() : '';
  return TOPICS[k] || (k ? k.replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'other' : 'other');
}

// 영어 제목 → 한국어 제목 (한국어판이 없으면 빠진다). 리다이렉트·정규화를 따라간다.
async function koTitles(api, enTitles) {
  const map = new Map();
  for (let i = 0; i < enTitles.length; i += 50) {
    const part = enTitles.slice(i, i + 50);
    const j = await api(EN, { action: 'query', prop: 'langlinks', lllang: 'ko', lllimit: 'max', redirects: '1', titles: part.join('|') });
    const q = j.query || {}, hop = new Map();
    (q.normalized || []).forEach((n) => hop.set(n.from, n.to));
    (q.redirects || []).forEach((n) => hop.set(n.from, n.to));
    const ko = new Map();
    (q.pages || []).forEach((p) => { if (p.langlinks && p.langlinks[0]) ko.set(p.title, p.langlinks[0].title); });
    part.forEach((t) => { let x = t, n = 0; while (hop.has(x) && n++ < 5) x = hop.get(x); if (ko.has(x)) map.set(t, ko.get(x)); });
  }
  return map;
}

// 한국어판 최근 60일 조회수 합
async function koViews(api, titles) {
  const map = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const part = titles.slice(i, i + 50);
    const j = await api(KO, { action: 'query', prop: 'pageviews', pvipdays: '60', redirects: '1', titles: part.join('|') });
    const q = j.query || {}, hop = new Map();
    (q.normalized || []).forEach((n) => hop.set(n.from, n.to));
    (q.redirects || []).forEach((n) => hop.set(n.from, n.to));
    const v = new Map();
    (q.pages || []).forEach((p) => { if (!p.missing) v.set(p.title, Object.values(p.pageviews || {}).reduce((s, x) => s + (x || 0), 0)); });
    part.forEach((t) => { let x = t, n = 0; while (hop.has(x) && n++ < 5) x = hop.get(x); if (v.has(x)) map.set(t, { title: x, views: v.get(x) }); });
  }
  return map;
}

// 후보를 한 줄로 합친다: 같은 글이 여러 쪽에 있으면 Level 이 낮은(중요한) 쪽과 첫 주제를 쓴다.
function mergeCandidates(rows) {
  const m = new Map();
  rows.forEach((r) => {
    const cur = m.get(r.ko);
    if (!cur || r.level < cur.level) m.set(r.ko, { ko: r.ko, en: r.en, level: r.level, topic: r.topic, views: r.views || 0 });
  });
  return Array.from(m.values());
}

// 중요도 순서: Level 낮은 쪽 먼저, 같으면 조회수 많은 순, 같으면 제목 순(항상 같은 결과가 나오게)
function rank(cands) {
  return cands.slice().sort((a, b) => a.level - b.level || b.views - a.views || (a.ko < b.ko ? -1 : a.ko > b.ko ? 1 : 0));
}

// 앞 nFull 개는 full, 다음 nLead 개는 lead
function tiers(ranked, nFull, nLead) {
  return ranked.slice(0, nFull + nLead).map((c, i) => ({ ko: c.ko, en: c.en, tier: i < nFull ? 'full' : 'lead', topic: c.topic, level: c.level, views: c.views }));
}

// 계획의 지문: 제목·등급·주제와 조각 크기. 이 값을 사장님이 승인한다.
function planHash(items, chunk) {
  return crypto.createHash('sha256').update(JSON.stringify({ chunk: chunk || 500, items: items.map((x) => [x.ko, x.tier, x.topic]) })).digest('hex');
}

// 글 한 개의 본문을 등급에 맞게 자른다. full: 4000자, lead: 1500자(문장 끝에서). 너무 짧으면 null.
function cut(text, tier) {
  const cap = tier === 'full' ? 4000 : 1500;
  let t = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (tier === 'lead') { const m = /\n\n(?:==|## )/.exec(t); if (m && m.index > 200) t = t.slice(0, m.index); }   // 첫 소제목 앞까지
  if (t.length > cap) {
    let c = Math.max(t.lastIndexOf('. ', cap), t.lastIndexOf('다. ', cap), t.lastIndexOf('\n', cap));
    if (c < cap * 0.6) c = cap; else c += 1;
    t = t.slice(0, c).trim();
  }
  return t.length >= 80 ? t : null;
}

// 표본 글의 크기로 전체 크기를 어림한다. perChunkOverhead: 벡터·색인·행 머리 등 글자 말고 조각마다 드는 바이트
function estimate(sample, counts, o) {
  const over = o.perChunkOverhead || 1400, chunker = o.chunker;
  const out = {};
  ['full', 'lead'].forEach((tier) => {
    const s = sample.filter((x) => x.tier === tier && x.text);
    const per = s.length ? s.reduce((a, x) => { const ch = chunker(x); return { chunks: a.chunks + ch.length, bytes: a.bytes + ch.reduce((n, c) => n + Buffer.byteLength(c.text + c.heading), 0) }; }, { chunks: 0, bytes: 0 }) : { chunks: 0, bytes: 0 };
    const n = s.length || 1, N = counts[tier] || 0;
    out[tier] = { sampled: s.length, docs: N, chunksPerDoc: Math.round(per.chunks / n * 100) / 100, textBytesPerDoc: Math.round(per.bytes / n), mb: Math.round((N * (per.chunks / n) * over + N * per.bytes / n) / 1048576) };
  });
  out.totalMb = out.full.mb + out.lead.mb;
  return out;
}

module.exports = { UA, uaFor, apiClient, EN, KO, vitalPages, pageLinks, topicOf, koTitles, koViews, mergeCandidates, rank, tiers, planHash, cut, estimate };
