#!/usr/bin/env node
// 위키백과 후보를 모으고 크기를 재서 "계획"(plan.json)을 만든다. DB는 건드리지 않는다(읽기 전용, 비밀 값 필요 없음).
//   node knowledge/wikipedia/collect.js [--levels 4,5] [--full 10000] [--lead 10000] [--sample 300] [--max-pages N] [--out 폴더]
// 결과: <out>/plan.json (지문 hash + 글 목록 + 크기 어림), <out>/summary.md. 사장님이 summary.md 의 지문을 승인하면 넣기 단계가 그 plan.json 만 쓴다.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const { chunkDoc } = require('../lib/chunk');

const headings = (t) => String(t).replace(/^={2,}\s*(.*?)\s*={2,}\s*$/gm, (m, h) => h ? '## ' + h : '');

// 한국어판 본문(평문). 20개씩 묻고, 응답이 일부만 오면 continue 로 이어 받는다.
async function koExtracts(api, titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 20) {
    const part = titles.slice(i, i + 20);
    let cont = null;
    for (let g = 0; g < 60; g++) {
      const j = await api(L.KO, { action: 'query', prop: 'extracts', explaintext: '1', exsectionformat: 'wiki', exlimit: 'max', redirects: '1', titles: part.join('|'), ...(cont || {}) });
      ((j.query && j.query.pages) || []).forEach((p) => { if (p.extract) out.set(p.title, headings(p.extract)); });
      if (!j.continue) break;
      cont = j.continue;
    }
  }
  return out;
}

async function run(opt, deps) {
  deps = deps || {};
  const api = deps.api || L.apiClient({ fetch: deps.fetch, gap: opt.gap, wait: opt.wait });
  const log = deps.log || ((s) => console.log(s));
  const rows = [];
  for (const level of opt.levels) {
    let pages = await L.vitalPages(api, level);
    if (!pages.length) throw new Error('Vital articles Level ' + level + ' 쪽을 하나도 못 찾았어요(주소 규칙이 바뀌었을 수 있어요)');
    if (opt.maxPages) pages = pages.slice(0, opt.maxPages);
    log('Level ' + level + ': 쪽 ' + pages.length + '개');
    for (const p of pages) {
      const links = await L.pageLinks(api, p), topic = L.topicOf(p);
      links.forEach((t) => rows.push({ en: t, level, topic }));
    }
  }
  const enUniq = Array.from(new Set(rows.map((r) => r.en)));
  if (!enUniq.length) throw new Error('후보 글이 0개예요. 계획을 만들지 않아요');
  log('영어 제목 ' + enUniq.length + '개 → 한국어판 찾는 중');
  const ko = await L.koTitles(api, enUniq);
  const withKo = rows.filter((r) => ko.has(r.en)).map((r) => ({ ...r, ko: ko.get(r.en) }));
  const koList = Array.from(new Set(withKo.map((r) => r.ko)));
  log('한국어판 있는 글 ' + koList.length + '개 → 조회수 재는 중');
  const views = await L.koViews(api, koList);
  // 조회수 표에서 리다이렉트가 풀린 제목이 있으면 그 제목을 쓴다(문서가 없어진 글은 뺀다)
  const cands = L.mergeCandidates(withKo.filter((r) => views.has(r.ko)).map((r) => ({ ...r, ko: views.get(r.ko).title, views: views.get(r.ko).views })));
  const ranked = L.rank(cands);
  const items = L.tiers(ranked, opt.full, opt.lead);
  const counts = { full: items.filter((x) => x.tier === 'full').length, lead: items.filter((x) => x.tier === 'lead').length };

  // 표본: 일정 간격으로 뽑는다(항상 같은 결과)
  const stride = Math.max(1, Math.floor(items.length / Math.max(1, opt.sample))), sample = [];
  for (let i = 0; i < items.length && sample.length < opt.sample; i += stride) sample.push(items[i]);
  log('표본 ' + sample.length + '개 본문 받는 중');
  const ext = await koExtracts(api, sample.map((s) => s.ko));
  const docs = sample.map((s) => ({ ...s, text: L.cut(ext.get(s.ko), s.tier) }));
  const usable = docs.filter((d) => d.text).length;
  const est = {};
  [500, 800].forEach((max) => { est['chunk' + max] = L.estimate(docs.map((d) => ({ ...d, heading: '' })), counts, { chunker: (d) => chunkDoc({ text: d.text }, max) }); });
  const chunk = opt.chunk || 500, hash = L.planHash(items, chunk);

  const byTopic = {};
  items.forEach((x) => { const t = byTopic[x.topic] = byTopic[x.topic] || { full: 0, lead: 0 }; t[x.tier]++; });
  const plan = { hash, created: new Date().toISOString().slice(0, 10), params: { levels: opt.levels, full: opt.full, lead: opt.lead, chunk }, counts, candidates: cands.length, sample: { n: sample.length, usable }, estimate: est, byTopic, items };
  return { plan, ranked };
}

