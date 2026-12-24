'use strict';
// 실행: node test/kaggle.test.js   (바깥에 접속하지 않는다) Kaggle 말 알아보기(js/kaggle.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const K = require('../js/kaggle.js'), Ops = globalThis.TaloricOps;
const c = (q) => K.rule(q);   // AI 가 안 될 때의 옛 규칙
eq(c('캐글 노트북 목록 보여 줘'), { kind: 'list' }, '목록');
eq(c('Kaggle 내 노트북 뭐 있어?'), { kind: 'list' }, '영문 이름');
eq(c('캐글 lora-train 노트북 상태 알려 줘'), { kind: 'status', slug: 'lora-train' }, '이름을 말한 상태');
eq(c('캐글 학습 어디까지 됐어?'), { kind: 'status', slug: '' }, '이름이 없으면 가장 최근 것');
['캐글이 뭐야', '캐글 키 만드는 방법', '캐글 노트북 어떻게 써', '노트북 목록 보여 줘', '오늘 날씨', '캐글 가격'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('캐글 노트북 목록 보여 줘').svc === 'kaggle', 'ops 에 서비스로 등록돼 있다');
console.log('kaggle.test: ' + n + ' ok');
