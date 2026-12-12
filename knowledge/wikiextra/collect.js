#!/usr/bin/env node
// 위키백과 추가분을 고르고 크기를 잰다("계획"). DB 에는 접속하지 않는다(겹침 확인용 제목 목록 파일만 읽는다).
//   node knowledge/wikiextra/collect.js [--top 2000] [--random 500] [--months 12] [--exclude titles.json] [--out 폴더]
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const W = require('../wikipedia/lib');
const { chunkDoc } = require('../lib/chunk');

const chunker = (x) => chunkDoc({ title: x.title, text: x.text }, 500);

async function run(opt, deps) {
  deps = deps || {};
  const api = deps.api || W.apiClient({ fetch: deps.fetch, gap: opt.gap == null ? 250 : opt.gap, wait: opt.wait });
  const getJson = deps.getJson || (async (u) => { const r = await (deps.fetch || fetch)(u, { headers: { 'user-agent': W.UA } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const log = deps.log || ((s) => console.log(s));
  const have = new Set((opt.exclude || []).map(L.norm));
  const items = [], used = new Set(), stat = { top: { want: opt.top, kept: 0, dup: 0, short: 0, adult: 0 }, random: { want: opt.random, kept: 0, dup: 0, short: 0, adult: 0 } };

  async function take(kind, titles, want, min) {
    const s = stat[kind];
    const BATCH = 6;   // 한 번에 6개씩 받는다(요청 간격은 api 쪽에서 지킨다)
    let seen = 0;
    for (let i = 0; i < titles.length && s.kept < want; i += BATCH) {
      const part = [];
      for (const t of titles.slice(i, i + BATCH)) {
        const k = L.norm(t);
        if (have.has(k) || used.has(k)) { s.dup++; continue; }
        used.add(k); part.push(t);
      }
      const got = await Promise.all(part.map(async (t) => { try { return L.cut(await L.extract(api, t)); } catch (e) { return null; } }));
      part.forEach((t, j) => {
        const text = got[j];
        if (s.kept >= want) return;
        if (!text || text.length < min) { s.short++; return; }
        if (L.isAdult(t, text)) { s.adult++; return; }
        items.push({ id: 'wikipedia/ko/' + t.replace(/ /g, '_'), title: t, url: L.pageUrl(t), text, license: L.LICENSE, source: kind === 'top' ? 'popular' : 'random', topic: kind });
        s.kept++;
      });
      seen += part.length;
      if (Math.floor(seen / 200) !== Math.floor((seen - part.length) / 200)) log('  ' + kind + ' 진행: 살펴본 ' + seen + '개, 모은 ' + s.kept + '개');
    }
    log((kind === 'top' ? '조회수 상위' : '무작위') + ': ' + s.kept + '개 (이미 있어 뺀 ' + s.dup + ', 짧아 뺀 ' + s.short + ', 성인 글 뺀 ' + s.adult + ')');
  }

  const sh = opt.shard || { i: 0, n: 1 };   // 여러 작업이 나눠 받을 때: 순번이 n 으로 나눈 나머지가 i 인 제목만 맡는다
  const mine = (arr) => (sh.n > 1 ? arr.filter((_, k) => k % sh.n === sh.i) : arr);
  const wantTop = sh.n > 1 ? Math.ceil(opt.top / sh.n) : opt.top, wantRnd = sh.n > 1 ? Math.ceil(opt.random / sh.n) : opt.random;
  stat.top.want = wantTop; stat.random.want = wantRnd;
  const ranked = await L.topViews(getJson, L.lastMonths(opt.now || new Date(), opt.months || 12));
  log('조회수 후보 ' + ranked.length + '개' + (sh.n > 1 ? ' (이 작업 몫 ' + sh.i + '/' + sh.n + ')' : ''));
  await take('top', mine(ranked.map((x) => x[0])), wantTop, L.MIN_TEXT);
  if (wantRnd > 0) await take('random', await L.randomTitles(api, wantRnd * 3), wantRnd, 800);   // 무작위는 짧은 토막 글이 많아 800자 이상만
  if (!items.length) throw new Error('글을 하나도 못 모았어요. 계획을 만들지 않아요');
  stat.overlap = items.filter((x) => have.has(L.norm(x.title))).length;
  const uniq = items.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { hash: L.planHash(uniq), params: { chunk: 500, category: L.CATEGORY, top: opt.top, random: opt.random, months: opt.months || 12, excluded: have.size }, stat, estimate: L.estimate(uniq, chunker, {}), items: uniq };
}

function summaryMd(plan) {
  const e = plan.estimate, s = plan.stat;
  return ['## 위키백과 추가 수집 계획', '', '**지문(승인할 값):** `' + plan.hash + '`', '',
    '| 항목 | 값 |', '|---|---|', '| 글 | ' + e.docs + ' |', '| 조각 | ' + e.chunks + ' |', '| 크기 예상(벡터·색인 포함) | **약 ' + e.totalMb + 'MB** (글자 ' + e.textMb + 'MB) |', '| 이미 서고에 있는 제목(겹침 검사 대상) | ' + plan.params.excluded + ' |', '',
    '| 종류 | 넣을 글 | 이미 있어 뺌 | 짧아 뺌 | 성인 글 뺌 |', '|---|---|---|---|---|',
    '| 조회수 상위 | ' + s.top.kept + ' | ' + s.top.dup + ' | ' + s.top.short + ' | ' + s.top.adult + ' |', '| 무작위 | ' + s.random.kept + ' | ' + s.random.dup + ' | ' + s.random.short + ' | ' + s.random.adult + ' |', '',
    '겹침 확인: 계획의 글 중 서고에 이미 있는 제목과 같은 글은 **' + s.overlap + '개**. 검색 전용(학습에 쓰지 않음). 표기: 위키백과, CC BY-SA 4.0'].join('\n') + '\n';
}

// 나눠 받은 계획들을 하나로 합친다(같은 제목은 한 번만, 목표 개수까지만)
function mergePlans(plans, opt) {
  const seen = new Set(), items = [], stat = { top: { want: opt.top, kept: 0, dup: 0, short: 0, adult: 0 }, random: { want: opt.random, kept: 0, dup: 0, short: 0, adult: 0 } };
  for (const p of plans) for (const k of ['top', 'random']) ['dup', 'short', 'adult'].forEach((f) => { stat[k][f] += p.stat[k][f]; });
  for (const kind of ['top', 'random']) {
    for (const p of plans) for (const it of p.items) {
      if (it.topic !== kind || stat[kind].kept >= opt[kind]) continue;
      const key = L.norm(it.title);
      if (seen.has(key)) { stat[kind].dup++; continue; }
      seen.add(key); items.push(it); stat[kind].kept++;
    }
  }
  const have = new Set((opt.exclude || []).map(L.norm));
  stat.overlap = items.filter((x) => have.has(L.norm(x.title))).length;
  const uniq = items.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { hash: L.planHash(uniq), params: { chunk: 500, category: L.CATEGORY, top: opt.top, random: opt.random, months: opt.months || 12, excluded: have.size }, stat, estimate: L.estimate(uniq, chunker, {}), items: uniq };
}

module.exports = { run, summaryMd, chunker, mergePlans };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const ex = arg('--exclude', '');
    const exclude = ex && fs.existsSync(ex) ? JSON.parse(fs.readFileSync(ex, 'utf8')) : [];
    console.log('겹침 확인용 제목 ' + exclude.length + '개');
    const opt = { top: Number(arg('--top', 2000)), random: Number(arg('--random', 500)), months: Number(arg('--months', 12)), exclude };
    const mergeDir = arg('--merge', '');
    let plan;
    if (mergeDir) {   // 나눠 받은 계획 합치기: 폴더 안의 shard-*/plan.json
      const plans = fs.readdirSync(mergeDir).filter((d) => /^shard-/.test(d)).sort().map((d) => JSON.parse(fs.readFileSync(path.join(mergeDir, d, 'plan.json'), 'utf8')));
      if (!plans.length) throw new Error('합칠 계획이 없어요');
      plan = mergePlans(plans, opt);
    } else {
      const sm = /^(\d+)\/(\d+)$/.exec(arg('--shard', '0/1'));
      if (sm) opt.shard = { i: Number(sm[1]), n: Number(sm[2]) };
      plan = await run(opt);
    }
    const out = arg('--out', 'wx-plan');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
    fs.writeFileSync(path.join(out, 'titles.txt'), plan.items.map((x) => x.topic + '\t' + x.title).join('\n') + '\n');
    const md = summaryMd(plan);
    fs.writeFileSync(path.join(out, 'summary.md'), md);
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e)); process.exit(1); });
}
