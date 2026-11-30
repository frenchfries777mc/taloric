'use strict';
// 실행: node test/quiz.test.js   (복습 퀴즈: 정답 비교, 번호 쪼개기, 코드 채점, 문제 확인(근거 문장), 저장 거르기)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const Q = require('../js/quiz.js');

const mk = (a, o) => Object.assign({ q: '문제', a, alt: [], ex: '', t: '', c: 'ok', s: 0 }, o || {});
const quizOf = (qs) => ({ v: 1, id: 'qtest', qs });
// 화면에서 온 대화: 마지막은 사용자의 말
const conv = (quiz, userText) => [{ role: 'user', text: '한국사 퀴즈 내줘' }, { role: 'bot', text: '퀴즈 5개예요.', quiz }, { role: 'user', text: userText }];

// 한국사 퀴즈(스크린샷과 같은 상황)
const hist = () => quizOf([
  mk('세종대왕', { q: '한글을 만든 왕은?', ex: '세종대왕은 1443년 훈민정음을 만들었다.' }),
  mk('이순신', { q: '임진왜란 때 거북선을 이끈 장군은?', ex: '이순신 장군은 임진왜란에서 수군을 이끌었다.' }),
  mk('1919', { q: '3·1 운동이 일어난 해는?', ex: '3·1 운동은 1919년에 일어났다.' }),
  mk('이성계', { q: '조선을 세운 사람은?', ex: '이성계는 1392년 조선을 세웠다.' }),
  mk('상하이', { q: '대한민국 임시정부가 처음 수립된 도시는?', alt: ['Shanghai'], ex: '1919년 4월 상하이에서 대한민국 임시정부가 수립되었다.' })
]);

// ---- 답 비교 ----
const j = (u, a, o) => Q.judge(u, mk(a, o));
ok(j('세종대왕', '세종대왕') === 'yes' && j(' 세종 대왕 ', '세종대왕') === 'yes' && j('세종대왕이에요', '세종대왕') === 'yes' && j('정답은 세종대왕입니다', '세종대왕') === 'yes', '같은 답: 띄어쓰기, 끝맺음, 머리말은 무시');
ok(j('1919년', '1919') === 'yes' && j('1919', '1919') === 'yes' && j('1918년', '1919') === 'no' && j('3번 1919년'.replace(/^3번 /, ''), '1919') === 'yes', '숫자: 단위만 떼고 정확히 같아야 맞다');
ok(j('이순신 장군', '이순신') === 'yes' && j('세종', '세종대왕') === 'yes' && j('이성게', '이성계') === 'no' && j('이성계장군', '이성계') === 'yes', '긴/짧은 꼴, 장군 붙임');
ok(j('이순신', '이성계') === 'no' && j('서울', '상하이') === 'no', '다른 답은 틀림');
ok(j('상하이가 아니라 서울', '상하이') === 'no', '정답 낱말이 들어 있어도 "아니라"가 있으면 틀림(스크린샷 같은 모순을 만들지 않는다)');
ok(j('Shanghai', '상하이', { alt: ['Shanghai'] }) === 'yes' && j('shanghai', '상하이', { alt: ['Shanghai'] }) === 'yes', '다른 표기');
ok(j('', '상하이') === 'blank' && j('   ', '상하이') === 'blank', '빈 답');
ok(j('대한민국임시정부수립', '대한민국 임시정부 수립') === 'yes' && j('프로그래밍', '프로그래밈') === 'yes', '긴 낱말은 한 글자 오타 허용');
ok(j('1', '11') === 'no' && j('11', '1') === 'no', '숫자는 부분 일치로 맞다 하지 않는다');

