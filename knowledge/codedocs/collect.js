#!/usr/bin/env node
// 받아 둔 코딩 문서 폴더에서 "계획"(plan.json)을 만든다. DB와 바깥 세상에는 접속하지 않는다.
//   node knowledge/codedocs/collect.js --mdn <files/ko 폴더> --mdn-include javascript,html,css,http,api --react <src/content 폴더> --react-include learn,reference --out 폴더
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const { chunkDoc } = require('../lib/chunk');

const chunker = (x) => chunkDoc({ title: x.title, text: x.text }, 500);

function run(opt) {
  let items = [];
  if (opt.mdn) items = items.concat(L.fromMdn(opt.mdn, opt.mdnInclude));
  if (opt.react) items = items.concat(L.fromReact(opt.react, opt.reactInclude));
  if (!items.length) throw new Error('문서를 하나도 못 읽었어요. 계획을 만들지 않아요');
  const seen = new Set(); items = items.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
  items.sort((a, b) => (a.id < b.id ? -1 : 1));
  const est = L.estimate(items, chunker, {});
  return { hash: L.planHash(items, 500), params: { chunk: 500, mdn: opt.mdnInclude, react: opt.reactInclude, category: L.CATEGORY }, estimate: est, items };
}

function summaryMd(plan) {
  const e = plan.estimate;
  const rows = Object.keys(e.by).sort().map((k) => '| ' + k + ' | ' + e.by[k].docs + ' | ' + e.by[k].mb + 'MB |');
  return ['## 코딩 문서 수집 계획', '', '**지문(승인할 값):** `' + plan.hash + '`', '',
    '| 항목 | 값 |', '|---|---|', '| 문서 | ' + e.docs + ' |', '| 조각 | ' + e.chunks + ' |', '| DB 크기 예상 | **약 ' + e.totalMb + 'MB** (글자 ' + e.textMb + 'MB + 벡터·색인) |', '',
    '| 출처/분야 | 문서 | 크기 |', '|---|---|---|'].concat(rows, ['', '검색 전용(학습에 쓰지 않음). 표기: 문서마다 출처와 라이선스(MDN CC BY-SA 2.5, React CC BY 4.0)가 붙어요.', '']).join('\n');
}

module.exports = { run, summaryMd, chunker };

if (require.main === module) {
  try {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
    const list = (k, d) => String(arg(k, d)).split(',').map((s) => s.trim()).filter(Boolean);
    const plan = run({ mdn: arg('--mdn', ''), mdnInclude: list('--mdn-include', 'javascript,html,css,http,api'), react: arg('--react', ''), reactInclude: list('--react-include', 'learn,reference') });
    const out = arg('--out', 'code-plan');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan));
    const md = summaryMd(plan);
    fs.writeFileSync(path.join(out, 'summary.md'), md);
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  } catch (e) { console.error('::error::' + String(e && e.message || e)); process.exit(1); }
}
