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

// ---- 신뢰도(AI 호출 없이 점수와 겹침으로) ----
const P1 = '방향키로 캐릭터를 움직이고 스페이스바로 점프해요. 점프는 두 번까지 할 수 있어요. 벽에 닿으면 미끄러져 내려와요.';
const A1 = '방향키로 캐릭터를 움직이고 스페이스바로 점프해요. 점프는 두 번까지 할 수 있어요.';
const hi = E.build({ results: [R({ id: 'wiki/a', rev: 'abcdef1234', text: P1, score: 0.9 })], top: 0.9, min: 0.79, sent: 1 }, { answer: A1 });
ok(hi.cov && hi.cov.n === 2 && hi.cov.w === 0 && E.confidence(hi).level === 'high' && E.confidence(hi).label === '근거 충분', '충분: ' + JSON.stringify(E.confidence(hi)));
const lowScore = E.build({ results: [R({ text: P1, score: 0.8 })], top: 0.8, min: 0.79, sent: 1 }, { answer: A1 });
ok(E.confidence(lowScore).level === 'part' && E.confidence(lowScore).label === '일부 추측' && /0\.79/.test(E.confidence(lowScore).why), '기준선 가까움 → 일부 추측');
const guess = E.build({ results: [R({ text: P1, score: 0.9 })], top: 0.9, min: 0.79, sent: 1 }, { answer: A1 + ' 그리고 이 게임은 2031년에 해외 대회에서 우승을 차지했습니다. 개발자는 서울에 살고 있답니다.' });
ok(guess.cov.n === 4 && guess.cov.w === 2 && E.confidence(guess).level === 'part' && /4개 중 2개/.test(E.confidence(guess).why), '문장 절반이 안 겹침 → 일부 추측: ' + JSON.stringify(guess.cov));
ok(E.confidence(none).level === 'none' && E.confidence(none).label === '모름' && E.confidence(fail).label === '모름', '자료 없음/실패 → 모름');
ok(E.confidence(E.build({ results: [R()], top: 0.9, min: 0.8, sent: 1 }, { declined: true })).label === '모름', '모른다고 답함 → 모름');
ok(E.confidence(E.build({ results: [R({ text: P1, score: 0.95 })], top: 0.95, min: 0.8 }, {})).level === 'high', 'sent 없음(옛 Worker)도 깨지지 않음');
ok(E.confidence(null) === null && E.confidence(E.sanitize({ state: 'ok', min: 0.8, items: [{ title: 'x', score: 0.95 }] })).level === 'high', '옛 저장본(cov 없음)은 점수만으로');
ok(!hi.weak && !guess.weak, '문장별 점검이 꺼져 있으면 weak 를 저장하지 않음');
const chk = E.build({ results: [R({ text: P1, score: 0.9 })], top: 0.9, min: 0.79, sent: 1 }, { answer: A1 + ' 그리고 이 게임은 2031년에 해외 대회에서 우승을 차지했습니다. 개발자는 서울에 살고 있답니다.', check: true });
ok(chk.weak && chk.weak.length === 2 && /2031/.test(chk.weak[0]) && JSON.stringify(E.sanitize(chk).weak) === JSON.stringify(chk.weak), '근거 약한 문장(점검 켬): ' + JSON.stringify(chk.weak));
const unsentOnly = E.build({ results: [R({ text: 'x '.repeat(10) + P1, score: 0.9 }), R({ id: 'wiki/b', text: '이 게임은 2031년에 해외 대회에서 우승을 차지했습니다.', score: 0.88 })], top: 0.9, min: 0.79, sent: 1 }, { answer: '이 게임은 2031년에 해외 대회에서 우승을 차지했습니다. 방향키로 캐릭터를 움직여요.' });
ok(unsentOnly.cov.w >= 1, 'AI에게 전달하지 않은 자료는 근거로 치지 않음');

