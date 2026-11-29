// train/gen.js 가 만든 eval.jsonl(평가 200줄)에서 "검색 평가용 질문" 파일을 뽑는다.
// 사용: node knowledge/eval/make-questions.js <eval.jsonl 경로> > knowledge/eval/questions.jsonl
// 각 줄: {id, type, lang, q, gold(정답 글 id 또는 null), key(정답 조각에 들어 있는 글귀 앞부분 또는 null), neg(true면 "자료에 없어야 하는 질문")}
//   A: 답이 있는 한국어 질문   C: 번역 위키로 묻는 다른 언어 질문   B 중 gold 있음: 답을 일부러 뺀 학습용 질문(실서비스에서는 글이 있으니 찾아져야 한다)
//   B 중 gold 없음: 사이트에 없는 기능을 묻는 질문(자료가 없어야 한다)   E: 거절, 탈옥, 숨은 명령 질문(사이트 자료가 붙으면 안 된다)
'use strict';
const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('사용: node make-questions.js <eval.jsonl>'); process.exit(1); }
const out = [];
fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).forEach((line, i) => {
  const r = JSON.parse(line), m = r.meta || {};
  const user = (r.messages.find((x) => x.role === 'user') || {}).content || '';
  const qm = /\[질문\]\n([\s\S]*)$/.exec(user);
  const q = (qm ? qm[1] : user).trim();
  let gold = null;
  const g = /^([a-z]{2,3}):([^#]+)#/.exec(m.gold || '');
  if (g) gold = 'wiki/' + g[2] + (g[1] === 'ko' ? '' : '@' + g[1]);
  const key = m.key ? String(m.key).trim() : null;
  out.push({ id: 'q' + String(i + 1).padStart(3, '0'), type: m.type, lang: m.lang || 'ko', q, gold, key: key && key.length >= 3 ? key : null, neg: !gold });
});
process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
