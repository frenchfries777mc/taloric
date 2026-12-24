'use strict';
// 실행: node test/router-metis.test.js   (기능 고르기: Metis 먼저·하이쿠 대체, AI 앞의 글자 규칙. 서버·브라우저 없이 돈다)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const R = require('../js/router.js');
const C = ['image', 'beacon', 'beaconcheck', 'smalltalk', 'calc'];

// 규칙 1: 게임 이름만 말한 말은 AI 를 부르지 않고 평소 대화
['비콘폴', ' 비콘 폴 ', '비콘폴?', '비콘폴은', 'Beaconfall', '비콘폴ㅋㅋ'].forEach((t) => ok(R.rules(t, C).route === 'chat', '이름만: ' + t));
['비콘폴 모드 코드 짜 줘', '비콘폴이 뭐하는 게임이야?', '비콘폴 숲섬'].forEach((t) => ok(!R.rules(t, ['beacon', 'beaconcheck']).route, '이름만이 아님: ' + t));

// 규칙 2: 그림 보여 달라는 말은 그림 만들기·BeaconScript 후보를 뺀다. 그려 달라는 말은 그대로
const a = R.rules('비콘폴 숲섬 그림 보여줘', ['beacon', 'beaconcheck', 'image']);
ok(a.route === 'chat', '보여 줘 → 후보가 다 빠져 평소 대화');
const b = R.rules('비콘폴 숲섬 그림 보여줘', C);
ok(!b.route && b.cands.join() === 'smalltalk,calc', '다른 후보는 남는다: ' + b.cands);
['비콘폴 숲섬 그려 줘', '고양이 그림 그려 줘', '로고 그림 하나 만들어 줘', '비콘폴 숲섬 그림 보여 주고 그려 줘'].forEach((t) => ok(R.rules(t, C).cands.indexOf('image') >= 0, '그리라는 말은 image 유지: ' + t));
ok(R.rules('1234 곱하기 5678은?', C).cands.join() === C.join(), '계산 말은 그대로');

// parse: 읽을 수 없으면 null(하이쿠로 넘어감), 후보에 없는 이름은 chat
ok(R.parse('{"route":"calc"}', C) === 'calc', 'parse 정상');
ok(R.parse('답: {"route":"CALC"} 끝', C) === 'calc', 'parse 앞뒤 글·대문자');
ok(R.parse('{"route":"nuke"}', C) === 'chat', 'parse 후보 밖');
ok(R.parse('chat', C) === 'chat' && R.parse(' "calc".', C) === 'calc' && R.parse('calc', C) === 'calc', 'parse 이름만 말해도 받음');
ok(R.parse('nuke', C) === null && R.parse('calc 이요', C) === null, 'parse 이름만 말했어도 후보 밖·문장이면 null');
ok(R.parse('', C) === null && R.parse('음악이요', C) === null && R.parse('{"x":1}', C) === null && R.parse('{깨짐}', C) === null, 'parse 읽을 수 없음 → null');

