#!/usr/bin/env node
// 우리말샘 뜻풀이를 모아 "계획"(plan.json)을 만든다. DB는 건드리지 않는다.
//   OPENDICT_API_KEY=... node knowledge/opendict/collect.js [--per 20] [--syllables N(시험용)] [--out 폴더] [--gap 300]
// 첫 글자(완성형 2,350자)마다 "많이 찾은 순"으로 일반어·일상어 단어를 --per 개씩 가져온다. 결과: <out>/plan.json, <out>/summary.md
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const { chunkDoc } = require('../lib/chunk');

const chunker = (x) => chunkDoc({ title: x.word, text: x.text }, 500);

async function run(opt, deps) {
  deps = deps || {};
  const log = deps.log || ((s) => console.log(s));
  const api = deps.api || L.apiClient({ key: opt.key, fetch: deps.fetch, gap: opt.gap, wait: opt.wait });
  let syl = L.syllables();
  if (opt.syllables) syl = syl.slice(0, opt.syllables);
  const rows = [];
  let empty = 0;
  for (let i = 0; i < syl.length; i++) {
    let got = 0;
    for (let start = 1; got < opt.per && start <= 1000; start += 100) {
      const num = Math.max(10, Math.min(100, opt.per - got));
      const j = await api.search({ q: syl[i], advanced: 'y', target: 1, method: 'start', sort: 'popular', type1: 'word', type3: 'general', type4: 'general', start, num });
      const part = L.senses(j).filter((s) => !s.type || s.type === '일반어');
      part.forEach((s) => rows.push(s));
      got += part.length;
      const total = Number(j && j.channel && j.channel.total) || 0;
      if (!part.length || start + num > total) break;
    }
    if (!got) empty++;
    if ((i + 1) % 200 === 0) log('  ' + (i + 1) + '/' + syl.length + ' 글자, 뜻 ' + rows.length + '개');
  }
  if (!rows.length) throw new Error('뜻풀이를 하나도 못 받았어요. 계획을 만들지 않아요');
  const items = L.toDocs(rows, {});
  const est = L.estimate(items, chunker, {});
  const plan = { hash: L.planHash(items, 500), params: { per: opt.per, syllables: syl.length, chunk: 500, license: L.LICENSE, category: L.CATEGORY }, estimate: est, items };
  return { plan, requests: api.calls, emptySyllables: empty, senses: rows.length };
}

function summaryMd(r) {
  const p = r.plan;
  return ['## 우리말샘 수집 계획', '', '**지문(승인할 값):** `' + p.hash + '`', '',
    '| 항목 | 값 |', '|---|---|',
    '| 훑은 첫 글자 | ' + p.params.syllables + ' (뜻이 없던 글자 ' + r.emptySyllables + ') |',
    '| 글자당 가져온 뜻 | 최대 ' + p.params.per + ' |',
    '| 받은 뜻 | ' + r.senses + ' |',
    '| 낱말 문서 | ' + p.estimate.docs + ' |',
    '| 조각 | ' + p.estimate.chunks + ' |',
    '| DB 크기 예상 | **약 ' + p.estimate.totalMb + 'MB** (글자 ' + p.estimate.textMb + 'MB + 벡터·색인) |',
    '| API 요청 수 | ' + r.requests + ' |', '',
    '표기: ' + L.LICENSE + ' (문서마다 붙어요). 뜻풀이만 쓰고 출전 있는 용례와 멀티미디어는 가져오지 않았어요.', ''].join('\n');
}

module.exports = { run, summaryMd, chunker };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const key = process.env.OPENDICT_API_KEY;
    if (!/^[0-9a-fA-F]{32}$/.test(key || '')) throw new Error('OPENDICT_API_KEY 가 없거나 16진수 32자리가 아니에요');
    const out = arg('--out', 'opendict-plan');
    const r = await run({ key, per: Number(arg('--per', 20)), syllables: Number(arg('--syllables', 0)) || 0, gap: Number(arg('--gap', 300)) });
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(r.plan));
    const md = summaryMd(r);
    fs.writeFileSync(path.join(out, 'summary.md'), md);
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/[0-9a-fA-F]{32}/g, '***')); process.exit(1); });
}
