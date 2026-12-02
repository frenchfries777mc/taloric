'use strict';
// 실행: node test/pubapps.test.js   (바깥에 접속하지 않는다) 공개 정보 앱 말 알아보기(js/pubapps.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const P = require('../js/pubapps.js'), Ops = globalThis.TaloricOps;
const say = { solvedac: 'solved.ac 내 티어', codeforces: '코드포시스 레이팅', anilist: '애니리스트 본 애니', opendota: '오픈도타 최근 경기', speedrun: '스피드런닷컴 내 기록', devto: 'dev.to 내 글', lemmy: 'lemmy 내 글', lobsters: '랍스터스 인기 글', pokemon: '리자몽 포켓몬 약점' };
Object.keys(say).forEach((id) => ok(P[id].classify(say[id]) && P[id].classify('오늘 날씨') === null && Ops.classify(say[id]).svc === id, id + ': 말이 맞으면 후보, ops 에 등록'));
ok(P.lemmy.classify('레미제라블 줄거리') === null, '레미제라블은 Lemmy 가 아니다');
ok(/solved\.ac/.test(P.prompt(P.APPS.solvedac, 'x')) && /stats/.test(P.prompt(P.APPS.solvedac, 'x')) && /watching/.test(P.prompt(P.APPS.anilist, 'x')), '앱마다 종류를 하이쿠에게 알려 준다');
(async () => {
  let reply = '', posted = [], resp = { title: 'pri', rows: [['티어', 'Gold 3']], items: [{ t: 'a', m: 'b' }] };
  Ops.ai = async () => reply;
  Ops.post = async (p, b) => { posted.push([p, b]); return { s: 200, j: resp }; };
  const run = (id, q, item) => P[id].flow(q, P[id].classify(q), item === undefined ? {} : item);
  reply = '{"intent":"stats","q":""}'; let r = await run('solvedac', 'solved.ac 내 티어');
  eq([r.card.type, r.card.svc, posted[0]], ['pub', 'solvedac', ['solvedacread', { kind: 'stats', q: '' }]], '카드와 길');
  reply = '{"intent":"completed"}'; await run('anilist', '애니리스트 본 애니'); eq(posted[1], ['anilistread', { kind: 'completed', q: '' }], '종류가 길로 간다');
  reply = '{"intent":"stats"}'; eq((await run('codeforces', '코드포시스', null)).action, 'connect:codeforces', '연결 안내');
  reply = '{"intent":"front"}'; eq((await run('lobsters', '랍스터스 인기', null)).card.type, 'pub', '연결 없이 되는 앱');
  reply = '{"intent":"weak","q":"charizard"}'; await run('pokemon', '리자몽 포켓몬 약점', null); eq(posted[3], ['pokemonread', { kind: 'weak', q: 'charizard' }], '포켓몬 영어 이름이 간다');
  reply = '{"intent":"weak","q":""}'; ok(/어떤 포켓몬/.test((await run('pokemon', '포켓몬 약점', null)).lead), '이름이 없으면 되묻는다');
  reply = '{"intent":"none"}'; eq(await run('pokemon', '포켓몬 게임 추천', null), null, '질문은 평소 채팅으로');
  reply = '{"intent":"hack"}'; eq(await run('solvedac', 'solved.ac x'), null, '모르는 종류는 평소 채팅으로');
  resp = { title: 'x', rows: [], items: [] }; reply = '{"intent":"stats"}'; ok(/기록이 없어요/.test((await run('solvedac', 'solved.ac 내 티어')).lead), '비었을 때');
  reply = '{"intent":"weak","q":"missingmon"}'; Ops.post = async () => ({ s: 200, j: { error: 'nofound' } }); const nf = await run('pokemon', '포켓몬 missingmon 약점', null); ok(nf && /찾지 못했어요/.test(nf.lead || ''), '없는 이름');
  console.log('pubapps.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
