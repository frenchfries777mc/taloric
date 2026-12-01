'use strict';
// 실행: node test/jokes.test.js   (아재개그 부탁과 사용자가 직접 낸 아재개그를 가른다)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const mem = {}; globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ jokes: [{ id: 'a', q: '왕이 양쪽에 있으면?', a: '우왕좌왕', auto: true }] }) });
const J = require('../js/jokes.js');
const S = require('../js/skills.js');

// 개그를 해 달라는 부탁은 그대로 개그 은행으로 간다
['아재개그 하나 해줘', '아재개그', '아재개그 해줘', '아재개그 좀', '아재개그 한 번 해봐', '아재개그 하나만 더', '재밌는 아재개그 하나 해줄래?', '개그 하나 해줘', '농담 해줘'].forEach((t) => ok(J.isRequest(t), '부탁: ' + t));

// 사용자가 직접 낸 개그는 부탁이 아니다(화면에서 모델로 간다)
['아재개그인데', '아니 아재개그, 루이 16세의 유언', '아니 아재개그 퀴즈를 내가 낼게, 루이 16세의 유언은?', '아재개그 문제야 루이 16세의 유언은?', '이거 아재개그인데 맞춰 봐'].forEach((t) => {
  ok(!J.isRequest(t), '부탁 아님: ' + t);
  ok(J.isOwnRiddle(t), '직접 낸 개그: ' + t);
});
ok(!J.isOwnRiddle('아재개그 하나 해줘') && !J.isOwnRiddle('루이 16세의 유언') && !J.isOwnRiddle('안녕'), '부탁이나 일반 질문은 직접 낸 개그가 아니다');
ok(J.mentions('아재개그인데') && !J.mentions('루이 16세의 유언'), '개그 이야기만 안내 대상');
J.note('안녕').then((x) => ok(x === '', '일반 말에는 안내 없음'));
J.note('아재개그인데').then((x) => { ok(/\[개그 은행\]/.test(x) && /퀴즈 범위를 되묻지/.test(x), '개그 이야기에는 안내만 붙고 판단은 AI'); console.log('jokes.test.js: ' + n + '개 통과'); });

// 직접 낸 퀴즈·개그는 복습 퀴즈 스킬이 자동으로 붙지 않는다. 퀴즈를 내 달라는 말은 그대로 붙는다.
ok(S.plan({}, '아니 아재개그 퀴즈를 내가 낼게, 루이 16세의 유언은?', []) === null, '내가 내는 퀴즈에는 스킬 자동 선택 없음');
ok(S.plan({}, '내일 시험 대비 복습 퀴즈 만들어줘', []).list[0].skill.id === 'b:quiz', '퀴즈를 내 달라는 말은 그대로 복습 퀴즈');
