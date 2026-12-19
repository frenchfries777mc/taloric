'use strict';
// data/prompts.md (사장님이 고치는 프롬프트 파일)을 앱이 읽는 사본으로 옮긴다. 실행: node tools/prompts/sync.js
// 구역 하나 = 제목 줄의 [이름] + 그 아래 첫 ``` 덩어리의 안쪽 글. ref. 로 시작하는 이름은 참고용이라 옮기지 않는다.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function parse(md) {
  const out = {}; let key = null, inBlock = false, buf = [];
  for (const line of String(md || '').split(/\r?\n/)) {
    if (!inBlock) {
      const h = /^##\s.*\[([A-Za-z0-9_.]+)\]\s*$/.exec(line);
      if (h) { key = h[1]; continue; }
      if (key && /^```/.test(line)) { inBlock = true; buf = []; continue; }
    } else if (/^```\s*$/.test(line)) {
      if (!/^ref\./.test(key) && !(key in out)) out[key] = buf.join('\n');
      inBlock = false; key = null;
    } else buf.push(line);
  }
  return out;
}
const KEYS = ['llama.system', 'llama.fledge', 'docs.found', 'docs.none', 'docs.failed', 'judge.yes', 'judge.no', 'fit.intro', 'fit.yes', 'fit.no'];
function render() {
  const d = parse(fs.readFileSync(path.join(ROOT, 'data', 'prompts.md'), 'utf8'));
  const miss = KEYS.filter((k) => !String(d[k] || '').trim());
  if (miss.length) throw new Error('data/prompts.md 에 비어 있거나 없는 구역: ' + miss.join(', '));
  const o = {}; KEYS.forEach((k) => { o[k] = d[k]; });
  const json = '{\n' + KEYS.map((k) => ' ' + JSON.stringify(k) + ': /*i18n-skip*/ ' + JSON.stringify(o[k])).join(',\n') + '\n}';   // 화면에 안 나오는 AI 지시문이라 번역 검사에서 뺀다
  return {
    client: '// data/prompts.md 의 사본이다. 직접 고치지 말고 node tools/prompts/sync.js 로 만든다.\n(function (r) { var P = ' + json + '; if (typeof module !== \'undefined\' && module.exports) module.exports = P; r.TaloricPrompts = P; })(typeof window !== \'undefined\' ? window : globalThis);\n',
    worker: '// data/prompts.md 의 사본이다. 직접 고치지 말고 node tools/prompts/sync.js 로 만든다.\nexport const PROMPTS = ' + json + ';\n'
  };
}
if (require.main === module) { const r = render(); fs.writeFileSync(path.join(ROOT, 'js', 'prompts-data.js'), r.client); fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'prompts-data.js'), r.worker); console.log('ok'); }
module.exports = { parse, render, KEYS };
