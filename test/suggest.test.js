'use strict';
// 실행: node test/suggest.test.js   (Playwright 크롬 필요. 서버는 가짜) 서고 자동완성 화면 쪽 순수 함수: 글 합치기, 목록을 띄울 입력
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const S = require('../js/suggest.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
ok(S.pickText({ group: '비콘폴(Beaconfall)', label: '6. 몬스터' }) === '비콘폴(Beaconfall) 몬스터', '순서 번호는 뗀다');
ok(S.pickText({ group: '이순신', label: '' }) === '이순신', '묶음만');
ok(S.merge('비콘', '비콘', '비콘폴 몬스터') === '비콘폴 몬스터 ', '통째로 바꾼다');
ok(S.merge('이거 몬스', '몬스', '비콘폴 몬스터') === '이거 비콘폴 몬스터 ', '끝말만 바꾼다');
ok(S.merge('다른 글', '없는말', '이순신') === '이순신 ', '못 찾으면 통째로');
ok(S.show('비콘') && !S.show('비') && !S.show('/스킬') && !S.show('가\n나') && !S.show('가'.repeat(61)), '목록을 띄울 입력');

console.log('suggest client: ' + n + ' 통과');
