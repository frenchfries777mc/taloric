'use strict';
// 실행: node test/dropcite.test.js   (js/agent.js 의 dropCite: 답 본문에 「출처:」 줄이 붙지 않게 한다. 브라우저 없이)
const fs = require('fs'), assert = require('assert');
const s = fs.readFileSync(require('path').join(__dirname, '..', 'js', 'agent.js'), 'utf8');
const a = s.indexOf('var CITE_LINE'), b = s.indexOf('window.TaloricDropCite');
assert.ok(a > 0 && b > a, 'dropCite 를 찾지 못함');
const dropCite = new Function(s.slice(a, b) + '; return dropCite;')();
let n = 0; const eq = (x, y, m) => { assert.strictEqual(dropCite(x), y, m + ': ' + JSON.stringify(dropCite(x))); n++; };
eq('어쩌라고.\n출처:', '어쩌라고.', '비어 있는 출처 줄');
eq('답이에요.\n\n출처: https://a.com/x , https://b.com\n더 궁금하면요', '답이에요.\n\n더 궁금하면요', '출처 줄과 주소, 마무리 문장은 남김');
eq('- 출처: 위키\n끝', '끝', '글머리 출처 줄');
eq('Source: x\nhttps://a.com', '', '출처만 있는 답');
eq('어쩌라고.\n출', '어쩌라고.', '스트리밍 중 끝에 걸린 글자');
eq('출처를 밝히는 건 중요해요. 출처: 사이트', '출처를 밝히는 건 중요해요. 출처: 사이트', '문장 중간은 그대로');
eq('안녕 ', '안녕 ', '평범한 글은 그대로');
console.log('dropcite: ' + n + ' 통과');
