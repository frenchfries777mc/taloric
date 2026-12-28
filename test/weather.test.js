'use strict';
// 실행: node test/weather.test.js   (바깥에 접속하지 않는다) 날씨 말 알아보기(js/weather.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const W = require('../js/weather.js'), Ops = globalThis.TaloricOps;
const c = (q) => W.rule(q);   // AI 가 안 될 때의 옛 규칙
eq(c('서울 날씨 어때'), { kind: 'weather', place: '서울' }, '서울');
eq(c('웹에서 검색해서 오늘 서울 날씨 알려줘'), { kind: 'weather', place: '서울' }, '검색 말투가 낀 말도 서울');
eq(c('인터넷 검색 부산 미세먼지'), { kind: 'weather', place: '부산' }, '인터넷 검색 부산');
eq(c('오늘 부산 미세먼지 알려 줘'), { kind: 'weather', place: '부산' }, '미세먼지');
eq(c('강남구 날씨?'), { kind: 'weather', place: '강남구' }, '구 이름');
ok(c('날씨 어때').place === '', '지역이 없으면 비워서 되묻는다');
['내일 서울 날씨', '날씨 api 키 발급 방법', '미세먼지가 왜 생겨', '이번 주 날씨', '안녕'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('서울 날씨 어때').svc === 'weather', 'ops 에 서비스로 등록돼 있다');
console.log('weather.test: ' + n + ' ok');
