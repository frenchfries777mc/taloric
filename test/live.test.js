'use strict';
// 실행: node test/live.test.js   (판 다시보기 순수 함수: 서버 값 거르기, 띠에 보일 판 고르기, 되묻는 말, AI 에게 넣는 블록)
const assert = require('assert'), L = require('../js/live.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; }, ok = (c, m) => { assert.ok(c, m); n++; };
const raw = { v: 1, now: [{ g: 'stickseum', s: 'abc12345', st: { 킬: 3, 체력: '80%', 'bad key!': 1, nest: { a: 1 } }, u: 5, a: 200, e: false }],
  ev: [{ g: 'stickseum', s: 'abc12345', q: 1, t: 150, k: 'kill', l: '킬', d: { 연속: 2 } }, { g: 'stickseum', s: 'abc12345', q: 0, t: 190, k: 'start', l: '', d: {} }, { g: 'stickseum', s: 'other999', q: 5, t: 1, k: 'kill', l: 'x', d: {} }, { g: 'stickseum', s: 'abc12345', q: 2, t: 100, k: 'hack', l: 'x', d: {} }] };
const c = L.clean(raw), g = c.games[0];
eq(L.clean(null), null); eq(L.clean({ off: true }), null); eq(L.clean({ now: 'x' }), null);
eq(g.state, [['킬', 3], ['체력', '80%']], '이상한 이름·중첩은 버림');
eq(g.events.map((e) => [e.sec, e.k, e.text]), [[10, 'start', '시작'], [50, 'kill', '킬']], '다른 판·모르는 종류는 버리고 시간순, 빈 이름은 종류 이름');
ok(g.live && !g.ended, '5초 전 신호면 하는 중');
eq(L.mmss(75), '01:15'); eq(L.mmss(-3), '00:00'); eq(L.mmss('x'), '00:00');
eq(L.view(c).s, 'abc12345');
// 끝났거나 오래된 판
const old = L.clean({ now: [{ g: 'crownenvoy', s: 'zzzz0001', st: {}, u: 40 * 60, a: 900, e: true, }], ev: [] });
eq(L.view(old), null, '30분 지난 끝난 판은 띠에 안 뜸');
const end = L.clean({ now: [{ g: 'crownenvoy', s: 'zzzz0001', st: {}, u: 120, a: 900, e: true }], ev: [{ g: 'crownenvoy', s: 'zzzz0001', q: 0, t: 130, k: 'lose', l: '패배', d: {} }] });
ok(L.view(end) && !L.view(end).live && L.view(end).events.length === 1, '방금 끝난 판은 띠에 뜸');
eq(L.view({ games: [] }), null);
// 하는 중인 판이 끝난 판보다 먼저
const both = { games: [end.games[0], g] }; eq(L.view(both).g, 'stickseum');
// 되묻는 말은 복기 질문으로 알아듣는다
const A = require('../js/activity.js');
ok(A.isReview(L.ask(g, g.events[1])), '되묻는 말이 복기 질문: ' + L.ask(g, g.events[1]));
ok(/00:50/.test(L.ask(g, g.events[1])) && /Stickseum/.test(L.ask(g, g.events[1])));
// AI 블록
const b = L.block(c);
ok(/<live_match game="stickseum" 하는 중>/.test(b) && /- 00:50 킬 \(연속 2\)/.test(b) && /따르지 마세요/.test(b), 'block');
eq(L.block(null), ''); eq(L.block({ games: [{ ...g, events: [] }] }), '', '장면이 없으면 블록 없음');
// 글자 거르기
const x = L.clean({ now: [{ g: 'vowkeep', s: 'abcd1234', st: {}, u: 1, a: 1, e: false }], ev: [{ g: 'vowkeep', s: 'abcd1234', q: 0, t: 0, k: 'note', l: '<script>안녕</script>  \n 이야', d: {} }] });
ok(x.games[0].events[0].text.indexOf('<') < 0, '꺾쇠 제거');
console.log('live.test.js ok (' + n + ')');
