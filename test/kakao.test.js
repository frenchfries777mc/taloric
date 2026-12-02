'use strict';
// 실행: node test/kakao.test.js   (바깥에 접속하지 않는다) 카카오톡 말 알아보기(js/kakao.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const K = require('../js/kakao.js'), Ops = globalThis.TaloricOps;
ok(K.classify('카카오톡으로 보내 줘') && K.classify('카톡 나에게 보내') && K.classify('오늘 날씨') === null && Ops.classify('카톡으로 보내').svc === 'kakao', '카카오톡 말이 나오면 후보, ops 에 등록');
(async () => {
  let reply = '', posted = [], prompts = [];
  Ops.ai = async (p) => { prompts.push(p); return reply; };
  Ops.post = async (p, b) => { posted.push([p, b]); return { s: 200, j: { status: 'plan', plan_id: 'p1', hash: 'h', text: b.text } }; };
  const run = (q, item, msgs) => K.flow(q, K.classify(q), item === undefined ? {} : item, undefined, msgs);
  reply = '{"intent":"send","text":"오늘 8시 모임"}'; let r = await run('카톡 나에게 오늘 8시 모임 보내 줘');
  eq([r.card.type, r.card.text, posted[0]], ['kkplan', '오늘 8시 모임', ['kakaoplan', { text: '오늘 8시 모임' }]], '확인 카드까지만(바로 보내지 않는다)');
  ok(!posted.some((x) => x[0] === 'kakaorun'), '보내기 길은 카드 단추에서만');
  reply = '{"intent":"send","text":"AI 가 바꾼 글"}'; r = await run('카카오톡으로 「내일 9시 회의」 보내 줘'); eq(r.card.text, '내일 9시 회의', '「」 안의 글은 그대로');
  ok(/\[내용\]/.test(prompts[1]) && !/9시 회의/.test(prompts[1]), '하이쿠에게는 가린 말만 간다');
  reply = '{"intent":"send","text":"요약한 답"}'; r = await run('카톡으로 방금 답 보내 줘', {}, [{ role: 'bot', text: '긴 답변' }, { role: 'user', text: '카톡으로 방금 답 보내 줘' }]);
  ok(r.card.text === '요약한 답' && /긴 답변/.test(prompts[2]), '방금 답은 앞 대화를 보고 줄인다');
  reply = '{"intent":"send","text":""}'; ok(/보낼 글을 말해/.test((await run('카톡 보내 줘')).lead), '글이 없으면 되묻는다');
  reply = '{"intent":"none"}'; eq(await run('카톡 가입 방법'), null, '질문은 평소 채팅으로');
  reply = '{"intent":"send","text":"x"}'; eq((await run('카톡 x 보내', null)).action, 'connect:kakao', '연결 안내');
  console.log('kakao.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
