'use strict';
// 실행: node test/spotify.test.js   (바깥에 접속하지 않는다) Spotify 말 알아보기(js/spotify.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const S = require('../js/spotify.js'), Ops = globalThis.TaloricOps;
ok(S.classify('스포티파이 지금 듣는 곡 뭐야') && S.classify('what am I listening to on Spotify') && S.classify('오늘 날씨') === null && S.classify('') === null, 'Spotify 가 나오면 후보');
ok(Ops.classify('스포티파이 최근 곡').svc === 'spotify', 'ops 에 등록돼 있다');
(async () => {
  let reply = '', posted = [];
  Ops.ai = async () => reply;
  Ops.post = async (p, b) => { posted.push([p, b]); return { s: 200, j: b.kind === 'recent' ? { status: 'recent', items: [{ name: 'A', artists: 'B' }] } : { status: 'playing', track: { name: '노래', artists: '가수', album: '앨범', seconds: 200 }, progress: 65 } }; };
  const run = (q, item) => S.flow(q, S.classify(q), item === undefined ? {} : item);
  reply = '{"intent":"now"}'; let r = await run('스포티파이 지금 듣는 곡');
  eq([r.card.type, r.card.track.name, posted[0]], ['spnow', '노래', ['spotifyread', { kind: 'now' }]], '지금 곡 카드');
  reply = '{"intent":"recent"}'; r = await run('스포티파이 최근 곡'); eq([r.card.type, r.card.items.length], ['sprecent', 1], '최근 곡');
  reply = '{"intent":"none"}'; eq(await run('스포티파이 가격이 얼마야'), null, '질문은 평소 채팅으로');
  reply = '깨진 글'; eq(await run('스포티파이 뭐'), null, '깨진 답은 평소 채팅으로');
  reply = '{"intent":"now"}'; eq((await run('스포티파이 지금 곡', null)).action, 'connect:spotify', '연결 안 됐으면 연결 안내');
  Ops.post = async () => ({ s: 200, j: { status: 'none' } }); ok(/듣고 있는 곡이 없어요/.test((await run('스포티파이 지금 곡')).lead), '안 들을 때');
  Ops.post = async () => ({ s: 200, j: { error: 'unlinked' } }); ok(/연결이 풀려/.test((await run('스포티파이 지금 곡')).lead), '연결 풀림');
  Ops.post = async () => ({ s: 429, j: {} }); eq((await run('스포티파이 지금 곡')).lead, Ops.LINE.limit, '한도');
  eq(S.clock(65), '1:05', '시간 표시');
  console.log('spotify.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