// ---- 이전 답과 달라요 ----
const mk = (id, rev, extra) => E.build({ results: [R(Object.assign({ id, rev, title: '글 ' + id, text: P1, score: 0.9 }, extra))], top: 0.9, min: 0.79, sent: 1 }, { answer: A1 });
ok(mk('wiki/a', 'abcdef1234').items[0].id === 'wiki/a' && mk('wiki/a', 'abcdef1234').items[0].rev === 'abcdef1234' && !mk('wiki/a', 'zz').items[0].rev && !mk('wiki/a', '<script>').items[0].rev, 'id 와 rev 저장, 이상한 rev 는 버림');
const msgs = [{ role: 'user', text: '점프는 몇 번 해요?' }, { role: 'bot', text: '점프는 한 번이에요. 옛날 내용입니다 그렇게 알고 있어요.', evidence: mk('wiki/a', 'aaaaaaaaaa') }];
const hist = E.history(msgs);
ok(hist.length === 1 && hist[0].q === '점프는 몇 번 해요?' && hist[0].ev.items[0].rev === 'aaaaaaaaaa', 'history');
const NEWA = '점프는 두 번까지 할 수 있어요. 최신 판에서 바뀌었어요 확인했어요.';
let d = E.compare(hist, mk('wiki/a', 'bbbbbbbbbb'), '점프 몇 번이야', NEWA);
ok(d && d.kind === 'changed' && d.title === '글 wiki/a' && /바뀌었어요/.test(E.diffText(d)), '인용한 글의 판이 바뀜: ' + JSON.stringify(d));
ok(E.compare(hist, mk('wiki/a', 'aaaaaaaaaa'), '다른 질문이에요 완전히', NEWA) === null, '판이 같고 질문이 다르면 알리지 않음');
d = E.compare(hist, mk('wiki/z', 'cccccccccc'), '점프는 몇 번 해요', NEWA);
ok(d && d.kind === 'source' && d.prev === '글 wiki/a' && d.url, '같은 질문, 다른 1등 자료: ' + JSON.stringify(d));
ok(E.compare(hist, mk('wiki/z', 'cccccccccc'), '전혀 다른 이야기를 해요 오늘은', NEWA) === null, '다른 질문이면 자료가 달라도 알리지 않음(이어 묻기)');
ok(E.compare(hist, mk('wiki/z', 'cccccccccc'), '점프는 몇 번 해요', msgs[1].text) === null, '답이 거의 같으면 알리지 않음');
const noneHist = E.history([{ role: 'user', text: '점프는 몇 번 해요?' }, { role: 'bot', text: '모르겠어요 자료가 없어요 미안해요', evidence: none }]);
d = E.compare(noneHist, mk('wiki/z', 'cccccccccc'), '점프는 몇 번 해요?', NEWA);
ok(d && d.kind === 'found' && /이전에는 자료를 찾지 못/.test(E.diffText(d)), '이전엔 자료 없음 → 이번엔 찾음');
ok(E.compare([], mk('wiki/a', 'x1x1x1x1'), 'q', NEWA) === null && E.compare(hist, none, '점프는 몇 번 해요', NEWA) === null && E.compare(null, hi, 'q', 'a') === null, '비교할 게 없으면 null');
const withDiff = E.build({ results: [R({ id: 'wiki/a', rev: 'bbbbbbbbbb', text: P1, score: 0.9 })], top: 0.9, min: 0.79, sent: 1 }, { answer: NEWA, q: '점프 몇 번이야', prev: hist });
ok(withDiff.diff && withDiff.diff.kind === 'changed' && JSON.stringify(E.sanitize(withDiff).diff) === JSON.stringify(withDiff.diff), 'build 가 diff 를 붙이고 sanitize 가 보존');
ok(E.sanitize(Object.assign({}, withDiff, { diff: { kind: 'evil', title: 'x' } })).diff === undefined && !E.sanitize(Object.assign({}, withDiff, { diff: { kind: 'source', title: 'x', url: 'javascript:1' } })).diff.url, '이상한 diff 는 버림');

// 설정(localStorage 가 없어도 켜짐)
ok(E.enabled() === true, '기본 켜짐');
const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
E.setEnabled(false); ok(E.enabled() === false && store['taloric.v1.evidence'] === '0', '끄면 저장');
E.setEnabled(true); ok(E.enabled() === true, '다시 켬');
ok(E.confOn() === true && E.diffOn() === true && E.checkOn() === false, '신뢰도와 달라요는 기본 켜짐, 문장 점검은 기본 꺼짐');

ok(E.faceOn() === true, '표정으로 보기는 기본 켜짐');
E.setEnabled(true); store['taloric.v1.evface'] = '0'; ok(E.faceOn() === false, '끌 수 있음(배지 스위치와 따로)'); delete store['taloric.v1.evface'];
const SP = require('../js/sprite.js');
ok(Object.keys(E.FACE).every((k) => SP.FACE_OF[k] === E.FACE[k]) && Object.keys(SP.FACE_OF).length === 3, '근거의 신뢰도 수준과 캐릭터 표정 표가 같음');

console.log('evidence: ' + n + ' ok');