// ---- 번호 쪼개기 ----
const sp = (t, k) => Q.split(t, k || 5).map;
ok(JSON.stringify(sp('1. 세종대왕, 2. 이순신, 3번 1919년, 4. 이성계')) === JSON.stringify({ 1: '세종대왕', 2: '이순신', 3: '1919년', 4: '이성계' }), '스크린샷 그대로: 한 줄에 쉼표로, "3번"도');
ok(JSON.stringify(sp('1) 세종대왕\n2) 이순신\n5: 상하이')) === JSON.stringify({ 1: '세종대왕', 2: '이순신', 5: '상하이' }), '줄바꿈, 괄호, 콜론');
ok(sp('1번 세종대왕 2번 이순신')[2] === '이순신' && sp('1번 세종대왕 2번 이순신')[1] === '세종대왕', '"번"만 있는 표시');
ok(sp('1. 3.1운동 2. 이순신')[1] === '3.1운동' && sp('1. 3.1운동 2. 이순신')[2] === '이순신', '"3.1운동"의 3.은 번호가 아니다');
ok(Q.split('8. 가나다', 5).count === 0 && Q.split('안녕', 5).count === 0, '범위 밖 번호, 번호 없는 글');

// ---- 채점: 스크린샷 그대로 ----
let r = Q.grade(conv(hist(), '1. 세종대왕, 2. 이순신, 3번 1919년, 4. 이성계'), '1. 세종대왕, 2. 이순신, 3번 1919년, 4. 이성계');
ok(r && /1번 맞아요\./.test(r.text) && /2번 맞아요\./.test(r.text) && /3번 맞아요\./.test(r.text) && /4번 맞아요\./.test(r.text), '1~4 맞음');
ok(/5번은 아직 답을 안 주셨어요\./.test(r.text), '5번은 아직 답을 안 줬다고만 한다');
ok(r.text.indexOf('상하이') < 0 && r.text.indexOf('서울') < 0 && r.text.indexOf('임시정부') < 0, '답하지 않은 5번의 정답과 설명은 나오지 않는다');
ok(!/1943|1443|훈민정음|1392|수군/.test(r.text), '맞은 문제에는 덧붙이는 설명이 없다');
ok(r.quiz.qs[4].s === 0 && r.quiz.qs.slice(0, 4).every((x) => x.s === 1), '상태: 1~4 맞음, 5는 그대로');
ok(hist().qs[0].s === 0 && Q.pending(conv(r.quiz, 'x')).qs[4].s === 0, '원본은 건드리지 않고 복사해서 바꾼다');

// 이어서 5번에 모순되는 답
let m2 = conv(hist(), 'x'); m2[1].quiz = r.quiz;
let r2 = Q.grade(m2.slice(0, 2).concat([{ role: 'user', text: '5번 서울' }]), '5번 서울');
ok(r2 && /5번 아쉬워요\. 정답은 상하이예요\./.test(r2.text), '틀리면 저장된 정답을 알려 준다');
ok(/자료: 1919년 4월 상하이에서 대한민국 임시정부가 수립되었다\./.test(r2.text), '설명은 저장된 근거 문장 그대로');
ok(!/서울.*아니|상하이가 아니/.test(r2.text), '서로 모순되는 말이 없다');
ok(/끝났어요\. 5개 중 4개 맞혔어요\./.test(r2.text) && /다시 볼 것/.test(r2.text) && /5번 .*→ 상하이/.test(r2.text), '끝나면 점수와 틀린 것만 정리');
let r3 = Q.grade([{ role: 'bot', quiz: r2.quiz, text: 'a' }, { role: 'user', text: '6번 서울' }], '1. 세종대왕');
ok(r3 === null, '끝난 퀴즈는 더 채점하지 않는다(일반 채팅으로 간다)');

// 정답을 사용자가 물었을 때만 알려 준다
let rv = Q.grade(conv(hist(), '5번 정답 알려줘'), '5번 정답 알려줘');
ok(rv && /5번 정답은 상하이예요\./.test(rv.text) && rv.quiz.qs[4].s === 3, '"5번 정답 알려줘"');
let rg = Q.grade(conv(hist(), '1. 세종대왕, 2. 모르겠어요'), '1. 세종대왕, 2. 모르겠어요');
ok(rg && /1번 맞아요/.test(rg.text) && /2번 정답은 이순신예요/.test(rg.text) && rg.quiz.qs[1].s === 3 && /3, 4, 5번은 아직 답을 안 주셨어요/.test(rg.text), '"모르겠어요"는 그 문제만 알려 준다');
let ra = Q.grade(conv(hist(), '모르겠어 다 알려줘'), '모르겠어 다 알려줘');
ok(ra && ra.quiz.qs.every((x) => x.s === 3) && /끝났어요/.test(ra.text), '번호 없이 모르겠다면 남은 문제 전부');

