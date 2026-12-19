'use strict';
// data/answer-examples.md (사장님이 「입력 / 원하는 답」을 적는 파일)을 사이트가 읽는 js/examples-data.js 로 옮긴다. 실행: node tools/examples/sync.js
// 형식: `### 제목` 하나가 예시 하나. 칸은 `- 입력:`, `- 나쁜 답:`, `- 원하는 답:`, `- 이유:`. 칸 값이 여러 줄이면 다음 칸이나 다음 제목이 나올 때까지 이어 붙인다.
// 입력이나 원하는 답이 비어 있는 예시는 쓰지 않는다(그래서 아직 안 채운 칸은 아무 일도 하지 않는다).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const FIELDS = { '입력': 'input', '나쁜 답': 'bad', '원하는 답': 'answer', '이유': 'why' };

function unwrap(s) {
  s = s.trim();
  const m = /^`([^`]*)`(.*)$/s.exec(s);   // 입력 값은 `야` 처럼 코드 글자로 적고 뒤에 괄호 설명을 붙이는 모양이 많다: 앞쪽 코드 글자의 따옴표만 벗긴다
  return m ? (m[1] + m[2]).trim() : s;
}
function parse(md) {
  const out = []; let cur = null, field = null;
  const flush = () => { if (cur) out.push(cur); cur = null; field = null; };
  for (const line of String(md || '').split(/\r?\n/)) {
    if (/^###\s/.test(line)) { flush(); cur = { title: line.replace(/^###\s*/, '').trim(), input: '', bad: '', answer: '', why: '' }; continue; }
    if (/^(#{1,2}\s|---+\s*$)/.test(line)) { flush(); continue; }
    if (!cur) continue;
    const m = /^-\s*(입력|나쁜 답|원하는 답|이유)\s*[:：]\s?(.*)$/.exec(line);
    if (m) { field = FIELDS[m[1]]; cur[field] = m[2]; continue; }
    if (field) cur[field] += '\n' + line;
  }
  flush();
  return out.map((x) => ({ input: unwrap(x.input).replace(/\s*\n\s*/g, ' / '), answer: x.answer.trim() })).filter((x) => x.input && x.answer);
}
function render() {
  const list = parse(fs.readFileSync(path.join(ROOT, 'data', 'answer-examples.md'), 'utf8'));
  return '// data/answer-examples.md 의 사본이다. 직접 고치지 말고 node tools/examples/sync.js 로 만든다.\n(function (r) { r.TaloricExampleData = ' + JSON.stringify(list, null, 1) + '; })(typeof window !== \'undefined\' ? window : globalThis);\n';
}
if (require.main === module) { fs.writeFileSync(path.join(ROOT, 'js', 'examples-data.js'), render()); console.log('ok'); }
module.exports = { parse, render };
