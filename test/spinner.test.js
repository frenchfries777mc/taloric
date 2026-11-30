'use strict';
// 실행: node test/spinner.test.js  (답 기다리는 회전 표시: 글자 순서와 watch 동작)
const assert = require('assert');
const S = require('../js/spinner.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(S.FRAMES.join('') === '-\\|/', '글자 순서 - \\ | /');
ok(S.frame(0) === '-' && S.frame(3) === '/' && S.frame(4) === '-' && S.frame(-1) === '/', '돌아가며 반복');
ok(S.MS >= 100 && S.MS <= 150, '간격 100~150ms');

// 가짜 DOM 으로 watch 확인 (MutationObserver 없음 → 처음 한 번만 그림)
const bubble = { a: {}, setAttribute(k, v) { this.a[k] = v; } };
let has = true;
const box = { querySelector: () => (has ? bubble : null), querySelectorAll: () => (has ? [bubble] : []) };
const real = global.setInterval, realClear = global.clearInterval; let cb = null, cleared = false;
global.setInterval = (f) => { cb = f; return 1; }; global.clearInterval = () => { cleared = true; };
S.watch(box, false);
ok(bubble.a['data-spin'] === '-', '첫 글자');
cb(); ok(bubble.a['data-spin'] === '\\', '다음 글자');
has = false; cb(); ok(cleared, '기다리는 말풍선이 없으면 멈춤');
bubble.a = {}; has = true; cb = null;
S.watch(box, true);
ok(bubble.a['data-spin'] === '-' && cb === null, '모션 줄이기: 한 글자로 고정, 타이머 없음');

// 말풍선 옆 캐릭터에도 같은 글자가 같은 박자로 넘어간다
const got = []; global.TaloricSprite = { glyph: (el, f) => got.push(f) };
has = true; bubble.a = {}; cb = null;
S.watch(box, false);
ok(got[0] === '-' && bubble.a['data-spin'] === got[0], '캐릭터에 첫 글자도 같이');
cb(); ok(got[1] === '\\' && bubble.a['data-spin'] === got[1], '캐릭터 글자가 말풍선 글자와 같은 박자');
delete global.TaloricSprite;
global.setInterval = real; global.clearInterval = realClear;
console.log('spinner: ' + n + ' ok');
