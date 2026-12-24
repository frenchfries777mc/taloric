'use strict';
// 실행: node test/refine.test.js   (자료 다듬기 순수 함수: 약한 결과 판정, 다른 표기 읽기, 합치기, 맞는 자료 고르기)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.window = undefined;
const R = require('../js/refine.js');
const D = (t, s, x) => Object.assign({ title: t, heading: '', url: 'https://frenchfries777.com/wiki/#' + t, text: '본문 ' + t, score: s }, x || {});

// weak
ok(R.weak({ results: [], top: null }) === true, '결과 없음은 약함');
ok(R.weak({ results: [D('a', 0.82)], top: 0.82 }) === true, '점수 낮음');
ok(R.weak({ results: [D('a', 0.9)], top: 0.9 }) === false, '점수 높음');
ok(R.weak({ results: [D('a')], top: null }) === false, '점수 모르면 약하지 않음');
ok(!R.weak({ results: [], skipped: true }) && !R.weak({ results: [], failed: true }) && !R.weak(null), '건너뜀·실패·null 은 손대지 않음');

// good: 처음 결과로 충분한가(셋 이상 + 1등 0.84 이상) → 다시 찾기·고르기를 건너뛴다
ok(R.good({ results: [D('a', 0.85), D('b', 0.84), D('c', 0.83)], top: 0.85 }) === true, '셋 이상 + 0.85 는 충분');
ok(R.good({ results: [D('a', 0.84), D('b', 0.8), D('c', 0.8)], top: 0.84 }) === true && R.good({ results: [D('a', 0.839), D('b', 0.8), D('c', 0.8)], top: 0.839 }) === false, '경계 0.84');
ok(R.good({ results: [D('a', 0.9), D('b', 0.8)], top: 0.9 }) === false, '둘뿐이면 충분하지 않음');
ok(R.good({ results: [D('a'), D('b'), D('c')], top: null }) === false && R.good(null) === false && R.good({ failed: true, results: [] }) === false && R.good({ skipped: true, results: [D('a', 0.9), D('b', 0.9), D('c', 0.9)], top: 0.9 }) === false, '점수 모름·실패·건너뜀은 충분하지 않음');
ok(R.weak({ results: [D('a', 0.85), D('b', 0.84), D('c', 0.83)], top: 0.85 }) === false, '0.85 이고 셋 이상이면 약하지 않다(다른 표기 안 찾음)');
ok(R.weak({ results: [D('a', 0.85)], top: 0.85 }) === true, '0.85 라도 하나뿐이면 아직 약하다');

// parseAlts
let a = R.parseAlts('{"q":["Harald","스틱세움 하랄드","하랄드 ","harald","a"]}', '스틱세움 하랄드');
ok(a.length === 2 && a[0] === 'Harald' && a[1] === '하랄드', '같은 말·한 글자·중복(대소문자) 뺌: ' + JSON.stringify(a));
ok(R.parseAlts('설명하자면 {"q":["Bob"]} 입니다', 'x')[0] === 'Bob', '앞뒤 글이 있어도 읽음');
ok(R.parseAlts('깨진 글', 'x').length === 0 && R.parseAlts('', 'x').length === 0 && R.parseAlts('{"q":"a"}', 'x').length === 0, '깨지면 빈 목록');
ok(R.parseAlts('{"q":["a1","b2","c3","d4","e5"]}', 'x').length === 3, '최대 3개');

// merge
const m = R.merge([D('a', 0.8), D('b', 0.7)], [[D('a', 0.8), D('c', 0.9)], null, [D('d', 0.5)]]);
ok(m.map(r => r.title).join() === 'c,a,b,d', '합치고 점수 순, 같은 조각 한 번: ' + m.map(r => r.title));
ok(R.merge(Array.from({ length: 12 }, (_, i) => D('t' + i, i / 20)), []).length === 8, '최대 8개');

// parseChoice / apply
ok(JSON.stringify(R.parseChoice('1, 3', 5)) === '[1,3]', '번호 읽기');
ok(JSON.stringify(R.parseChoice('답: 2번', 5)) === '[2]', '글이 섞여도 읽음');
ok(JSON.stringify(R.parseChoice('0', 5)) === '[]', '0 은 맞는 것 없음');
ok(R.parseChoice('', 5) === null && R.parseChoice('모르겠어요', 5) === null && R.parseChoice('9', 5) === null, '못 읽으면 null');
ok(JSON.stringify(R.parseChoice('1,2,3,4,5', 5)) === '[1,2,3]', '최대 3개');
const L = [D('a', 0.88), D('b', 0.85), D('c', 0.83), D('d', 0.8)];
ok(R.apply(L, [2, 4]).map(r => r.title).join() === 'b,d', '고른 것만');
ok(R.apply(L, null).map(r => r.title).join() === 'a,b,c', '못 읽으면 앞 3개');
ok(R.apply(L, []).length === 0, '하나도 안 맞으면 비움(웹 검색 같은 다음 길로)');
ok(R.apply([D('a', 0.93), D('b', 0.8), D('c', 0.8)], []).length === 1, '1등이 아주 높으면 1등만');
ok(R.apply([], null).length === 0 && R.apply([], []).length === 0, '빈 목록 안전');
ok(/질문: .*하랄드/.test(R.choosePrompt('스틱세움 하랄드', L.map(x => D(x.title, x.score)))) && R.choosePrompt('q', L).split('\n').filter(l => /^\d\. /.test(l)).length === 4, '고르기 글 모양');
// 최신 기준 (가장 최근 것을 묻는 말은 고른 모델이 판단)
ok(/질문: 스틱세움 신캐/.test(R.freshPrompt('스틱세움 신캐 누구 나왔어?', '')) && /앞선 질문: 하랄드/.test(R.freshPrompt('그럼 최신은?', '하랄드')), '최신 판단 글 모양');
ok(R.parseFresh('{"fresh":true,"q":"스틱세움 지금 버전에서 새로 들어온 캐릭터"}').q === '스틱세움 지금 버전에서 새로 들어온 캐릭터', '최신이면 검색어');
ok(/지금 버전에서 새로 추가된 것$/.test(R.parseFresh('{"fresh":true,"q":"스틱세움 신캐"}').sq), '찾는 말에 지금 버전 새것을 붙임');
ok(R.parseFresh('설명 {"fresh":"true","q":"게임 최신 업데이트 추가 캐릭터"} 끝').q.length > 4, '앞뒤 글이 있어도 읽음');
ok(R.parseFresh('{"fresh":false}') === null && R.parseFresh('yes') === null && R.parseFresh('') === null && R.parseFresh('{"fresh":true,"q":"짧"}') === null && R.parseFresh('{"fresh":true}') === null, '아니거나 깨지면 평소처럼(null)');
ok(/가장 최근/.test(R.freshBlock()) && /이전 버전에서 생긴 것은 새것으로 소개하지 마세요/.test(R.freshBlock()), '최신 기준 안내 글');
console.log('refine ok: ' + n);