function summaryMd(plan) {
  const e5 = plan.estimate.chunk500, e8 = plan.estimate.chunk800;
  const topics = Object.entries(plan.byTopic).sort((a, b) => (b[1].full + b[1].lead) - (a[1].full + a[1].lead));
  const L2 = ['## 위키백과 수집 계획 (읽기만 했고 DB는 안 바꿨어요)', '', '**지문(승인할 값):** `' + plan.hash + '`', '',
    '| 항목 | 값 |', '|---|---|', '| 후보(한국어판 있는 Vital 글) | ' + plan.candidates + ' |', '| 전체 글 등급(full, 글당 최대 4,000자) | ' + plan.counts.full + ' |', '| 앞부분 등급(lead, 약 1,500자) | ' + plan.counts.lead + ' |', '| 크기를 잰 표본 | ' + plan.sample.n + ' (본문 있음 ' + plan.sample.usable + ') |', '',
    '### 예상 크기 (256차원 기준, 어림값)', '', '넣을 때 쓸 조각 크기: **' + plan.params.chunk + '자** (지문에 포함돼요)', '', '| 조각 크기 | full 조각/글 | lead 조각/글 | full | lead | 합계 |', '|---|---|---|---|---|---|',
    '| 500자 | ' + e5.full.chunksPerDoc + ' | ' + e5.lead.chunksPerDoc + ' | ' + e5.full.mb + 'MB | ' + e5.lead.mb + 'MB | **' + e5.totalMb + 'MB** |',
    '| 800자 | ' + e8.full.chunksPerDoc + ' | ' + e8.lead.chunksPerDoc + ' | ' + e8.full.mb + 'MB | ' + e8.lead.mb + 'MB | **' + e8.totalMb + 'MB** |', '',
    '무료 한도 500MB 기준 계획 상한 70% = 350MB, 멈춤선 85% = 425MB. 허브 글은 별도로 약 60~90MB(1024 열을 지운 뒤)예요.', '',
    '### 주제별 글 수', '', '| 주제 | full | lead |', '|---|---|---|'];
  topics.forEach(([k, v]) => L2.push('| ' + k + ' | ' + v.full + ' | ' + v.lead + ' |'));
  return L2.join('\n') + '\n';
}

