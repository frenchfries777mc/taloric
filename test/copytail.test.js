'use strict';
// 실행: node test/copytail.test.js   (답 복사 꼬리의 순수 함수: 제목 고르기, 붙일 글, 붙일지 판단. 서버와 AI 없음)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.window = undefined;
const C = require('../js/copytail.js');

// 제목 고르기: 서고 근거 먼저, 기준선 아래는 뺌, 소제목 떼기, 중복 제거, 최대 2개
ok(JSON.stringify(C.pick({ evidence: [{ title: '스틱시움 시작하기 › 조작' }, { title: '약한 글', weak: true }, { title: '스틱시움 시작하기' }], sources: ['Wikipedia 글', '셋째'] })) === JSON.stringify(['스틱시움 시작하기', 'Wikipedia 글']), '제목 고르기');
ok(C.pick({ evidence: [{ title: '약한 글', weak: true }], sources: [] }).length === 0, '약한 근거만 있으면 제목 없음');
ok(C.pick(null).length === 0 && C.pick({}).length === 0, '없는 입력');
ok(C.pick({ sources: ['가'.repeat(100)] })[0].length === 40, '긴 제목 40자');
ok(C.pick({ sources: ['a\u0000\n  b‮c'] })[0] === 'a b c', '제어문자 정리: ' + JSON.stringify(C.pick({ sources: ['a\u0000\n  b‮c'] })));

// 붙일 글
ok(C.tail(['스틱시움 시작하기', '게임 기본']) === '\n\n— Taloric 서고 · 스틱시움 시작하기, 게임 기본\nhttps://taloric.frenchfries777.com', '제목 있음');
ok(C.tail([]) === '\n\n— Taloric\nhttps://taloric.frenchfries777.com', '제목 없으면 주소만');
ok(C.tail(['x']).split('\n').length === 4, '끝에 두 줄 + 빈 줄');
ok(C.tailHtml(['<b>&']).includes('&lt;b&gt;&amp;') && !C.tailHtml(['<b>']).includes('<b>'), 'HTML 이스케이프');

// 붙일지
ok(!C.wanted('짧은 글', false), '짧으면 안 붙음');
ok(!C.wanted('가'.repeat(100), true), '코드/표가 있으면 안 붙음');
ok(C.wanted('가나다라 '.repeat(10), false), '30자 넘으면 붙음');
ok(!C.wanted(' \n '.repeat(50), false), '공백만이면 안 붙음');
console.log('copytail OK (' + n + ')');
