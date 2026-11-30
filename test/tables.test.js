'use strict';
// 실행: node test/tables.test.js   (표 뽑기: 마크다운 표 → kb_tables 모양. 바깥에 접속하지 않는다)
const assert = require('assert');
const { extractTables, splitRow } = require('../knowledge/tables/parse');
const B = require('../knowledge/tables/build');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const DOC = { id: 'gamesrc/testgame/3-핵심', title: '테스트게임 자료: 3. 핵심', text: [
  '## 낚시 확률표 (jobs.js:520)', '확률은 아래와 같아요.', '| 물고기 | 값(원) | 확률(%) |', '|---|---|---|', '| 멸치 | 35 | 38 |', '| 황금 `a|b` | 700 | 4 |', '', '- 가중치 합은 42입니다.', '- 둘째 줄', '',
  '## 코드 예', '```', '| 이건 | 표가 아님 |', '|---|---|', '| 1 | 2 |', '```', '',
  '## 식', '| 항목 | 값 |', '|---|---|', '| 해적 | 14% × max(0.2, 1 − 0.2E) × (짐이 없으면 0.4) |', '| 짧은줄 | 5 |', '',
  '## 한 줄 표', '| a | b |', '|---|---|', '| 1 |'].join('\n') };

const t = extractTables(DOC);
ok(t.length === 3, '코드 안의 표는 건너뛰고 3개: ' + t.length);
ok(t[0].game === 'testgame' && t[0].heading === '낚시 확률표 (jobs.js:520)' && t[0].caption === '확률은 아래와 같아요.', '게임, 소제목, 앞 한 줄');
ok(JSON.stringify(t[0].cols) === '["물고기","값(원)","확률(%)"]' && t[0].rows.length === 2, '열과 행');
ok(t[0].rows[1][0] === 'a|b 황금'.replace('a|b 황금', '황금 a|b'), '백틱 안의 | 는 칸 경계가 아님: ' + t[0].rows[1][0]);
ok(t[0].total_hint === 42 && /둘째 줄/.test(t[0].notes), '"합 42" 와 각주');
ok(t[1].rows[0][1].includes('max(0.2') && t[1].idx === 1, '식 칸은 원문 그대로');
ok(t[2].rows[0].length === 2 && t[2].rows[0][1] === '', '모자란 칸은 빈 칸으로 채움');
ok(JSON.stringify(splitRow('| a \\| b | c |')) === '["a | b","c"]', '\\| 는 글자');
ok(extractTables({ id: 'x', text: '글만 있어요' }).length === 0 && extractTables({ id: 'x' }).length === 0, '표 없는 글');
ok(extractTables({ id: 'wiki/a', text: '| a | b |\n|---|---|\n| 1 | 2 |' })[0].game === null, 'gamesrc 가 아니면 game 은 null');

// 같은 글을 다시 뽑으면 같은 결과(idx 가 정해져 있어 덮어쓰기가 안전)
ok(JSON.stringify(extractTables(DOC)) === JSON.stringify(t), '같은 글은 같은 표');
// SQL: 글이 서고에 있을 때만 넣고, 따옴표는 두 번 쓴다
const sql = B.sqlFor({ id: "gamesrc/x/it's", tables: [{ idx: 0, cols: ['a'], rows: [["o'k"]] }] });
ok(sql.includes("'gamesrc/x/it''s'") && sql.includes("o''k") && /where exists \(select 1 from public\.kb_docs/.test(sql) && !/delete|drop|truncate/i.test(sql), 'SQL 모양: 따옴표, 있는 글만, 지우는 문장 없음');
const files = B.toFiles([DOC, { id: 'gamesrc/testgame/b', text: DOC.text }].map((d) => ({ id: d.id, tables: extractTables(d) })), 100);
ok(files.files.length === 2 && files.docs === 2 && files.tables === 6, '파일 나누기');
console.log('tables.test.js OK (' + n + ')');
