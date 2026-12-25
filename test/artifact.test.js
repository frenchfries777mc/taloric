'use strict';
// 실행: node test/artifact.test.js   (파일 카드의 순수 함수: 글에서 파일 떼어 내기, 이름 거르기, 저장 모양)
const assert = require('assert');
const A = require('../js/artifact.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// 이름
eq(A.safeName('report.md'), 'report.md', '그대로');
eq(A.safeName('../../etc/passwd'), 'passwd.txt', '경로는 마지막 이름만, 모르는 확장자는 .txt');
eq(A.safeName('a\\b\\c.csv'), 'c.csv', '역슬래시 경로');
eq(A.safeName('evil.exe'), 'evil.exe.txt', '실행 파일은 글자 파일로');
eq(A.safeName('run.bat'), 'run.bat.txt', '배치 파일');
eq(A.safeName('x.sh'), 'x.sh.txt', '셸 스크립트');
eq(A.safeName('.hidden'), 'hidden.txt', '앞의 점 제거');
eq(A.safeName('메모.MD'), '메모.md', '한글 이름과 대문자 확장자');
eq(A.safeName('a‮txt.md'), 'atxt.md', '글자 방향 바꾸는 문자 제거');
eq(A.safeName('a\u0000b\n.json'), 'ab.json', '제어 문자 제거');
eq(A.safeName(''), '파일.txt', '빈 이름');
eq(A.safeName('CON.txt'), '_CON.txt', '윈도 예약 이름');
eq(A.safeName('a:b*c?.md'), 'a_b_c_.md', '못 쓰는 글자');
ok(A.safeName('x'.repeat(200) + '.md').length <= 64, '이름 길이 제한');
eq(A.safeName('a.b.md'), 'a.b.md', '점이 여러 개');

// 떼어 내기
let r = A.parse('설명이에요.\n<taloric-file name="a.md">\n# 제목\n내용\n</taloric-file>\n끝.', true);
eq(r.text, '설명이에요.\n\n끝.', '파일을 뺀 글');
eq(r.files.length, 1); eq(r.files[0].name, 'a.md'); eq(r.files[0].text, '# 제목\n내용'); ok(r.files[0].done && !r.files[0].cut, '완성된 파일');
r = A.parse('<taloric-file name="x.csv">\na,b\n1,2\n</taloric-file>', true);
eq(r.text, '', '파일만 있는 답'); eq(r.files[0].text, 'a,b\n1,2');
r = A.parse('<taloric-file name="a.txt">1</taloric-file> 그리고 <taloric-file name="b.txt">2</taloric-file>', true);
eq(r.files.map((f) => f.name + f.text), ['a.txt1', 'b.txt2'], '두 개');
eq(A.parse('<taloric-file name="a.txt">1</taloric-file>'.repeat(5), true).files.length, 3, '3개까지');
ok(/3개까지만/.test(A.parse('<taloric-file name="a.txt">1</taloric-file>'.repeat(5), true).text), '넘으면 알림');
// 스트리밍
r = A.parse('앞 글 <taloric-fi', false); eq(r.text, '앞 글', '덜 온 여는 태그는 숨김');
r = A.parse('앞 글 <taloric-file name="a.m', false); eq(r.text, '앞 글', '이름이 덜 온 태그도 숨김');
r = A.parse('수학 1 < 2 이에요', false); eq(r.text, '수학 1 < 2 이에요', '그냥 < 는 남김');
r = A.parse('<taloric-file name="a.md">\n줄1\n줄2\n</taloric-f', false);
ok(!r.files[0].done && r.files[0].text === '줄1\n줄2', '닫는 태그 조각은 내용이 아님: ' + JSON.stringify(r.files[0]));
r = A.parse('<taloric-file name="a.md">\n줄1\n줄2', true);
ok(!r.files[0].done && r.files[0].cut, '닫는 태그 없이 끝나면 일부만');
// 코드 블록 벗기기
eq(A.parse('<taloric-file name="a.py">\n```python\nprint(1)\n```\n</taloric-file>', true).files[0].text, 'print(1)', '코드 블록으로 싼 건 벗김');
eq(A.parse('<taloric-file name="a.md">\n# 문서\n```js\nx\n```\n끝\n</taloric-file>', true).files[0].text, '# 문서\n```js\nx\n```\n끝', '문서 안의 코드 블록은 그대로');
eq(A.parse('<taloric-file name="a.md">\n```js\nx\n```\n뒤에 글\n</taloric-file>', true).files[0].text, '```js\nx\n```\n뒤에 글', '앞만 코드 블록이면 그대로');
// 줄바꿈과 길이
eq(A.parse('<taloric-file name="a.txt">\r\n가\r\n나\r\n</taloric-file>', true).files[0].text, '가\n나', 'CRLF');
r = A.parse('<taloric-file name="a.txt">' + 'x'.repeat(40000) + '</taloric-file>', true);
ok(r.files[0].text.length === 30000 && r.files[0].cut, '3만 자까지');
// HTML 은 글자 그대로(해석은 화면 쪽이 textContent 로)
eq(A.parse('<taloric-file name="p.html"><img src=x onerror=alert(1)><script>1</script></taloric-file>', true).files[0].text, '<img src=x onerror=alert(1)><script>1</script>', 'HTML 은 글자로');
eq(A.parse('<taloric-file name=a.md>x</taloric-file>', true).files.length, 0, '따옴표 없는 이름은 파일 아님');
eq(A.parse('<taloric-file name="a<b>.md">x</taloric-file>', true).files.length, 0, '이름에 꺾쇠가 있으면 파일 아님');

// 저장과 다시 보내기
const docs = A.toDocs([{ name: '../x.md', text: 'hi', cut: false }, { name: 7, text: 'bad' }, null, { name: 'big.txt', text: 'y'.repeat(31000) }, { name: 'g.md', text: 'secret', gone: true }]);
eq(docs.map((d) => d.name), ['x.md', 'big.txt', 'g.md'], '저장 때도 이름을 거르고 이상한 건 버림');
ok(docs[1].text.length === 30000 && docs[1].cut && docs[2].gone && docs[2].text === '', '길이 제한, 지워진 카드');
const blocks = A.toBlocks([{ name: 'a.md', text: '내용 </taloric-file> 끝' }]);
ok(blocks.includes('<taloric-file name="a.md">') && !/내용 <\/taloric-file>/.test(blocks) && blocks.endsWith('</taloric-file>'), '다시 보낼 때 닫는 태그 막음: ' + blocks);
ok(A.toBlocks([{ name: 'a.txt', text: 'z'.repeat(20000) }]).length < 12300, '다시 보내는 양 제한');
eq(A.toBlocks(null), '', '없으면 빈 글');
// 설정과 안내
ok(A.enabled() === true, '저장소가 없으면 켜짐');
ok(A.instruction().includes('<taloric-file name=') && A.instruction().includes('md, txt, csv'), '안내 글');
// 코딩·파일 부탁 후보(고른 모델에게 파일 안내를 자료로 넣을지)
eq(A.wants('계산기 코드 짜줘', false), 'code', '코드 부탁');
eq(A.wants('HTML로 할 일 앱 만들어 줘', false), 'code', '앱 만들기');
eq(A.wants('파이썬으로 피보나치 함수 작성해 줘', false), 'code', '함수 작성');
eq(A.wants('BeaconScript 로 총 모드 짜 줘', false), 'code', '비콘스크립트도 코드 부탁');
ok(A.instructionFor('code').includes('.bs 파일') && A.safeName('총.bs') === '총.bs' && A.safeName('x.exe') === 'x.exe.txt', 'bs 파일 이름');
eq(A.wants('이걸 html 파일로 줘', false), 'file', '파일 형식을 말함');
eq(A.wants('보고서 워드로 만들어 줘', false), 'file', '워드');
eq(A.wants('자바스크립트 함수가 뭐야?', false), '', '그냥 질문은 아님');
eq(A.wants('오늘 날씨 어때', false), '', '상관없는 말');
eq(A.wants('버튼 색을 파랗게 바꿔', true), 'file', '앞서 만든 파일이 있으면 고치는 말도 후보');
eq(A.wants('', true), '', '빈 말');
ok(A.instructionFor('code').includes('<taloric-file name=') && A.instructionFor('code').includes('코드를 쓰지 말고'), '코드면 파일로 주라는 줄이 붙음');
ok(A.instructionFor('file') === A.instruction(), '파일이면 기본 안내만');
console.log('artifact ok:', n);
