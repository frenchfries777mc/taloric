'use strict';
// 실행: node test/brand.test.js   (사이트 이름에서 777 이 빠진 글 바로잡기)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const B = require('../js/brand.js');
const eq = (a, b, m) => ok(B.fix(a) === b, m + ': ' + JSON.stringify(B.fix(a)));
eq('frenchfries.com 에서 볼 수 있어요', 'frenchfries777.com 에서 볼 수 있어요', '주소');
eq('taloric.frenchfries.com 에 들어가세요', 'taloric.frenchfries777.com 에 들어가세요', '하위 주소');
eq('Frenchfries 사이트의 위키예요', 'Frenchfries777 사이트의 위키예요', '이름');
eq('FrenchFries.com 이에요', 'FrenchFries777.com 이에요', '대소문자 섞인 주소');
eq('https://www.frenchfries.com/wiki 를 보세요', 'https://www.frenchfries.com/wiki 를 보세요', '경로가 붙은 주소는 그대로(지어낸 경로를 만들지 않음, 링크는 markdown.js 가 막음)');
eq('프렌치프라이즈 사이트에서 찾아요', 'Frenchfries777 사이트에서 찾아요', '한글 사이트 이름');
// 이미 맞는 글, 음식 이야기는 그대로
for (const t of ['Frenchfries777 사이트예요', 'frenchfries777.com 이에요', 'Frenchfries 777 이에요', '감자튀김은 french fries 또는 프렌치프라이라고 해요', '프렌치프라이즈777 사이트', '오늘 저녁은 프렌치프라이 어때요?', '', '짧다']) ok(B.fix(t) === t, '그대로: ' + t);
ok(B.fix(B.fix('frenchfries.com')) === 'frenchfries777.com', '두 번 해도 같다');
ok(/Frenchfries777/.test(B.RULE) && /frenchfries777\.com/.test(B.RULE) && /taloric\.frenchfries777\.com/.test(B.RULE) && /777을 빼거나/.test(B.RULE), 'AI 안내 글');
// 흘러 나오는 글: 조각이 이어 붙는 동안에도 777 이 두 번 붙지 않는다
let raw = '', shown = '';
for (const piece of ['Frenchfries', '777', ' 사이트', '는 frenchfries', '.com', ' 이에요']) { raw += piece; shown = B.fix(raw); }
ok(shown === 'Frenchfries777 사이트는 frenchfries777.com 이에요', '조각으로 와도 한 번만 고친다: ' + shown);
console.log('brand.test.js: ' + n + ' checks passed');
