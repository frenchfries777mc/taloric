#!/usr/bin/env node
// 한국어 위키책·위키배움터·위키문헌에서 넣을 글을 고르고 크기를 잰다("계획"). DB에는 접속하지 않는다.
//   node knowledge/wikimedia/collect.js [--wikibooks 1500] [--wikiversity 800] [--wikisource 1500] [--pool 20000] [--wikipedia-plan plan.json] --out 폴더
// 위키백과 계획에 이미 있는 제목(제목이 똑같은 글)은 뺀다. 조회수 순으로 후보를 정하고 본문이 너무 짧은 글은 뺀다.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const W = require('../wikipedia/lib');
const { chunkDoc } = require('../lib/chunk');

const chunker = (x) => chunkDoc({ title: x.title, text: x.text }, 500);

async function run(opt, deps) {
  deps = deps || {};
  const api = deps.api || W.apiClient({ fetch: deps.fetch, gap: opt.gap, wait: opt.wait });
  const log = deps.log || ((s) => console.log(s));
  const wp = new Set((opt.wikipediaTitles || []).map(L.norm));
  const items = [], stat = {};
  for (const key of Object.keys(L.PROJECTS)) {
    const P = L.PROJECTS[key], cap = opt.caps && opt.caps[key] != null ? opt.caps[key] : P.cap;
    const s = stat[key] = { pages: 0, tried: 0, short: 0, dupWikipedia: 0, kept: 0, cap };
    if (cap <= 0) continue;
    const titles = await L.allTitles(api, P.host, opt.pool || 20000);
    s.pages = titles.length;
    log(P.name + ': 본문 쪽 ' + titles.length + '개');
    if (!titles.length) continue;
    const v = await L.views(api, P.host, titles);
    const ranked = titles.slice().sort((a, b) => (v.get(b) - v.get(a)) || (a < b ? -1 : 1));
    for (const t of ranked) {
      if (s.kept >= cap || s.tried >= cap * 3) break;
      if (wp.has(L.norm(t))) { s.dupWikipedia++; continue; }
      s.tried++;
      let text;
      try { text = L.cut(await L.extract(api, P.host, t)); } catch (e) { if (/재시도 끝|HTTP/.test(e.message) && s.tried > 20 && s.short > s.tried * 0.9) throw e; text = null; }
      if (!text || text.length < L.MIN_TEXT) { s.short++; continue; }
      items.push({ id: 'wm/' + key + '/' + t.replace(/ /g, '_'), title: t, url: L.pageUrl(P.host, t), text, license: P.license, source: key, topic: 'main', views: v.get(t) || 0 });
      s.kept++;
    }
    log('  넣을 글 ' + s.kept + '개 (본문 짧아 뺀 ' + s.short + ', 위키백과와 제목 같아 뺀 ' + s.dupWikipedia + ')');
  }
  if (!items.length) throw new Error('글을 하나도 못 모았어요. 계획을 만들지 않아요');
  const seen = new Set(); const uniq = items.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))).sort((a, b) => (a.id < b.id ? -1 : 1));
  const est = L.estimate(uniq, chunker, {});
  return { hash: L.planHash(uniq, 500), params: { chunk: 500, category: L.CATEGORY, caps: Object.fromEntries(Object.keys(stat).map((k) => [k, stat[k].cap])) }, stat, estimate: est, items: uniq.map((x) => { const { views, ...r } = x; return r; }) };
}

function summaryMd(plan) {
  const e = plan.estimate;
  const rows = Object.keys(plan.stat).map((k) => { const s = plan.stat[k]; return '| ' + L.PROJECTS[k].name + ' | ' + s.pages + ' | ' + s.kept + ' | ' + s.dupWikipedia + ' | ' + s.short + ' | ' + ((e.by[k + '/main'] || {}).mb || 0) + 'MB |'; });
  return ['## 위키 자매 사이트 수집 계획', '', '**지문(승인할 값):** `' + plan.hash + '`', '',
    '| 항목 | 값 |', '|---|---|', '| 글 | ' + e.docs + ' |', '| 조각 | ' + e.chunks + ' |', '| DB 크기 예상 | **약 ' + e.totalMb + 'MB** (글자 ' + e.textMb + 'MB + 벡터·색인) |', '',
    '| 사이트 | 본문 쪽 수 | 넣을 글 | 위키백과와 겹쳐 뺌 | 너무 짧아 뺌 | 크기 |', '|---|---|---|---|---|---|'].concat(rows, ['', '검색 전용(학습에 쓰지 않음). 글마다 출처 주소와 라이선스(CC BY-SA 4.0)가 붙어요. 위키백과 계획과 제목이 같은 글은 뺐어요.', '']).join('\n');
}

module.exports = { run, summaryMd, chunker };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const caps = {}; Object.keys(L.PROJECTS).forEach((k) => { const v = arg('--' + k, null); if (v != null) caps[k] = Number(v); });
    let wikipediaTitles = [];
    const wp = arg('--wikipedia-plan', '');
    if (wp && fs.existsSync(wp)) wikipediaTitles = (JSON.parse(fs.readFileSync(wp, 'utf8')).items || []).map((x) => x.ko).filter(Boolean);
    console.log('겹침 확인용 위키백과 제목 ' + wikipediaTitles.length + '개');
    const plan = await run({ caps, pool: Number(arg('--pool', 20000)), wikipediaTitles });
    const out = arg('--out', 'wm-plan');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
    const md = summaryMd(plan);
    fs.writeFileSync(path.join(out, 'summary.md'), md);
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e)); process.exit(1); });
}
