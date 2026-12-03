'use strict';
// 사용법: node tools/beacon/build-examples.js <dataset.jsonl> [출력=data/beacon-examples.json]
// BeaconScript 예제(설명 → 모드 코드)를 검색용 파일 하나로 만든다. 검사기(js/beacon.js)를 통과하지 못하는 예제는 뺀다.
// 이 파일은 코드를 짤 때 비슷한 예제를 보여 주는 참고 자료로만 쓰고, 학습 자료로는 쓰지 않는다.
const fs = require('fs'), path = require('path');
const B = require('../../js/beacon.js');
const src = process.argv[2], out = process.argv[3] || path.join(__dirname, '../../data/beacon-examples.json');
if (!src) { console.error('dataset.jsonl 경로가 필요합니다'); process.exit(1); }
const PREFIX = /^BeaconScript로 다음 모드를 만들어줘:\s*/;
const rows = fs.readFileSync(src, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const keep = [], seen = new Set(); let dropped = 0;
rows.forEach((r) => {
  const code = String(r.output || '').replace(/\r/g, '').replace(/\s+$/, ''), ins = String(r.instruction || '').replace(PREFIX, '').trim();
  if (!ins || !code || seen.has(ins)) { dropped++; return; }
  if (B.check(code).bad.length) { dropped++; return; }
  seen.add(ins); keep.push([String(r.theme || '').replace(/^\d+-/, ''), ins, code]);
});
fs.writeFileSync(out, JSON.stringify(keep));
console.log(keep.length + '개 저장, ' + dropped + '개 뺌, ' + fs.statSync(out).size + ' bytes → ' + out);
