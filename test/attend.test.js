'use strict';
// 실행: node test/attend.test.js   (출석 보상 순수 함수: 한국 시간 날짜, 서버 값 해석, 알림 문구)
const assert = require('assert'), A = require('../js/attend.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
eq(A.kstDay(Date.parse('2026-12-01T14:59:59Z')), '2026-12-01', '23:59:59 KST');
eq(A.kstDay(Date.parse('2026-12-01T15:00:00Z')), '2026-12-02', '자정 KST 부터 다음 날');
eq(A.parse([{ coins: 130, got: 10, streak: 3 }]), { coins: 130, got: 10, streak: 3 });
eq(A.parse({ coins: 5, got: 0, streak: 1 }), { coins: 5, got: 0, streak: 1 });
eq(A.parse(null), null); eq(A.parse([]), null);
eq(A.parse([{ coins: -5, got: 'x', streak: 1e9 }]), { coins: 0, got: 0, streak: 0 }, '이상한 값은 0');
eq(A.toastText({ coins: 10, got: 10, streak: 1 }), '오늘 출석 +10 허브코인');
eq(A.toastText({ coins: 40, got: 10, streak: 3 }), '오늘 출석 +10 허브코인 · 연속 3일째');
eq(A.toastText({ coins: 90, got: 25, streak: 7 }), '연속 7일째 출석 보너스 +25 허브코인');
eq(A.toastText({ coins: 90, got: 25, streak: 14 }), '연속 14일째 출석 보너스 +25 허브코인');
eq(A.toastText({ coins: 90, got: 0, streak: 4 }), '', '이미 받은 날은 알림 없음');
eq(A.sideText({ coins: 120, got: 0, streak: 4 }), '코인 120 · 연속 4일');
eq(A.sideText(null), '');
console.log('attend: ' + n + '개 통과');
