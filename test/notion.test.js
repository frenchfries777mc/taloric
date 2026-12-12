'use strict';
// 실행: node test/notion.test.js   (바깥에 접속하지 않는다) Notion 말 알아보기(js/notion.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const N = require('../js/notion.js'), Ops = globalThis.TaloricOps;
const c = (q) => N.classify(q);
eq(c('노션에서 회의록 찾아 줘'), { kind: 'search', q: '회의록' }, '찾기');
eq(c('노션에서 회의 있어?'), { kind: 'search', q: '회의' }, '낱말 속 글자는 건드리지 않는다');
eq(c('노션 회의록 페이지 읽어 줘'), { kind: 'read', q: '회의록' }, '읽기');
eq(c('Notion 주간 보고 열어 줘'), { kind: 'read', q: '주간 보고' }, '영문 이름');
eq(c('노션 회의록 페이지에 「오늘 결정」 추가해 줘'), { kind: 'append', page: '회의록', text: '오늘 결정' }, '덧붙이기');
eq(c('노션 회의록 페이지 끝에 "내일 다시" 적어 줘'), { kind: 'append', page: '회의록', text: '내일 다시' }, '따옴표');
eq(c('노션 회의록 아래에 「12월 계획」 페이지 만들어 줘 「할 일 목록」'), { kind: 'create', parent: '회의록', title: '12월 계획', text: '할 일 목록' }, '새 페이지');
ok(c('노션 회의록 페이지에 추가해 줘').text === '', '내용이 없으면 비워서 되묻는다');
['노션이 뭐야', '노션 어떻게 써', '노션 토큰 만드는 방법', '오늘 날씨', '회의록 찾아 줘', '노션 가격이 어떻게 돼'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('노션에서 회의록 찾아 줘').svc === 'notion', 'ops 에 서비스로 등록돼 있다');
console.log('notion.test: ' + n + ' ok');
