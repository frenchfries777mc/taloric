'use strict';
// 실행: node test/chess.test.js   (바깥에 접속하지 않는다) Chess.com·Lichess 말 알아보기(js/chess.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const C = require('../js/chess.js'), Ops = globalThis.TaloricOps;
ok(C.chesscom.classify('체스닷컴 내 레이팅') && C.chesscom.classify('chess.com rating') && C.lichess.classify('리체스 최근 판') && C.lichess.classify('lichess games') && C.chesscom.classify('리체스 최근 판') === null && C.lichess.classify('오늘 날씨') === null, '서비스 이름이 나오면 후보(서로 안 섞인다)');
ok(Ops.classify('체스닷컴 전적').svc === 'chesscom' && Ops.classify('리체스 전적').svc === 'lichess', 'ops 에 등록돼 있다');
(async () => {
  let reply = '', posted = [], resp;
  Ops.ai = async () => reply;
  Ops.post = async (p, b) => { posted.push([p, b]); return { s: 200, j: resp }; };
  const run = (id, q, item) => C[id].flow(q, C[id].classify(q), item === undefined ? {} : item);
  resp = { name: 'Pri', perfs: [{ name: 'rapid', rating: 1200, record: { win: 1, loss: 2, draw: 3 } }], puzzle: 1800 };
  reply = '{"intent":"stats"}'; let r = await run('chesscom', '체스닷컴 내 레이팅');
  eq([r.card.type, r.card.site, posted[0]], ['chstats', 'Chess.com', ['chesscomread', { kind: 'stats' }]], '전적 카드');
  resp = { name: 'Pri2', items: [{ speed: 'blitz', rating: 1500, opp: 'Foe', oppRating: 1450, result: 'win' }] };
  reply = '{"intent":"games"}'; r = await run('lichess', '리체스 최근 판'); eq([r.card.type, posted[1][0]], ['chgames', 'lichessread'], '최근 판 카드(Lichess 길)');
  resp = { name: 'x', items: [] }; ok(/둔 판이 없어요/.test((await run('lichess', '리체스 최근 판')).lead), '판이 없을 때');
  reply = '{"intent":"none"}'; eq(await run('chesscom', '체스닷컴 가입 방법'), null, '질문은 평소 채팅으로');
  reply = '{"intent":"stats"}'; eq((await run('lichess', '리체스 전적', null)).action, 'connect:lichess', '연결 안내');
  console.log('chess.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
