'use strict';
// 실행: node test/hf.test.js   (바깥에 접속하지 않는다) 허깅페이스 말 알아보기(js/hf.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const H = require('../js/hf.js'), Ops = globalThis.TaloricOps;
const c = (q) => H.rule(q);   // AI 가 안 될 때의 옛 규칙
eq(c('허깅페이스에서 한국어 요약 모델 찾아 줘'), { kind: 'search', type: 'model', q: '한국어 요약' }, '모델 검색');
eq(c('Hugging Face 데이터셋 중에 감성 분석 있어?'), { kind: 'search', type: 'dataset', q: '감성 분석' }, '데이터셋 검색: ' + JSON.stringify(c('Hugging Face 데이터셋 중에 감성 분석 있어?')));
ok(c('내 허깅페이스 모델 보여 줘').kind === 'mine' && c('허깅페이스에 내가 올린 거 목록 알려줘').kind === 'mine', '내 저장소');
eq(c('허깅페이스에 my-model 이라는 모델 저장소 만들어 줘'), { kind: 'create', type: 'model', name: 'my-model', priv: true }, '만들기: 기본은 비공개');
eq(c('허깅페이스 pub-data 라는 데이터셋 공개로 만들어 줘'), { kind: 'create', type: 'dataset', name: 'pub-data', priv: false }, '공개로 만들겠다고 하면 공개');
ok(c('허깅페이스 저장소 만들어 줘').name === '', '이름이 없으면 비워서 되묻는다');
eq(c('허깅페이스 me/pet-model 공개로 바꿔 줘'), { kind: 'visibility', repo: 'me/pet-model', type: 'model', priv: false }, '공개로 바꾸기');
eq(c('허깅페이스 me/pet-model 비공개로 바꿔 줘').priv, true, '비공개로 바꾸기');
['허깅페이스가 뭐야', '허깅페이스 토큰 만드는 방법', '허깅페이스 모델 찾는 법 알려줘', '오늘 날씨', '모델 찾아 줘', 'Hugging Face 가격이 어떻게 돼'].forEach((q) => ok(c(q) === null, '평소 답으로: ' + q));
ok(Ops.classify('허깅페이스에서 한국어 요약 모델 찾아 줘').svc === 'huggingface', 'ops 에 서비스로 등록돼 있다');
console.log('hf.test: ' + n + ' ok');
