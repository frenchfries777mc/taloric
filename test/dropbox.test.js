'use strict';
// 실행: node test/dropbox.test.js   (바깥에 접속하지 않는다) Dropbox 말 알아보기(js/dropbox.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const D = require('../js/dropbox.js'), Ops = globalThis.TaloricOps;
const c = (q) => D.classify(q);
eq(c('드롭박스 폴더 보여 줘'), { kind: 'list', path: '/' }, '처음 폴더');
eq(c('드롭박스 /메모 폴더 보여 줘'), { kind: 'list', path: '/메모' }, '폴더 지정');
eq(c('Dropbox에 뭐 있어?'), { kind: 'list', path: '/' }, '영문 이름');
eq(c('드롭박스에 /메모/notes.txt 로 올려 줘 「오늘 할 일: 빨래」'), { kind: 'upload', path: '/메모/notes.txt', text: '오늘 할 일: 빨래' }, '올리기');
eq(c('드롭박스에 todo.md 올려 줘\n```\n# 할 일\n- 빨래\n```'), { kind: 'upload', path: 'todo.md', text: '# 할 일\n- 빨래' }, '코드 블록');
eq(c("드롭박스에 README.text파일 넣어줘, 내용은 '그냥 테스트 용'"), { kind: 'upload', path: 'README.text', text: '그냥 테스트 용' }, '이름 뒤에 파일이 붙고 작은따옴표 내용(실제 대화)');
ok(c('드롭박스에 올려 줘 「내용」').path === '', '파일 이름이 없으면 비워서 되묻는다');
ok(c('드롭박스에 a.txt 올려 줘').text === '', '내용이 없으면 비워서 되묻는다');
['드롭박스가 뭐야', '드롭박스 토큰 만드는 방법', '드롭박스 어떻게 써', '오늘 날씨', '/메모 폴더 보여 줘', '드롭박스 가격'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('드롭박스 폴더 보여 줘').svc === 'dropbox', 'ops 에 서비스로 등록돼 있다');
console.log('dropbox.test: ' + n + ' ok');