// 점검용: 위키백과가 실제로 무엇을 돌려주는지 앞부분만 찍는다(--probe)
// 속도 점검: 요청을 일정 간격으로 보내며 응답 코드와 소요 시간을 찍는다
async function rate() {
  const t0 = Date.now();
  for (let i = 0; i < 12; i++) {
    const s = Date.now();
    const u = i % 2 ? 'https://en.wikipedia.org/w/api.php?action=query&format=json&list=allpages&apnamespace=4&apprefix=Vital%20articles%2FLevel%205%2F&aplimit=5&maxlag=5' : 'https://ko.wikipedia.org/w/api.php?action=query&format=json&prop=pageviews&titles=%EC%88%98%ED%95%99&maxlag=5';
    try {
      const r = await fetch(u, { headers: { 'user-agent': L.UA } });
      console.log('## rate ' + i + ' ' + r.status + ' ' + (Date.now() - s) + 'ms retry-after=' + (r.headers.get('retry-after') || '-') + ' ' + (await r.text()).slice(0, 100).replace(/\n/g, ' '));
    } catch (e) { console.log('## rate ' + i + ' 오류 ' + e.message); }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log('## rate 끝 ' + (Date.now() - t0) + 'ms');
}

async function probe() {
  const api = L.apiClient({ gap: 300 });
  const show = async (label, base, params) => { try { const j = await api(base, params); console.log('## ' + label + '\n' + JSON.stringify(j).slice(0, 1200)); } catch (e) { console.log('## ' + label + ' 실패: ' + e.message); } };
  await show('allpages L4 (ns 4)', L.EN, { action: 'query', list: 'allpages', apnamespace: '4', apprefix: 'Vital articles/Level/4', aplimit: '10' });
  await show('allpages L4/ (ns 4)', L.EN, { action: 'query', list: 'allpages', apnamespace: '4', apprefix: 'Vital articles/Level/4/', aplimit: '10' });
  await show('prefixsearch', L.EN, { action: 'query', list: 'prefixsearch', pssearch: 'Wikipedia:Vital articles/Level/4', pslimit: '10' });
  await show('links of Level/4', L.EN, { action: 'query', generator: 'links', titles: 'Wikipedia:Vital articles/Level/4', gpllimit: '15', gplnamespace: '4' });
  for (const [pre, red] of [['Vital articles/Level/4/', 'nonredirects'], ['Vital articles/Level 4/', 'nonredirects'], ['Vital articles/Level 4', 'all'], ['Vital articles/Level/4/', 'redirects']]) {
    try {
      const r = await api(L.EN, { action: 'query', list: 'allpages', apnamespace: '4', apprefix: pre, aplimit: '500', apfilterredir: red });
      const ps = (r.query && r.query.allpages || []).map((x) => x.title.replace('Wikipedia:Vital articles/', ''));
      console.log('## prefix "' + pre + '" ' + red + ': ' + ps.length + '개' + (r.continue ? '+' : '') + '\n' + ps.slice(0, 25).join(' | '));
    } catch (e) { console.log('## prefix ' + pre + ' 실패 ' + e.message); }
  }
  try {
    const pages = await L.vitalPages(api, 4);
    console.log('## vitalPages(4): ' + pages.length + '개\n' + pages.slice(0, 60).join('\n'));
    const one = pages.find((x) => /Level\/4\/Technology$/.test(x)) || pages[2];
    const links = await L.pageLinks(api, one);
    console.log('## pageLinks(' + one + '): ' + links.length + '개\n' + links.slice(0, 20).join(', '));
  } catch (e) { console.log('## vitalPages 실패: ' + e.message); }
  await show('ko pageviews', L.KO, { action: 'query', prop: 'pageviews', pvipdays: '5', titles: '수학|물리학' });
  await show('ko extracts', L.KO, { action: 'query', prop: 'extracts', explaintext: '1', exlimit: 'max', exintro: '1', titles: '수학|물리학' });
}

async function main() {
  if (process.argv.includes('--rate')) return rate();
  if (process.argv.includes('--probe')) return probe();
  const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const opt = { levels: String(arg('--levels', '4,5')).split(',').map(Number).filter((x) => x === 4 || x === 5), full: Number(arg('--full', 10000)), lead: Number(arg('--lead', 10000)), sample: Number(arg('--sample', 300)), maxPages: Number(arg('--max-pages', 0)) || 0, chunk: Number(arg('--chunk', 500)) || 500 };
  const out = arg('--out', 'wiki-plan');
  const { plan } = await run(opt);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
  const md = summaryMd(plan);
  fs.writeFileSync(path.join(out, 'summary.md'), md);
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
}

module.exports = { run, summaryMd, koExtracts, headings };
if (require.main === module) main().catch((e) => { console.error('::error::' + String(e && e.message || e)); process.exit(1); });