// 번호 없이 한 문제만 남았을 때 / 줄 수가 같을 때
const one = quizOf([mk('상하이', { q: '임시정부가 수립된 도시는?', ex: '상하이에서 수립되었다.' })]);
ok(/1번 맞아요/.test(Q.grade(conv(one, '상하이'), '상하이').text) && /1번 아쉬워요/.test(Q.grade(conv(one, '서울'), '서울').text), '문제가 하나 남으면 번호 없이 답만 써도 된다');
ok(Q.grade(conv(one, '이 문제 다시 설명해 줄 수 있어?'), '이 문제 다시 설명해 줄 수 있어?') === null, '질문은 답으로 보지 않는다');
ok(Q.grade(conv(hist(), '고마워요'), '고마워요') === null && Q.grade(conv(hist(), '다음엔 영어 퀴즈 내줘'), '다음엔 영어 퀴즈 내줘') === null, '관련 없는 말은 건드리지 않는다');
const three = quizOf([mk('A'), mk('B'), mk('C')]);
let rl = Q.grade(conv(three, 'a\nb\nx'), 'a\nb\nx');
ok(rl && /1번 맞아요/.test(rl.text) && /2번 맞아요/.test(rl.text) && /3번 아쉬워요/.test(rl.text), '줄 수가 남은 문제 수와 같으면 차례대로');

// 확실하지 않을 때: 한 구절로 말한다
const low = quizOf([mk('상하이', { q: '임시정부 도시는?', c: 'low', ex: '상하이와 충칭에서 활동했다.' })]);
let rlw = Q.grade(conv(low, '충칭'), '충칭');
ok(/정답은 상하이예요\./.test(rlw.text) && /자료에는 「충칭」도 나와서 헷갈릴 수 있어요/.test(rlw.text) && /확실하지는 않아요/.test(rlw.text), '틀린 답도 근거 문장에 나오면/확신이 낮으면 한 구절로 알린다');
ok(!/확실하지/.test(Q.grade(conv(low, '상하이'), '상하이').text), '맞았을 땐 군말 없음');

// 오래된 퀴즈, 파일 첨부 말 등
const old = [{ role: 'bot', text: 'q', quiz: hist() }].concat(Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'bot' : 'user', text: 'x' + i }))).concat([{ role: 'user', text: '1. 세종대왕' }]);
ok(Q.pending(old) === null, '퀴즈가 8말풍선보다 오래됐으면 채점하지 않는다');
ok(Q.pending([{ role: 'user', text: 'a' }]) === null && Q.pending([]) === null && Q.pending(null) === null, '퀴즈 없음');

