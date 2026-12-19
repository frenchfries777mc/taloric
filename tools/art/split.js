#!/usr/bin/env node
/* 게임 그림 표를 게임별 파일로 나눈다: assets/art/index.json(만드는 쪽의 원본) → assets/art/index-게임.json.
   화면(js/art.js)은 이 답이 읽은 게임의 파일만 받으므로 다른 게임의 그림은 코드가 아예 보지 못한다.
   실행: node tools/art/split.js          (파일을 새로 쓴다)
         node tools/art/split.js --check  (낡았으면 1로 끝난다) */
'use strict';
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', '..', 'assets', 'art');
function render() {
  const idx = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')), out = {};
  Object.keys(idx.g).forEach((g) => { out['index-' + g + '.json'] = JSON.stringify({ v: 1, g, e: idx.g[g] }); });
  return out;
}
if (require.main === module) {
  const out = render(), check = process.argv.includes('--check');
  let stale = 0;
  Object.keys(out).forEach((f) => {
    const p = path.join(DIR, f), cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    if (cur !== out[f]) { stale++; if (!check) fs.writeFileSync(p, out[f]); }
  });
  fs.readdirSync(DIR).filter((f) => /^index-[a-z0-9]+\.json$/.test(f) && !out[f]).forEach((f) => { stale++; if (!check) fs.unlinkSync(path.join(DIR, f)); });
  if (check && stale) { console.error('assets/art/index-*.json 이 낡았어요: node tools/art/split.js'); process.exit(1); }
  console.log(check ? '게임별 그림 표 최신' : '게임별 그림 표 ' + Object.keys(out).length + '개 씀');
}
module.exports = { render };
