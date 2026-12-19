'use strict';
// data/answer-examples.md (사장님이 「입력 / 원하는 답」을 적는 파일)을 사이트가 읽는 js/examples-data.js 로 옮긴다. 실행: node tools/examples/sync.js
// 형식: `### 제목` 하나가 예시 하나. 쓰는 칸은 `- 입력:`, `- 원하는 답:` 과 (있으면) `- 인격:` 이고, `- 원하는 답:` 을 한 예시에 여러 번 적으면 그중 하나가 무작위로 나간다. 값이 여러 줄이면 다음 칸이나 다음 제목이 나올 때까지 이어 붙인다. 다른 칸(`- 나쁜 답:`, `- 이유:` 같은 것)은 있어도 무시한다.
// 입력이나 원하는 답이 비어 있는 예시는 쓰지 않는다(그래서 아직 안 채운 칸은 아무 일도 하지 않는다).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const FIELDS = { '입력': 'input', '원하는 답': 'answer', '인격': 'persona' };
// 인격 칸은 앱의 인격 id(lunes…domingo), 요일 이름(Domingo), 한글 이름(도밍고) 어느 것으로 적어도 된다. 비었거나 「공통」이면 모든 인격에서 쓴다.
const PERSONAS = [['lunes', '기본'], ['martes', '농담친구'], ['miercoles', '시인'], ['jueves', '게임 npc'], ['viernes', '친구'], ['sabado', 'e'], ['domingo', '도밍고']];
function personaId(t) {
  t = String(t || '').trim().toLowerCase(); if (!t || /공통|^all$/.test(t)) return '';
  for (const [id, name] of PERSONAS) if (t === id || t === name || t.includes(id) || (name.length > 1 && t.includes(name))) return id;
  return /싸가지/.test(t) ? 'domingo' : '';
}

function unwrap(s) {
  s = s.trim();
  const m = /^`([^`]*)`(.*)$/s.exec(s);   // 입력 값은 `야` 처럼 코드 글자로 적고 뒤에 괄호 설명을 붙이는 모양이 많다: 앞쪽 코드 글자의 따옴표만 벗긴다
  return m ? (m[1] + m[2]).trim() : s;
}
function parse(md) {
  const out = []; let cur = null, field = null;
  const flush = () => { if (cur) out.push(cur); cur = null; field = null; };
  for (const line of String(md || '').split(/\r?\n/)) {
    if (/^###\s/.test(line)) { flush(); cur = { title: line.replace(/^###\s*/, '').trim(), input: '', answer: '', answers: [], persona: '' }; continue; }
    if (/^(#{1,2}\s|---+\s*$)/.test(line)) { flush(); continue; }
    if (!cur) continue;
    const m = /^-\s*([가-힣A-Za-z ]{1,8}?)\s*[:：]\s?(.*)$/.exec(line);   // 「- 칸이름: 값」 모양이면 새 칸(모르는 칸이면 값을 버린다)
    if (m) { field = FIELDS[m[1]] || null; if (field === 'answer') { cur.answers.push(m[2]); } else if (field) cur[field] = m[2]; continue; }
    if (field === 'answer') cur.answers[cur.answers.length - 1] += '\n' + line; else if (field) cur[field] += '\n' + line;
  }
  flush();
  return out.map((x) => { const answers = x.answers.map((a) => a.trim()).filter(Boolean); return { input: unwrap(x.input).replace(/\s*\n\s*/g, ' / '), answer: answers[0] || '', answers, persona: personaId(x.persona) }; }).filter((x) => x.input && x.answer);
}
function render() {
  const list = parse(fs.readFileSync(path.join(ROOT, 'data', 'answer-examples.md'), 'utf8'));
  return '// data/answer-examples.md 의 사본이다. 직접 고치지 말고 node tools/examples/sync.js 로 만든다.\n(function (r) { r.TaloricExampleData = ' + JSON.stringify(list, null, 1).split('\n').map((l) => /[\[{]$/.test(l) ? l : l.replace(/^(\s*(?:"[a-z]+": )?)(")/, '$1/*i18n-skip*/ $2')).join('\n') + '; })(typeof window !== \'undefined\' ? window : globalThis);\n';
}
if (require.main === module) { fs.writeFileSync(path.join(ROOT, 'js', 'examples-data.js'), render()); console.log('ok'); }
module.exports = { parse, render, personaId };
