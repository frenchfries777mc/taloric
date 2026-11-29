'use strict';
// 실행: node test/local-model.test.js   (브라우저 없이 순수 함수만 시험한다)
const assert = require('assert');
const L = require('../js/local-model.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(L.stripThink('<think>생각</think>\n답') === '답', '닫힌 생각 지우기');
ok(L.stripThink('<think>아직 생각 중') === '', '열린 생각은 보이지 않는다');
ok(L.stripThink('안녕<think>x</think>하세요') === '안녕하세요', '중간 생각 지우기');

const m = L.buildMessages([
  { role: 'user', content: 'a'.repeat(2000) },
  { role: 'assistant', content: [{ type: 'text', text: '답1' }, { type: 'tool_use', id: '1', name: 'x', input: {} }] },
  { role: 'user', content: [{ type: 'image', source: {} }, { type: 'text', text: '질문' }] }
]);
ok(m[0].role === 'system' && m[0].content === L.SYSTEM, '시스템 안내가 맨 앞');
ok(m[1].content.length === 700, '오래된 말은 700자로 줄인다');
ok(m[2].content === '답1', '도구 블록은 버린다');
ok(/질문\n\/no_think$/.test(m[3].content) && /사진/.test(m[3].content), '마지막 말에 no_think, 사진은 안내 글로');
ok(L.buildMessages([{ role: 'assistant', content: 'x' }, { role: 'user', content: 'q' }]).length === 2, 'user 로 시작');

const ALL = ['Qwen3-4B-q4f16_1-MLC', 'Qwen3-1.7B-q4f16_1-MLC', 'Qwen3-1.7B-q4f32_1-MLC', 'Qwen3-4B-q4f32_1-MLC'];
ok(L.pickModelId({ memGB: 8, f16: true }, ALL) === 'Qwen3-4B-q4f16_1-MLC', '힘 있는 기기는 4B');
ok(L.pickModelId({ mobile: true, f16: true }, ALL) === 'Qwen3-1.7B-q4f16_1-MLC', '폰은 1.7B');
ok(L.pickModelId({ memGB: 4, f16: true }, ALL) === 'Qwen3-1.7B-q4f16_1-MLC', '메모리 4GB 이하는 1.7B');
ok(L.pickModelId({ f16: false }, ALL) === 'Qwen3-4B-q4f32_1-MLC', 'shader-f16 없으면 q4f32');
ok(L.pickModelId({}, ['x']) === null, '맞는 모델이 없으면 null');
ok(L.pickModelId({}, ALL, 'custom') === 'custom', 'config 의 id 가 우선');

ok(L.cleanQuery('"영화 추천 게임"\n설명', 'q') === '영화 추천 게임', '첫 줄만');
ok(L.cleanQuery('검색어: 로또 번호', 'q') === '로또 번호', '머리말 제거');
ok(L.cleanQuery('', '원래') === '원래' && L.cleanQuery('a'.repeat(200), '원래') === '원래', '이상하면 원래 질문');
console.log('local-model 시험 ' + n + '개 통과');
