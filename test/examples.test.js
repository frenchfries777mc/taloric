'use strict';
// 실행: node test/examples.test.js   (답변 예시: md 읽기(입력·원하는 답만), 빈 칸 무시, 자료 사본 일치, 사용자가 고른 모델이 번호를 고르는 글과 읽기, 실패하면 0)
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const sync = require('../tools/examples/sync.js'), EX = require('../js/examples.js');
const ROOT = path.join(__dirname, '..');
(async () => {
  ok(fs.readFileSync(path.join(ROOT, 'js', 'examples-data.js'), 'utf8') === sync.render(), 'js/examples-data.js 가 data/answer-examples.md 와 달라요: node tools/examples/sync.js');
  const md = ['# 제목', '', '### 예시 1', '- 입력: 야', '- 나쁜 답: 이상한 답', '- 원하는 답: 왜 불러?', '- 이유:', '', '### 예시 2', '- 입력: `야` (바로 앞에도 「야」를 보냄)', '- 원하는 답: 두 번 불러도 같아.', '  둘째 줄', '- 이유: 이유', '- 메모: 무시', '', '### 예시 3', '- 입력: `di`', '- 원하는 답:', '', '### 예시 4', '- 입력:', '- 원하는 답: 답', '', '---', '', '## 여기부터', '### 예시 5', '- 입력:', '- 원하는 답:'].join('\n');
  const L = sync.parse(md);
  ok(L.length === 2 && L[0].input === '야' && L[0].answer === '왜 불러?', '입력·원하는 답이 있는 예시만, 코드 글자 따옴표는 벗긴다');
  ok(L[1].input === '야 (바로 앞에도 「야」를 보냄)' && L[1].answer === '두 번 불러도 같아.\n  둘째 줄', '괄호 설명은 남기고 여러 줄 답은 이어 붙이며, 다른 칸(나쁜 답, 이유, 메모)은 버린다');
  ok(sync.parse('').length === 0 && sync.parse(null).length === 0, '빈 파일');
  EX._set([]); ok(EX.count() === 0 && EX.answer(1) === '' && (await EX.pick('야', '')) === 0, '예시가 없으면 아무 일도 안 하고 0');
  EX._set(L);
  ok(EX.count() === 2 && EX.answer(2).startsWith('두 번') && EX.answer(3) === '' && EX.answer(0) === '', '번호는 1부터');
  const pr = EX.prompt('야', ['사용자: 야', 'AI: 왜']);
  ok(pr.includes('1. 야\n2. 야 (바로 앞에도') && !pr.includes('왜 불러?') && pr.includes('사용자 말: 야') && pr.includes('앞 대화') && pr.includes('{"n":번호}'), '글에 입력 목록만(원하는 답은 안 보임), 앞 대화, 사용자 말, 번호 안내');
  ok(EX.read('{"n":2}') === 2 && EX.read('네, {"n": 1} 입니다') === 1 && EX.read('{"n":0}') === 0 && EX.read('{"n":9}') === 0 && EX.read('2') === 0 && EX.read('죄송합니다') === 0 && EX.read(null) === 0, '번호 읽기: 틀리거나 깨지면 0');
  let seen = ''; EX._hook((p) => { seen = p; return '{"n":2}'; });
  ok((await EX.pick('야', ['사용자: 야'])) === 2 && seen.includes('사용자 말: 야'), '모델이 고른 번호를 돌려준다');
  EX._hook(() => Promise.reject(new Error('fail'))); ok((await EX.pick('야', '')) === 0, '모델이 실패하면 0(다른 모델로 넘기지 않는다)');
  EX._hook(() => { throw new Error('x'); }); ok((await EX.pick('야', '')) === 0, '던져도 0');
  EX._hook(() => '{"n":1}'); ok((await EX.pick('야', '')) === 1, '다시 정상'); EX._hook(null);
  ok((await EX.pick('야', '')) === 0, '주소(knowledgeUrl)가 없으면 0');
  // 인격 칸: 그 인격일 때만 쓰고, 비었거나 공통이면 모든 인격에서 쓴다
  const PL = sync.parse(['### a', '- 인격: Domingo', '- 입력: 야', '- 원하는 답: 뭘 봐', '### b', '- 인격: 공통', '- 입력: di', '- 원하는 답: 응', '### c', '- 입력: x', '- 원하는 답: y', '### d', '- 인격: 시인', '- 입력: q', '- 원하는 답: z', '### e', '- 인격: 농담친구', '- 입력: m', '- 원하는 답: n'].join('\n'));
  ok(PL.map((x) => x.persona).join() === 'domingo,,,miercoles,martes' && sync.personaId('싸가지 없는 놈') === 'domingo' && sync.personaId('Jueves') === 'jueves' && sync.personaId('E') === 'sabado' && sync.personaId('') === '', '인격 칸 읽기(id, 요일, 한글 이름, 공통)');
  EX._set(PL); global.TaloricPersona = { get: () => 'domingo' };
  ok(EX.count() === 3 && EX.list().map((x) => x.input).join() === '야,di,x' && EX.answer(1) === '뭘 봐', '도밍고일 때는 도밍고 예시와 공통 예시만');
  global.TaloricPersona = { get: () => 'miercoles' }; ok(EX.list().map((x) => x.input).join() === 'di,x,q', '시인일 때는 시인 예시와 공통 예시만');
  global.TaloricPersona = { get: () => 'lunes' }; ok(EX.list().map((x) => x.input).join() === 'di,x', '기본일 때는 공통 예시만');
  delete global.TaloricPersona; ok(EX.count() === 2, '인격을 모르면 기본(lunes)으로 본다');
  // 한 입력에 답 여러 개: 원하는 답 줄을 여러 번 적으면 그중 하나가 무작위로
  const ML = sync.parse(['### a', '- 입력: 야', '- 원하는 답: 하나', '- 원하는 답: 둘', '  둘의 둘째 줄', '- 원하는 답:', '- 원하는 답: 셋'].join('\n'));
  ok(ML.length === 1 && ML[0].answer === '하나' && ML[0].answers.join('|') === '하나|둘\n  둘의 둘째 줄|셋', '답 줄 여러 개는 빈 것을 빼고 모두 모은다');
  EX._set(ML); const seenA = new Set(); EX._rnd(() => 0); seenA.add(EX.answer(1)); EX._rnd(() => 0.99); seenA.add(EX.answer(1)); EX._rnd(null);
  ok(seenA.size === 2 && seenA.has('하나') && seenA.has('셋'), '답이 여러 개면 무작위로 하나');
  // 이미 나온 입력은 후보에서 빼고 번호는 그대로, 전부 나왔으면 모델을 부르지 않는다
  EX._set(L); let calls = 0; EX._hook((p) => { calls++; seen = p; return '{"n":1}'; });
  const used = [EX.norm('야')];
  ok(EX.prompt('야', '', used).includes('2. 야 (바로') && !EX.prompt('야', '', used).includes('1. 야\n'), '쓴 입력은 목록에서 빠지고 번호는 그대로');
  ok((await EX.pick('야', '', undefined, used)) === 0, '쓴 입력을 고르면 0');
  calls = 0; ok((await EX.pick('야', '', undefined, [EX.norm('야'), EX.norm('야 (바로 앞에도 「야」를 보냄)')])) === 0 && calls === 0, '전부 나왔으면 모델을 부르지 않는다'); EX._hook(null);
  console.log('examples: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
