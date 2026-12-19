'use strict';
// 실행: node test/tone.test.js   (js/agent.js 의 말투 섞임 점검: 한 답 안에 해요체·합쇼체·한다체가 섞였는지. 브라우저 없이)
const fs = require('fs'), assert = require('assert'), path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', 'js', 'agent.js'), 'utf8');
const a = s.indexOf('function toneCount'), b = s.indexOf('var TONE_FIX');
assert.ok(a > 0 && b > a, '말투 점검 함수를 찾지 못함');
const T = new Function(s.slice(a, b) + '; return { toneCount: toneCount, toneMixed: toneMixed, toneMinor: toneMinor };')();
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 오너가 올린 비콘폴 겨울 답: 합쇼체 두 문장과 한다체 세 문장이 섞여 있었다
const bad = '비콘폴의 겨울에는 여러 가지 변화를 볼 수 있습니다. 첫 번째로, 오로라가 보일 수 있습니다. 또한, 고래가 수면으로 떠오를 때는 더 잘 보이고, 오로라와 별똥별은 이전보다 밝아진다. 계절마다 나무 색이 달라지며, 봄에는 꽃나무, 가을에는 단풍, 겨울에는 눈 덮인 나무가 된다. 마을 지붕에도 겨울 눈이 생기고, 화산은 이웃 칸과 자연스럽게 이어진다.';
ok(T.toneMixed(bad) && T.toneCount(bad).hap === 2 && T.toneCount(bad).da === 3, '합쇼체와 한다체가 섞인 답을 잡음: ' + JSON.stringify(T.toneCount(bad)));
ok(!T.toneMixed('겨울에는 눈이 내려요. 나무에 눈이 쌓여요. 정말 예뻐요.'), '해요체만이면 통과');
ok(!T.toneMixed('겨울에는 눈이 내립니다. 나무에 눈이 쌓입니다.'), '합쇼체만이어도 섞인 게 아니니 통과(말투를 바꾸라고 하지 않음)');
ok(!T.toneMixed('겨울에는 눈이 내린다. 나무에 눈이 쌓인다.'), '한다체만이어도 통과');
ok(T.toneMixed('겨울에는 눈이 내려요. 나무에 눈이 쌓인다. 정말 예뻐요.'), '해요체에 한다체 한 문장이 끼어도 잡음');
ok(!T.toneMixed('그는 "나는 간다. 너는 오라." 라고 말해요. 안녕하세요 여러분.'), '따옴표 안은 안 셈');
ok(!T.toneMixed('1. 철을 모아요\n2. 불을 피워요\n출처: 위키 문서입니다.'), '「출처:」 줄은 안 셈');
ok(!T.toneMixed('코드는 `x = 1 한다.` 이에요. 주소는 https://a.com/한다. 이에요.'), '코드와 주소는 안 셈');
ok(!T.toneMixed('짧아요. 네. 좋다.'), '아주 짧은 조각은 안 셈');
ok(!T.toneMixed('') && !T.toneMixed(null), '빈 글');
ok(T.toneMinor(bad) === 2 && T.toneMinor('가나다라마바요. 사아자차카타요.') === 0, '덜 섞인 정도(많은 쪽을 뺀 문장 수)');
console.log('tone: ' + n + ' checks ok');
