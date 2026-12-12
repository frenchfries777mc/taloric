#!/usr/bin/env node
// docs/code 에서 "계획"(plan.json)을 만든다. DB 와 바깥에는 접속하지 않는다.
//   node knowledge/codenotes/collect.js --dir docs/code --out 폴더 [--allow-empty]
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const { chunkDoc } = require('../lib/chunk');
const chunker = (x) => chunkDoc({ title: x.title, text: x.text }, 500);

function run(opt) {
  const { items, files } = L.fromDir(opt.dir);
  if (!items.length) throw new Error('자료 글을 하나도 못 읽었어요. 계획을 만들지 않아요');
  items.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { hash: L.planHash(items, 500), params: { chunk: 500, category: L.CATEGORY }, files, estimate: L.estimate(items, chunker, {}), items };
}
function summaryMd(plan) {
  return ['## 코딩 요약 자료 수집 계획', '', '**지문:** `' + plan.hash + '`', '', '| 항목 | 값 |', '|---|---|', '| 파일 | ' + plan.files.length + ' |', '| 글 | ' + plan.estimate.docs + ' |', '| 조각 | ' + plan.estimate.chunks + ' |', '| DB 크기 예상 | 약 ' + plan.estimate.totalMb + 'MB |', ''].join('\n');
}
module.exports = { run, summaryMd, chunker };

if (require.main === module) {
  try {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const out = arg('--out', 'codenotes-plan'); fs.mkdirSync(out, { recursive: true });
    if (a.includes('--allow-empty') && !L.fromDir(arg('--dir', 'docs/code')).items.length) { console.log('읽을 자료가 없어요. 아무것도 바꾸지 않아요.'); process.exit(0); }
    const plan = run({ dir: arg('--dir', 'docs/code') });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
    const md = summaryMd(plan); console.log(md); console.log(JSON.stringify(plan.files));
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  } catch (e) { console.error('::error::' + String(e && e.message || e)); process.exit(1); }
}
