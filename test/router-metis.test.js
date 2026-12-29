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
// 규칙 3(2026-12-25): 날씨·시세는 웹 검색·위키로 새지 않고 바로 ops, 이름을 말한 연결 서비스는 웹·서버 브라우저 후보를 뺀다
globalThis.TaloricOps = { classify: (t) => (/날씨/.test(t) ? { svc: 'weather', kind: 'weather' } : /비트코인|환율/.test(t) ? { svc: 'market', kind: 'market' } : /노션/.test(t) ? { svc: 'notion', kind: 'ask' } : null) };
ok(R.rules('오늘 서울 날씨 어때?', ['ops', 'web', 'wiki']).route === 'ops', '날씨는 바로 ops');
ok(R.rules('지금 비트코인 시세랑 달러 환율', ['ops', 'web', 'asof']).route === 'ops', '시세는 바로 ops');
ok(R.rules('노션에서 레시피 페이지 찾아줘', ['ops', 'webact', 'web']).route === 'ops', '연결 서비스만 남으면 바로 ops');
{ const x = R.rules('노션 페이지 스팀 세일 뜨면 알려 줘', ['follow', 'ops', 'webact', 'web']); ok(!x.route && x.cands.join() === 'follow,ops', '다른 기능 후보가 있으면 웹만 빼고 AI 가 고른다'); }
{ const x = R.rules('비트코인 그림 그려 줘', ['image', 'ops', 'web']); ok(!x.route && x.cands.join() === 'image,ops', '시세 말이라도 다른 기능 후보가 있으면 고르기'); }
ok(R.rules('그냥 궁금한 말', ['web', 'wiki']).cands.join() === 'web,wiki', 'ops 후보가 없으면 그대로');
ok(R.rules('오늘 뉴스', ['ops', 'web']).cands.join() === 'ops,web', 'ops 분류가 없으면(서비스 이름 없음) 그대로');
delete globalThis.TaloricOps;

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
  // 둘 다 없으면 chat
  globalThis.TaloricAgent = undefined;
  r = await R.ask('x', C, '', null); ok(r === 'chat', 'AI 없음 → chat');
  // 플레이어 조회 후보는 앞 대화 없이 먼저 한 번 보고, 기능으로 읽히면 앞 대화를 붙인 두 번째 호출은 하지 않는다(앞 대화가 붙으면 작은 모델이 평소 대화로 끌려간다)
  { globalThis.TaloricAgent = { pick: (p) => { pickN++; return Promise.resolve(/앞 대화/.test(p) ? '{"route":"chat"}' : '{"route":"ffplayer"}'); }, complete: () => Promise.resolve(''), completeOwn: () => Promise.resolve('') };
    pickN = 0; let rr = await R.ask('Frenchfries777에서 제일 못하는 사람', ['ffplayer'], ['사용자: 세움아레나에서 마스터리 제일 높은 사람', 'AI: 1위예요'], null);
    ok(rr === 'ffplayer' && pickN === 1, '앞 대화 없이 먼저 보고 조회로 읽히면 한 번으로 끝: ' + rr + pickN);
    globalThis.TaloricAgent = { pick: (p) => { pickN++; return Promise.resolve(/앞 대화/.test(p) ? '{"route":"ffplayer"}' : '{"route":"chat"}'); }, complete: () => Promise.resolve(''), completeOwn: () => Promise.resolve('') };
    pickN = 0; rr = await R.ask('그 사람 레벨은?', ['ffplayer'], ['사용자: 다혜 숙련도 어때', 'AI: 다혜 님의 숙련도예요'], null);
    ok(rr === 'ffplayer' && pickN === 2, '앞 대화 없이는 chat 이어도 앞 대화를 붙여 다시 본다: ' + rr + pickN);
    pickN = 0; rr = await R.ask('1234 곱하기 5678은?', C, ['사용자: 안녕', 'AI: 네'], null); ok(pickN === 1, 'ffplayer 후보가 없으면 예전처럼 한 번');
  }
  console.log('router-metis: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
