'use strict';
// 실행: node test/examples.test.js   (답변 예시: md 읽기, 빈 칸 무시, 자료 사본 일치, 라우터가 예시를 후보로 올리고 번호를 읽는지)
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const sync = require('../tools/examples/sync.js'), EX = require('../js/examples.js'), RT = require('../js/router.js');
const ROOT = path.join(__dirname, '..');
ok(fs.readFileSync(path.join(ROOT, 'js', 'examples-data.js'), 'utf8') === sync.render(), 'js/examples-data.js 가 data/answer-examples.md 와 달라요: node tools/examples/sync.js');
const md = ['# 제목', '', '### 예시 1: 야', '- 입력: `야`', '- 나쁜 답: 이상한 답', '- 원하는 답: 왜 불러?', '- 이유:', '', '### 예시 2: 두 번째', '- 입력: `야` (바로 앞에도 「야」를 보냄)', '- 원하는 답: 두 번 불러도 같아.', '  둘째 줄', '- 이유: 이유', '', '### 예시 3: 빈 답', '- 입력: `di`', '- 원하는 답:', '', '### 예시 4: 빈 입력', '- 입력:', '- 원하는 답: 답', '', '---', '', '## 여기부터', '### 예시 5:', '- 입력:', '- 원하는 답:'].join('\n');
const L = sync.parse(md);
ok(L.length === 2 && L[0].input === '야' && L[0].answer === '왜 불러?', '입력·원하는 답이 있는 예시만, 코드 글자 따옴표는 벗긴다');
ok(L[1].input === '야 (바로 앞에도 「야」를 보냄)' && L[1].answer === '두 번 불러도 같아.\n  둘째 줄', '괄호 설명은 남기고, 여러 줄 답은 이어 붙인다');
ok(sync.parse('').length === 0 && sync.parse(null).length === 0, '빈 파일');
// 예시가 없으면 라우터는 평소와 같다
EX._set([]);
ok(EX.count() === 0 && !RT.candidates('야').includes('example') && EX.answer(1) === '', '예시가 없으면 후보가 아니다');
// 예시가 있으면 후보로 올라가고, 하이쿠에게는 입력만 보여 준다
EX._set(L); global.TaloricExamples = EX;
ok(EX.count() === 2 && EX.answer(2).startsWith('두 번') && EX.answer(3) === '' && EX.answer(0) === '', '번호는 1부터');
const c = RT.candidates('아무 말');
ok(c[0] === 'example', '예시가 먼저 후보');
const pr = RT.prompt('야', c, ['사용자: 야']);
ok(pr.includes('1. 야') && pr.includes('2. 야 (바로 앞에도') && !pr.includes('왜 불러?') && /"n":번호/.test(pr), '프롬프트에 입력 목록만, 번호 안내 있음');
ok(!RT.prompt('야', ['smalltalk'], '').includes('"n":번호'), '예시가 후보 아니면 번호 안내 없음');
ok(RT.pick('{"route":"example","n":2}', c) === 'example', '번호가 맞으면 example');
ok(RT.pick('{"route":"example","n":9}', c) === 'chat' && RT.pick('{"route":"example"}', c) === 'chat' && RT.pick('{"route":"example","n":"x"}', c) === 'chat', '번호가 없거나 없는 번호면 평소 채팅');
ok(RT.pick('{"route":"example","n":1}', ['smalltalk']) === 'chat', '후보가 아니면 평소 채팅');
// route 한 번: 하이쿠 대신 시험용 AI 로
global.window = undefined;
(async () => {
  global.TaloricAgent = { complete: async () => '{"route":"example","n":2}' };
  RT._forget();
  const r = await RT.route('야', [{ role: 'user', text: '야' }, { role: 'user', text: '야' }]);
  ok(r === 'example' && RT.exampleN() === 2 && EX.answer(RT.exampleN()).startsWith('두 번'), 'route 가 example 과 번호를 돌려준다');
  global.TaloricAgent = { complete: async () => '{"route":"chat"}' }; RT._forget();
  ok((await RT.route('di', [{ role: 'user', text: 'di' }])) === 'chat' && RT.exampleN() === 0, '맞는 예시가 없으면 평소 채팅');
  console.log('examples: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
