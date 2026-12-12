#!/usr/bin/env node
// 위키백과 대량 수집 "계획": 조회수 상위 제목 목록만 만든다(본문은 안 받는다). 서고에 이미 있는 제목은 뺀다.
//   node knowledge/wikibulk/plan.js --days 365 --max 100000 --exclude have-titles.json --out wb-plan
// 결과: <out>/plan.json {hash, params, titles, estimate(표본으로 잰 값)}, <out>/summary.md
'use strict';
const fs = require('fs');
const path = require('path');
const X = require('../wikiextra/lib');
const W = require('../wikipedia/lib');
const B = require('./lib');
const { chunkDoc } = require('../lib/chunk');

async function openDump(url) {
  const { Readable } = require('stream'), zlib = require('zlib');
  const r = await fetch(url || 'https://dumps.wikimedia.org/kowiki/latest/kowiki-latest-stub-meta-current.xml.gz', { headers: { 'user-agent': W.UA } });
  if (!r.ok) throw new Error('덤프를 못 받았어요: HTTP ' + r.status);
  return Readable.fromWeb(r.body).pipe(zlib.createGunzip());
}

async function run(opt, deps) {
  deps = deps || {};
  const log = deps.log || ((s) => console.log(s));
  const api = deps.api || W.apiClient({ fetch: deps.fetch, gap: opt.gap == null ? 250 : opt.gap, wait: opt.wait });
  const getJson = deps.getJson || (async (u) => { const r = await (deps.fetch || fetch)(u, { headers: { 'user-agent': W.UA } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const have = new Set((opt.exclude || []).map(X.norm));
  const { ok, ranked } = await B.topDays(getJson, B.lastDays(opt.now || new Date(), opt.days), { gap: opt.dayGap, wait: opt.dayWait, log, deadlineMs: opt.dayDeadlineMs == null ? 25 * 60000 : opt.dayDeadlineMs });
  if (ok < Math.min(opt.days, 30)) throw new Error('조회수 목록을 읽은 날이 ' + ok + '일뿐이에요(위키미디어 응답 문제). 계획을 만들지 않아요');
  const titles = [], seen = new Set(); let dup = 0, adultTitle = 0;
  for (const [t] of ranked) {
    const k = X.norm(t);
    if (seen.has(k)) continue;
    seen.add(k);
    if (have.has(k)) { dup++; continue; }
    if (X.isAdult(t, '')) { adultTitle++; continue; }
    titles.push(t);
    if (titles.length >= opt.max) break;
  }
  let dump = null;
  if (deps.dumpChunks || opt.dump) {
    const chunks = deps.dumpChunks ? await deps.dumpChunks() : await openDump(opt.dumpUrl);
    dump = await B.dumpCandidates(chunks, { minBytes: opt.minBytes });
    log('덤프: 글 ' + dump.pages + '개 훑음, 긴 본문 후보 ' + dump.items.length + '개 (리다이렉트 ' + dump.redirects + ', 짧아 뺌 ' + dump.short + ', 목록류 ' + dump.listy + ')');
    for (const t of B.byHash(dump.items)) {
      if (titles.length >= opt.max) break;
      const k = X.norm(t);
      if (seen.has(k)) continue;
      seen.add(k);
      if (have.has(k)) { dump.dup = (dump.dup || 0) + 1; continue; }
      if (X.isAdult(t, '')) { adultTitle++; continue; }
      titles.push(t); dump.added = (dump.added || 0) + 1;
    }
  }
  if (!titles.length) throw new Error('넣을 제목이 0개예요. 계획을 만들지 않아요');
  // 크기 어림: 일정 간격으로 표본을 받아 실제 조각 수와 글자 수를 잰다. 짧아서 빠지는 글 비율도 같이 본다
  const stride = Math.max(1, Math.floor(titles.length / Math.max(1, opt.sample))), sample = [];
  for (let i = 0; i < titles.length && sample.length < opt.sample; i += stride) sample.push(titles[i]);
  let kept = 0, short = 0, chunks = 0, bytes = 0;
  let si = 0;
  for (const t of sample) {
    if (++si % 25 === 0) log('  표본 ' + si + '/' + sample.length);
    let text = null; try { text = X.cut(await X.extract(api, t)); } catch (e) { /* 표본 하나가 안 와도 계속 */ }
    if (!text || text.length < X.MIN_TEXT) { short++; continue; }
    kept++; const ch = chunkDoc({ title: t, text }, 500); chunks += ch.length; ch.forEach((c) => { bytes += Buffer.byteLength(c.text + c.heading); });
  }
  const keepRate = sample.length ? kept / sample.length : 0, perDocMb = kept ? (chunks / kept * 1400 + bytes / kept) / 1048576 : 0;
  const estMb = Math.round(titles.length * keepRate * perDocMb);
  const hash = B.titlesHash(titles);
  const params = { days: opt.days, max: opt.max, daysRead: ok, excluded: have.size, skippedHave: dup, skippedAdult: adultTitle, dump: dump ? { pages: dump.pages, long: dump.items.length, added: dump.added || 0, dup: dump.dup || 0, minBytes: opt.minBytes || 6000 } : null };
  return { hash, params, titles, estimate: { sample: sample.length, keepRate: Math.round(keepRate * 100) / 100, chunksPerDoc: kept ? Math.round(chunks / kept * 10) / 10 : 0, perDocKb: Math.round(perDocMb * 1024 * 10) / 10, docs: Math.round(titles.length * keepRate), totalMb: estMb } };
}

function summaryMd(p) {
  const e = p.estimate;
  return ['## 위키백과 대량 수집 계획', '', '**지문(승인할 값):** `' + p.hash + '`', '',
    '| 항목 | 값 |', '|---|---|',
    '| 후보 제목 | ' + p.titles.length + ' |', '| 읽은 날 수 | ' + p.params.daysRead + ' / ' + p.params.days + ' |',
    '| 이미 서고에 있어 뺀 제목 | ' + p.params.skippedHave + ' |', '| 성인 제목 뺀 수 | ' + p.params.skippedAdult + ' |',
    ...(p.params.dump ? ['| 덤프에서 | 글 ' + p.params.dump.pages + '개 중 본문 ' + p.params.dump.minBytes + '바이트 이상 ' + p.params.dump.long + '개, 새로 고른 ' + p.params.dump.added + '개(이미 있어 뺀 ' + p.params.dump.dup + ') |'] : []),
    '| 표본 | ' + e.sample + '개 중 짧아 빠질 비율 ' + Math.round((1 - e.keepRate) * 100) + '% |',
    '| 실제로 들어갈 글(예상) | ' + e.docs + ' |', '| 글 하나 평균 | 조각 ' + e.chunksPerDoc + '개, 약 ' + e.perDocKb + 'KB |',
    '| **크기 예상(벡터·색인 포함)** | **약 ' + e.totalMb + 'MB** |', '',
    '검색 전용(학습에 쓰지 않음). 표기: 위키백과, CC BY-SA 4.0. 본문은 넣을 때 받아 오고 성인 글·짧은 글은 그때 걸러요.', ''].join('\n');
}

module.exports = { run, summaryMd };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const ex = arg('--exclude', '');
    const exclude = ex && fs.existsSync(ex) ? JSON.parse(fs.readFileSync(ex, 'utf8')) : [];
    console.log('겹침 확인용 제목 ' + exclude.length + '개');
    const plan = await run({ days: Number(arg('--days', 365)), max: Number(arg('--max', 100000)), dump: a.includes('--dump'), minBytes: Number(arg('--min-bytes', 6000)), sample: Number(arg('--sample', 60)), exclude });
    const out = arg('--out', 'wb-plan');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
    const md = summaryMd(plan);
    fs.writeFileSync(path.join(out, 'summary.md'), md);
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e)); process.exit(1); });
}
