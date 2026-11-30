#!/usr/bin/env node
// 실제 게임 자료로 숫자 정확도를 확인한다(자료는 저장소에 없고 계획 파일로 받는다). AI 는 쓰지 않고, 정해 둔 계획(plan)으로 계산만 돌려 기대 글과 맞는지 본다.
//   node knowledge/tables/golden.js --plan plan.json [--plan plan2.json] --golden golden.json
// golden.json: [{ "name": "...", "game": "boxtown", "table": { "heading": "정규식", "cols": ["열 이름 포함"] }, "plan": { op, rows, col, ... }, "q": "질문", "expect": ["결과 문장에 있어야 할 글", ...] }]
'use strict';
const fs = require('fs');
const { extractTables } = require('./parse');
(async () => {
  const a = process.argv.slice(2), plans = [], arg = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ''; };
  a.forEach((x, i) => { if (x === '--plan') plans.push(a[i + 1]); });
  const gold = JSON.parse(fs.readFileSync(arg('--golden'), 'utf8')), C = await import('../../worker/knowledge/calc.js');
  const all = []; plans.forEach((f) => JSON.parse(fs.readFileSync(f, 'utf8')).items.forEach((it) => extractTables(it).forEach((t) => all.push({ ...t, doc_title: it.title, doc_url: it.url }))));
  let bad = 0;
  gold.forEach((g) => {
    const t = all.find((x) => x.game === g.game && (!g.table.heading || new RegExp(g.table.heading).test(x.heading + ' ' + x.doc_title)) && (g.table.cols || []).every((c) => x.cols.some((y) => y.includes(c))));
    const plan = { op: 'chance', ti: 0, rows: [], col: '', col2: '', n: 0, levels: 0, ask: [], vars: {}, toggles: [], missing: '', ...g.plan };
    const r = t ? C.compute(plan, [t], g.q || '', 'ko') : null;
    const miss = (g.expect || []).filter((e) => !r || !String(r.lead).includes(e));
    const pass = r && !miss.length && (!g.status || g.status === r.status);
    if (!pass) bad++;
    console.log((pass ? 'OK   ' : 'FAIL ') + g.name + (pass ? '' : '  → ' + (r ? r.lead + ' (없음: ' + miss.join(', ') + ')' : t ? '계산 못 함' : '표를 못 찾음')));
  });
  console.log(gold.length - bad + '/' + gold.length + ' 통과'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('::error::' + e.message); process.exit(1); });
