'use strict';
// 실행: node test/todoist.test.js   (바깥에 접속하지 않는다) Todoist 말 알아보기(js/todoist.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const T = require('../js/todoist.js'), Ops = globalThis.TaloricOps;
ok(T.classify('투두이스트 오늘 할 일') && T.classify('add to Todoist: buy milk') && T.classify('오늘 날씨') === null, 'Todoist 가 나오면 후보');
ok(Ops.classify('투두이스트 할 일').svc === 'todoist', 'ops 에 등록돼 있다');
(async () => {
  let reply = '', posted = [], resp;
  Ops.ai = async () => reply;
  Ops.post = async (p, b) => { posted.push([p, b]); return { s: 200, j: typeof resp === 'function' ? resp(p, b) : resp }; };
  const run = (q, item) => T.flow(q, T.classify(q), item === undefined ? {} : item);
  resp = { items: [{ content: '빨래', due: '오늘', priority: 1, project: '집' }] };
  reply = '{"intent":"list","filter":"today"}'; let r = await run('투두이스트 오늘 할 일');
  eq([r.card.type, posted[0]], ['tdlist', ['todoistread', { filter: 'today' }]], '할 일 보기');
  resp = { status: 'plan', plan_id: 'p1', hash: 'h', content: '치과 예약', due: 'tomorrow 3pm', priority: 2 };
  reply = '{"intent":"add","content":"치과 예약","due":"tomorrow 3pm","priority":2}'; r = await run('투두이스트에 내일 오후 3시 치과 예약 추가해 줘');
  eq([r.card.type, r.card.content, posted[1][0], posted[1][1]], ['tdplan', '치과 예약', 'todoistplan', { content: '치과 예약', due: 'tomorrow 3pm', priority: 2 }], '추가는 확인 카드까지만(바로 만들지 않는다)');
  ok(!posted.some((x) => x[0] === 'todoistrun'), '실행 길은 카드 단추에서만');
  reply = '{"intent":"add","content":""}'; ok(/내용을 말해/.test((await run('투두이스트에 추가해 줘')).lead), '내용이 없으면 되묻는다');
  resp = { status: 'blocked', why: '할 일은 300자까지만 넣어요.' }; reply = '{"intent":"add","content":"x"}'; ok(/300자/.test((await run('투두이스트 추가 x')).lead), '서버가 막으면 이유');
  resp = { error: 'unlinked' }; reply = '{"intent":"list"}'; ok(/연결이 풀려/.test((await run('투두이스트 할 일')).lead), '연결 풀림');
  reply = '{"intent":"none"}'; eq(await run('투두이스트 요금'), null, '질문(완료·삭제 부탁 포함)은 평소 채팅으로');
  reply = '{"intent":"list"}'; eq((await run('투두이스트 할 일', null)).action, 'connect:todoist', '연결 안내');
  console.log('todoist.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
