#!/usr/bin/env node
// 사장님이 준 게임 1차 자료 폴더에서 "계획"(plan.json)을 만든다. DB와 바깥 세상에는 접속하지 않는다.
//   node knowledge/gamedocs/collect.js --dir <자료 폴더(압축 푼 것)> --out 폴더
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const { chunkDoc } = require('../lib/chunk');

const chunker = (x) => chunkDoc({ title: x.title, text: x.text }, 500);

function run(opt) {
  const { items: raw, files } = L.fromDir(opt.dir);
  if (!raw.length) throw new Error('자료를 하나도 못 읽었어요. 계획을 만들지 않아요');
  const seen = new Set(); const items = raw.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))).sort((a, b) => (a.id < b.id ? -1 : 1));
  return { hash: L.planHash(items, 500), params: { chunk: 500, category: L.CATEGORY }, files, estimate: L.estimate(items, chunker, {}), items };
}

function summaryMd(plan) {
  const e = plan.estimate;
  const rows = Object.keys(e.by).sort().map((k) => '| ' + k.replace('/ref', '') + ' | ' + e.by[k].docs + ' | ' + e.by[k].mb + 'MB |');
  return ['## 게임 1차 자료 수집 계획', '', '**지문(승인할 값):** `' + plan.hash + '`', '',
    '| 항목 | 값 |', '|---|---|', '| 파일 | ' + plan.files.length + ' |', '| 글 | ' + e.docs + ' |', '| 조각 | ' + e.chunks + ' |', '| DB 크기 예상 | **약 ' + e.totalMb + 'MB** (글자 ' + e.textMb + 'MB + 벡터·색인) |', '',
    '| 게임 | 글 | 크기 |', '|---|---|---|'].concat(rows, ['', '검색 전용(학습에 쓰지 않음). 표기: "Frenchfries777 자체 자료".', '']).join('\n');
}

module.exports = { run, summaryMd, chunker };

if (require.main === module) {
  try {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const out = arg('--out', 'game-plan');
    fs.mkdirSync(out, { recursive: true });
    // --allow-empty: 매일 올라오는 공략이 아직 없거나 폴더가 없는 건 정상이다. 계획을 만들지 않고 0 으로 끝낸다(서고는 건드리지 않는다)
    if (a.includes('--allow-empty') && !(fs.existsSync(arg('--dir', '')) && L.fromDir(arg('--dir', '')).items.length)) { console.log('읽을 공략 파일이 아직 없어요. 아무것도 바꾸지 않아요.'); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## 공략 파일 아직 없음\n\n읽을 파일이 없어서 서고를 바꾸지 않았어요.\n'); process.exit(0); }
    const plan = run({ dir: arg('--dir', '') });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
    const md = summaryMd(plan); fs.writeFileSync(path.join(out, 'summary.md'), md);
    console.log(md); console.log(JSON.stringify(plan.files));
  } catch (e) { console.error('::error::' + String(e && e.message || e)); process.exit(1); }
}
