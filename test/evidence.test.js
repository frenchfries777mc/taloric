'use strict';
// 실행: node test/evidence.test.js   (근거 보기의 순수 함수: 만들기, 걸러내기, 문장 겹침, 첫 줄 설명)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.window = undefined;
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
globalThis.TaloricKnowledge = require('../js/knowledge.js');
const E = require('../js/evidence.js');

const R = (o) => Object.assign({ id: 'wiki/stickseum/start', title: '스틱시움 시작하기', url: 'https://frenchfries777.com/wiki/#stickseum/start', category: '게임', heading: '조작', license: '', text: '방향키로 캐릭터를 움직이고 스페이스바로 점프해요.', score: 0.86 }, o);

// 기본 만들기
let ev = E.build({ results: [R(), R({ title: '위키 글', url: 'https://ko.wikipedia.org/wiki/A', category: '', id: 'wp/A', license: 'CC BY-SA 4.0', score: 0.81, text: '위키백과의 전혀 다른 설명입니다 날씨와 계절' })], top: 0.86, min: 0.79, sent: 2, failed: false }, { answer: '방향키로 캐릭터를 움직이고 스페이스바로 점프해요. 그리고 다른 이야기도 해요.' });
ok(ev.state === 'ok' && ev.items.length === 2 && ev.top === 0.86 && ev.min === 0.79 && ev.sent === 2, '정상: ' + JSON.stringify(ev).slice(0, 200));
ok(ev.items[0].rank === 1 && ev.items[0].kind === 'game' && ev.items[1].kind === 'wp' && ev.items[1].license === 'CC BY-SA 4.0', '종류와 라이선스');
ok(ev.items[0].said && ev.items[0].said.length === 1 && /방향키/.test(ev.items[0].said[0]), '답 문장과 자료가 겹침: ' + JSON.stringify(ev.items[0].said));
ok(!ev.items[1].said, '안 겹치는 자료에는 문장이 안 붙음');

// 없음/실패/모른다
const none = E.build({ results: [], top: 0.62, min: 0.79, sent: 0, failed: false }, {});
ok(none.state === 'none' && none.top === 0.62 && E.headline(none).label === '자료 없이 답함' && /0\.62점/.test(E.headline(none).note) && /0\.79점/.test(E.headline(none).note), '기준 미달: ' + E.headline(none).note);
const nov = E.build({ results: [], top: null, min: null, failed: false }, {});
ok(nov.state === 'none' && !/null|NaN/.test(E.headline(nov).note), '옛 Worker(top, min 없음)도 깨지지 않음');
const fail = E.build({ results: [], failed: true }, {});
ok(fail.state === 'failed' && E.headline(fail).label === '자료 없이 답함', '검색 실패');
ok(E.build({ results: [R()], top: 0.9, min: 0.8, sent: 1 }, { declined: true }).state === 'declined', 'AI가 모른다고 함');
ok(E.build(null, {}) === null && E.build({ block: '', sources: [] }, {}) === null, '검색을 안 했으면 null');

// 한도, 전달 안 된 자료
const many = E.build({ results: Array.from({ length: 8 }, (_, i) => R({ title: 't' + i, text: 'x'.repeat(900) })), top: 0.9, min: 0.8, sent: 3 }, {});
ok(many.items.length === 5 && many.items[0].snippet.length === 240 && many.items[2].sent === true && many.items[3].sent === false, '5개까지, 글 240자, 전달 안 된 자료 표시');

// 안전: 이상한 주소와 값
const bad = E.build({ results: [R({ title: 'a\n<b>"x"‮', url: 'javascript:alert(1)', license: '<script>', score: 7, heading: 'h'.repeat(300) }), 'str', null], top: 5, min: -1, sent: 9 }, {});
ok(bad.items.length === 1 && !bad.items[0].url && !bad.items[0].license && bad.items[0].score === null && bad.top === null && bad.min === null && bad.items[0].heading.length === 60 && !/‮/.test(bad.items[0].title), '이상한 값은 버림: ' + JSON.stringify(bad));
ok(bad.sent === 1, 'sent 는 자료 수를 넘지 않음');

// sanitize: 저장된 것 다시 거르기
ok(E.sanitize(null) === null && E.sanitize({ state: 'zzz', items: [] }) === null && E.sanitize({ state: 'ok' }) === null, '모양이 이상하면 null');
const san = E.sanitize({ state: 'ok', top: 0.9, min: 0.8, sent: 1, items: [{ title: 'A', url: 'https://evil.example/x', kind: 'weird', score: 0.9, snippet: '글', said: ['한 문장', 3, '<i>x</i>'] }, { title: 'B', url: 'https://ko.wikipedia.org/wiki/B', kind: 'wp', score: 0.85, snippet: 's' }] });
ok(san.items.length === 2 && !san.items[0].url && san.items[0].kind === 'site' && san.items[1].url && san.items[0].said.length === 2, 'sanitize: ' + JSON.stringify(san.items[0]));
ok(E.sanitize({ state: 'none', items: [{ title: 'x' }] }).state === 'ok' && E.sanitize({ state: 'ok', items: [] }).state === 'none', '상태와 목록이 안 맞으면 고침');
ok(JSON.stringify(E.sanitize(JSON.parse(JSON.stringify(ev)))) === JSON.stringify(ev), '만든 것을 sanitize 해도 그대로');
ok(JSON.stringify(ev).length < 3500, '한 답의 근거 저장 크기: ' + JSON.stringify(ev).length);

// 문장 겹침
const ln = E.link('맞아요! 방향키로 움직여요. 그리고 점프도 해요?', ['방향키로 캐릭터를 움직여요', '전혀 다른 글이에요 날씨가 좋습니다']);
ok(ln[0].length >= 1 && /방향키/.test(ln[0][0]) && ln[1].length === 0, '문장 나누기와 겹침: ' + JSON.stringify(ln));
ok(E.link('', ['abc']).length === 1 && E.link('짧아', ['짧아']).every((x) => x.length === 0), '빈 답이나 아주 짧은 문장은 무시');
ok(E.sentences('**굵게** 시작해요.\n- 하나요\n1. 둘이요').length === 3 && !/[*]/.test(E.sentences('**굵게** 시작해요.')[0]), '마크다운 기호 제거');

// 설정(localStorage 가 없어도 켜짐)
ok(E.enabled() === true, '기본 켜짐');
const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
E.setEnabled(false); ok(E.enabled() === false && store['taloric.v1.evidence'] === '0', '끄면 저장');
E.setEnabled(true); ok(E.enabled() === true, '다시 켬');

console.log('evidence: ' + n + ' ok');
