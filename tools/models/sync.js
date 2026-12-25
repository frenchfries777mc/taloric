'use strict';
// Taloric 모델 이름의 버전은 data/model-versions.json 한 곳에서만 관리한다. 이 파일이 화면용(js/model-versions.js)과
// Worker용(worker/knowledge/model-versions-data.js) 사본을 만든다. 실행: node tools/models/sync.js
// 올리는 규칙(자동, tools/models/auto.js 와 .github/workflows/model-versions.yml):
//   Finch  = oracle/llm/active.json 의 lora 가 바뀌어 main 에 합쳐질 때마다 소수 자리 +1 (1.0 → 1.1)
//   Metis, Fledge = 자료(docs/facts, docs/code 의 ## 글)를 조금씩 모으다가 지난 적용 때보다 500개 넘게 쌓였을 때만 한꺼번에 적용하고 같이 +1.
//   "since" 는 지난 적용 때의 글 수다(이 값은 이름에 안 쓰인다).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const IDS = ['metis', 'fledge', 'finch'], LABEL = { metis: 'Metis', fledge: 'Fledge', finch: 'Finch' };
function load(file) { return JSON.parse(fs.readFileSync(file || path.join(ROOT, 'data', 'model-versions.json'), 'utf8')); }
function check(v) { IDS.forEach((id) => { if (!/^1\.\d+$/.test(String(v[id]))) throw new Error('버전 모양이 1.N 이 아니에요: ' + id); }); return v; }
function bump(v, ids) { const n = Object.assign({}, v); ids.forEach((id) => { n[id] = '1.' + (Number(String(v[id]).split('.')[1]) + 1); }); return n; }
function names(v) { const o = {}; IDS.forEach((id) => { o[id] = 'Taloric ' + LABEL[id] + ' ' + v[id]; }); return o; }
function render(v) {
  v = check(v || load());
  const body = JSON.stringify({ versions: IDS.reduce((o, id) => (o[id] = v[id], o), {}), names: names(v) }, null, 2);
  const head = '// data/model-versions.json 의 사본이다. 직접 고치지 말고 node tools/models/sync.js 로 만든다.\n';
  return {
    client: head + "(function (root) {\n  'use strict';\n  var D = " + body.replace(/\n/g, '\n  ') + ";\n  var api = { versions: D.versions, names: D.names, name: function (id) { return D.names[id] || D.names.metis; } };\n  root.TaloricModelVersions = api;\n  if (typeof module !== 'undefined' && module.exports) module.exports = api;\n})(typeof window !== 'undefined' ? window : globalThis);\n",
    worker: head + 'export const MODEL_VERSIONS = ' + body + ';\n',
  };
}
if (require.main === module) {
  const r = render();
  fs.writeFileSync(path.join(ROOT, 'js', 'model-versions.js'), r.client);
  fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'model-versions-data.js'), r.worker);
  console.log('ok');
}
module.exports = { render, load, bump, names, IDS };
