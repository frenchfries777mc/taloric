'use strict';
// 실행: node test/twitch.test.js   (바깥에 접속하지 않는다) Twitch 말 알아보기(js/twitch.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const T = require('../js/twitch.js'), Ops = globalThis.TaloricOps;
ok(T.classify('트위치 팔로우 중 방송 중인 사람') && T.classify('who is live on Twitch') && T.classify('오늘 날씨') === null, 'Twitch 가 나오면 후보');
ok(Ops.classify('트위치 방송').svc === 'twitch', 'ops 에 등록돼 있다');
(async () => {
  let reply = '';
  Ops.ai = async () => reply;
  Ops.post = async () => ({ s: 200, j: { items: [{ name: 'S', game: 'G', title: 't', viewers: 3 }] } });
  const run = (q, item) => T.flow(q, T.classify(q), item === undefined ? {} : item);
  reply = '{"intent":"live"}'; let r = await run('트위치 누가 방송해');
  eq([r.card.type, r.card.items.length], ['twlive', 1], '방송 중 카드');
  reply = '{"intent":"none"}'; eq(await run('트위치 가입 방법'), null, '질문은 평소 채팅으로');
  reply = '{"intent":"live"}'; eq((await run('트위치 누가 방송해', null)).action, 'connect:twitch', '연결 안내');
  Ops.post = async () => ({ s: 200, j: { items: [] } }); ok(/방송 중인 팔로우 채널이 없어요/.test((await run('트위치 누가 방송해')).lead), '아무도 없을 때');
  Ops.post = async () => ({ s: 200, j: { error: 'denied' } }); ok(/권한이 모자라요/.test((await run('트위치 누가 방송해')).lead), '권한 부족');
  console.log('twitch.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