// ---- 문제 만들기: 근거 문장 확인 ----
const srcs = [
  { title: '대한민국 임시정부', text: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다. 이후 충칭으로 옮겨 활동했다.' },
  { title: '세종대왕', text: '세종대왕은 1443년에 훈민정음을 만들었다.' }
];
const good = { q: '대한민국 임시정부가 처음 수립된 도시는?', a: '상하이', alt: ['Shanghai', '충칭'], src: 1, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' };
const bad = [
  { q: '대한민국 임시정부가 처음 수립된 도시는 상하이일까요?', a: '상하이', alt: [], src: 1, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' },      // 문제에 정답이 들어 있음
  { q: '임시정부가 수립된 도시는?', a: '서울', alt: [], src: 1, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' },              // 정답이 근거 문장에 없음
  { q: '임시정부가 수립된 도시는?', a: '상하이', alt: [], src: 1, quote: '대한민국 임시정부는 1919년 4월 서울에서 수립되었다.' },               // 근거 문장이 자료에 없음(지어냄)
  { q: '한글을 만든 왕은?', a: '세종대왕', alt: [], src: 1, quote: '세종대왕은 1443년에 훈민정음을 만들었다.' },                             // 번호가 다른 자료
  { q: '한국의 수도 인구는 얼마인가요?', a: '1919', alt: [], src: 1, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' },                // 문제와 근거 문장이 따로 놂
  { q: '문제', a: '상하이', alt: [], src: 9, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' },
  null, 'x'
];
let b = Q.build('좋아요! ```json\n' + JSON.stringify([good].concat(bad)) + '\n```', srcs, 5);
ok(b.qs.length === 1 && b.dropped === 8, '확인을 통과한 것만 남는다: ' + b.qs.length + '/' + b.dropped);
ok(b.qs[0].a === '상하이' && b.qs[0].alt.length === 0, '다른 표기는 근거 문장에 있는 것만(Shanghai, 충칭은 근거 문장에 없어서 버린다)');
const withAlt = Q.build(JSON.stringify([Object.assign({}, good, { alt: ['상하이시', '1919년'] , quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' })]), srcs, 5).qs[0];
ok(withAlt.alt.join() === '1919년', '근거 문장에 있는 다른 표기만 남긴다: ' + withAlt.alt.join());
ok(b.qs[0].ex === '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' && b.qs[0].t === '대한민국 임시정부' && b.qs[0].s === 0, '설명은 근거 문장, 제목, 상태');
ok(Q.build('죄송해요', srcs, 5).qs.length === 0 && Q.build('[깨진 json', srcs, 5).qs.length === 0 && Q.build('[]', srcs, 5).qs.length === 0, '모델이 JSON 을 못 주면 문제 없음');
ok(Q.build(JSON.stringify([good, good]), srcs, 5).qs.length === 1, '같은 문제는 한 번만');
ok(b.qs[0].c === 'ok', '제대로 짝이 맞는 문제는 ok');
const natural = Q.build(JSON.stringify([{ q: '조선을 세운 사람은?', a: '이성계', alt: [], src: 1, quote: '이성계는 1392년에 조선을 세웠다.' }, { q: '한글(훈민정음)을 만든 왕은?', a: '세종대왕', alt: [], src: 2, quote: '세종대왕은 1443년에 훈민정음을 만들었다.' }]), [{ title: '조선', text: '이성계는 1392년에 조선을 세웠다.' }, { title: '세종', text: '세종대왕은 1443년에 훈민정음을 만들었다.' }], 5);
ok(natural.qs.length === 2, '자연스러운 한국어 문제(어미가 달라도)는 통과: ' + natural.qs.length);
ok(Q.build(JSON.stringify(Array.from({ length: 7 }, (_, i) => Object.assign({}, good, { q: '대한민국 임시정부가 처음 수립된 도시는 어디일까 ' + i + '?' }))), srcs, 3).qs.length === 3, '요청한 수까지만');
const longQuote = '가'.repeat(60) + '상하이' + '나'.repeat(120);
let bl = Q.build(JSON.stringify([{ q: '가가가 도시는?', a: '상하이', alt: [], src: 1, quote: longQuote }]), [{ title: '가', text: longQuote }], 5);
ok(bl.qs.length === 1 && bl.qs[0].ex.length <= 130 && bl.qs[0].ex.indexOf('상하이') >= 0, '긴 근거 문장은 정답 둘레만 잘라 보여 준다');
ok(Q.build(JSON.stringify([{ q: '수립을 처음 이끈 사람은?', a: '상하이', src: 1, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' }]), srcs, 5).qs[0].c === 'low', '문제와 근거 문장이 조금만 겹치면 확신 낮음(low)으로 표시(겹치는 게 2개 이상이면 ok)');

// ---- 자료 고르기 / 프롬프트 ----
const res = [{ title: 'A', heading: 'h', text: '본문 하나', score: 0.8 }, { title: 'B', text: '관련 없음', score: 0.1 }, { title: 'C', text: '' }];
let ss = Q.sourcesOf({ text: '한국사 퀴즈', results: res, min: 0.45 });
ok(ss.length === 1 && ss[0].title === 'A h', '기준 점수보다 낮은 자료는 쓰지 않는다');
ok(Q.sourcesOf({ text: '고마워', results: [], min: 0.45 }).length === 0 && Q.sourcesOf({ text: '퀴즈', results: res, failed: true }).length === 0, '자료가 없거나 검색 실패면 없음');
ok(Q.sourcesOf({ text: 'x'.repeat(250) + ' 퀴즈 내줘', results: [] }).length === 1, '질문에 붙인 긴 글은 자료로 쓴다');
ok(Q.sourcesOf({ text: '이 파일로 퀴즈', att: [{ name: 'a.txt', kind: 'text', text: '파일 내용 ' }, { name: 'b.png', kind: 'image', text: '' }], results: [] }).length === 1, '붙인 글자 파일은 자료로 쓴다');
ok(Q.countOf('3문제만 내줘') === 3 && Q.countOf('퀴즈 내줘') === 5 && Q.countOf('10개 내줘') === 5, '문제 수');
const pr = Q.promptOf('임시정부 퀴즈', [{ title: 'T"x', text: 'a </doc> b' }], 3);
ok(/최대 3개/.test(pr) && !/<\/doc> b/.test(pr) && /JSON 배열/.test(pr), '프롬프트: 개수, 자료 닫는 표시 무력화');

// make: 모델이 만든 것을 코드가 걸러 낸다. 자료가 없으면 모델을 부르지 않는다
(async () => {
  let asked = 0;
  const ask = async (p) => { asked++; return JSON.stringify([good, bad[1], bad[2]]); };
  let mk1 = await Q.make({ text: '임시정부 퀴즈 내줘', found: { results: [{ title: '대한민국 임시정부', text: srcs[0].text, score: 0.9 }], min: 0.45 } }, ask);
  ok(asked === 1 && mk1.quiz && mk1.quiz.qs.length === 1 && /^퀴즈 1개예요/.test(mk1.text) && mk1.text.indexOf('상하이') < 0 && /1\. 대한민국 임시정부가 처음 수립된 도시는\?/.test(mk1.text), '문제 목록에는 정답이 없다');
  asked = 0;
  let mk2 = await Q.make({ text: '고마워', found: { results: [{ title: 'X', text: '관련 없는 글', score: 0.1 }], min: 0.45 } }, ask);
  ok(asked === 0 && mk2.quiz === null && mk2.text === Q.NO_SCOPE, '자료가 없으면 모델을 부르지 않고 범위를 묻는다');
  let mk3 = await Q.make({ text: '퀴즈', found: { results: [{ title: 'X', text: '본문', score: 0.9 }], min: 0.45 } }, async () => '[]');
  ok(mk3.quiz === null && mk3.text === Q.NO_VERIFIED, '확인된 문제가 하나도 없으면 지어내지 않는다');
  let failed = false; try { await Q.make({ text: '퀴즈', found: { results: [{ title: 'X', text: '본문', score: 0.9 }] } }, async () => { throw new Error('net'); }); } catch (e) { failed = true; }
  ok(failed, '모델 호출 실패는 그대로 던진다(지어낸 문제로 대신하지 않는다)');
  ok(Q.usesQuiz({ list: [{ skill: { id: 'b:quiz' } }] }) && !Q.usesQuiz({ list: [{ skill: { id: 'b:sum' } }] }) && !Q.usesQuiz(null), '복습 퀴즈 스킬만 이 길을 탄다');

  // ---- 저장 거르기 ----
  const c = Q.clean(JSON.parse(JSON.stringify(hist())));
  ok(c && c.qs.length === 5 && c.qs[4].a === '상하이' && c.qs[4].alt[0] === 'Shanghai' && c.qs.every((x) => x.s === 0), '정상이면 그대로');
  ok(Q.clean(null) === null && Q.clean({ qs: [] }) === null && Q.clean({ qs: 'x' }) === null, '쓸 수 없는 값');
  ok(Q.clean({ qs: [mk('a'), { q: '', a: '' }] }) === null, '하나라도 깨졌으면 통째로 버린다(번호가 어긋나지 않게)');
  const dirty = Q.clean({ id: 'x'.repeat(99), qs: [{ q: '<b>문제</b>' + 'a'.repeat(400), a: '정답`', alt: ['x', 5, null], ex: 'e', t: 't', c: 'zzz', s: 99 }].concat(Array.from({ length: 9 }, () => mk('b'))) });
  ok(dirty && dirty.qs.length === 5 && dirty.id.length === 24 && dirty.qs[0].q.length <= 200 && dirty.qs[0].q.indexOf('<') < 0 && dirty.qs[0].a === '정답' && dirty.qs[0].c === 'ok' && dirty.qs[0].s === 0, '길이·태그·값 범위 다듬기, 문제는 5개까지');
  console.log('quiz.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
