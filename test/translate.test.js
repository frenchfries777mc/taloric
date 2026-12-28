'use strict';
// 실행: node test/translate.test.js   (바깥에 접속하지 않는다) 번역 말 알아보기(js/translate.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const T = require('../js/translate.js'), Ops = globalThis.TaloricOps;
const c = (q) => T.rule(q);   // AI 가 안 될 때의 옛 규칙
eq(c('영어로 번역해 줘 「안녕하세요」'), { kind: 'translate', engine: '', target: 'en', text: '안녕하세요' }, '따옴표');
eq(c('파파고로 일본어 번역: 오늘 날씨 좋다'), { kind: 'translate', engine: 'papago', target: 'ja', text: '오늘 날씨 좋다' }, '엔진과 콜론');
eq(c('한국어로 번역해 줘\n```\nHello world\n```'), { kind: 'translate', engine: '', target: 'ko', text: 'Hello world' }, '코드 블록');
eq(c('번체로 번역해 줘 「안녕」').target, 'zh-TW', '번체');
ok(c('번역해 줘 「안녕」').target === '', '언어가 없으면 비워서 되묻는다');
ok(c('영어로 번역해 줘').text === '', '글이 없으면 비워서 되묻는다');
['번역 api 키 발급 방법', '딥엘 가격이 어떻게 돼', '번역이 뭐야', '오늘 날씨'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('영어로 번역해 줘 「안녕」').svc === 'deepl', 'ops 에 서비스로 등록돼 있다');
console.log('translate.test: ' + n + ' ok');
