'use strict';
// data/persona.json 을 Worker 가 쓰는 사본(worker/knowledge/persona-data.js)으로 옮긴다. 실행: node tools/persona/sync.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function render() {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'persona.json'), 'utf8'));
  return '// data/persona.json 의 사본이다. 직접 고치지 말고 node tools/persona/sync.js 로 만든다.\nexport const PERSONA_DATA = ' + JSON.stringify({ personas: d.personas.map(({ hello, ...p }) => p) }, null, 2) + ';\n';
}
if (require.main === module) { fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'persona-data.js'), render()); console.log('ok'); }
module.exports = { render };