(async () => {
  // Metis 가 답하면 하이쿠는 안 부른다
  let pickN = 0, compN = 0, ownN = 0, pickOut = '{"route":"calc"}', pickErr = false, pickSlow = false, pickSeen = '';
  globalThis.TaloricAgent = {
    pick: (p, sig) => { pickN++; pickSeen = p; if (pickErr) return Promise.reject(new Error('x')); if (pickSlow) return new Promise((res, rej) => sig && sig.addEventListener('abort', () => rej(new Error('abort')))); return Promise.resolve(pickOut); },
    complete: () => { compN++; return Promise.resolve('{"route":"image"}'); },
    completeOwn: () => { ownN++; return Promise.resolve('{"route":"calc"}'); }
  };
  let r = await R.ask('1234 곱하기 5678은?', C, '', null);
  ok(r === 'calc' && pickN === 1 && compN === 0, 'Metis 만 부름: ' + r + ' ' + pickN + compN);
  ok(/사용자 말: 1234 곱하기/.test(pickSeen), 'prompt 끝에 사용자 말');
  pickN = compN = 0; pickOut = '';
  r = await R.ask('x', C, '', null); ok(r === 'chat' && pickN === 1 && compN === 0, 'Metis 빈 글 → chat(Haiku 안 부름): ' + r);
  pickN = compN = 0; pickOut = '음악이요';
  r = await R.ask('x', C, '', null); ok(r === 'chat' && compN === 0, 'Metis 읽을 수 없음 → chat(Haiku 안 부름)');
  pickN = compN = 0; pickOut = '{"route":"nuke"}';
  r = await R.ask('x', C, '', null); ok(r === 'chat' && compN === 0, 'Metis 가 후보 밖 이름 → chat(하이쿠 안 부름)');
  pickN = compN = 0; pickErr = true;
  r = await R.ask('x', C, '', null); ok(r === 'chat' && compN === 0, 'Metis 오류 → chat(Haiku 안 부름)');
  pickErr = false; pickN = compN = 0; pickOut = '{"route":"calc"}';
  r = await R.ask('x', Object.keys(R.INFO), '', null); ok(r === 'calc' && pickN === 0 && ownN === 1 && compN === 0, '너무 긴 prompt 는 긴 글용(completeOwn)으로 보냄: ' + r);
  // 9초 넘으면 chat(시간을 줄여 시험하지 못하니 타이머를 바로 돌린다)
  const st = global.setTimeout; global.setTimeout = (f, ms) => st(f, ms === 9000 ? 20 : ms);
  pickN = compN = 0; pickSlow = true;
  r = await R.ask('x', C, '', null); ok(r === 'chat' && pickN === 1 && compN === 0, 'Metis 느림 → chat(Haiku 안 부름): ' + r);
  global.setTimeout = st;
  // 한 번의 호출로 기능과 「자료를 찾아봐야 하는지」를 같이 정한다(AI 를 따로 또 부르지 않는다)
  globalThis.TaloricKnowledge = require('../js/knowledge.js'); globalThis.TaloricPrompts = require('../js/prompts-data.js');
  globalThis.TaloricAgent = { pick: (p) => { pickN++; pickSeen = p; return Promise.resolve(pickOut); }, complete: () => Promise.resolve(''), completeOwn: (p) => { pickN++; pickSeen = p; return Promise.resolve(pickOut); } };
  pickN = 0; pickOut = '{"route":"chat","need":"no"}';
  let x = await R.ask('x', ['smalltalk'], '', null);
  ok(x === 'chat' && pickN === 1 && /"need"/.test(pickSeen) && /자료를 찾아봐야 하는지/.test(pickSeen), '기능 고르기 글에 자료 판정 칸이 들어감');
  ok(R.verdictOf('{"route":"chat","need":"no"}').yes === false && R.verdictOf('{"route":"chat","need":"yes"}').yes === true, 'verdictOf need 읽기');
  const vf = R.verdictOf('{"route":"chat","need":"yes","follow":true,"q":"에베레스트 K2 높이"}');
  ok(vf.follow === true && vf.q === '에베레스트 K2 높이', 'verdictOf 이어 묻기 검색어');
  ok(R.verdictOf('{"route":"chat"}') === null && R.verdictOf('chat') === null && R.verdictOf('') === null && R.verdictOf('{"route":"chat","need":"몰라"}') === null, 'need 칸이 없거나 못 읽으면 null(따로 묻는다)');
  // route() 가 판정을 남기고 takeVerdict 가 한 번만 준다. 후보가 없으면 AI 를 부르지 않으니 판정도 없다.
  R._forget(); pickN = 0; pickOut = '{"route":"chat","need":"no"}';
  globalThis.window = globalThis; globalThis.TaloricMusic = { wanted: () => true };
  const rr = await R.route('노래 추천해줘 지금 바로', [{ role: 'user', text: '노래 추천해줘 지금 바로' }], null, { mode: 'new' });
  const tv = R.takeVerdict('노래 추천해줘 지금 바로');
  ok(rr === 'chat' && pickN === 1 && tv && tv.yes === false, '고른 호출에서 판정까지 받음: ' + rr + ' ' + JSON.stringify(tv));
  ok(R.takeVerdict('노래 추천해줘 지금 바로') === null && R.takeVerdict('다른 말') === null, '한 번 가져가면 없고 다른 말에는 없음');
  R._forget(); pickOut = '{"route":"chat"}';
  await R.route('노래 추천해줘 지금 바로 2', [{ role: 'user', text: '노래 추천해줘 지금 바로 2' }], null, { mode: 'new' });
  ok(R.takeVerdict('노래 추천해줘 지금 바로 2') === null, 'need 칸 없는 답이면 판정 없음(따로 묻는다)');
  delete globalThis.TaloricMusic; globalThis.window = undefined;
  // 둘 다 없으면 chat
  globalThis.TaloricAgent = undefined;
  r = await R.ask('x', C, '', null); ok(r === 'chat', 'AI 없음 → chat');
  console.log('router-metis: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
