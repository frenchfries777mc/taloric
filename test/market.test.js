'use strict';
// 실행: node test/market.test.js   (바깥에 접속하지 않는다) 경제 시세 말 알아보기(js/market.js): 거름망, AI 가 고른 값 확인, 화면 글
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const M = require('../js/market.js'), Ops = globalThis.TaloricOps;
// 거름망: AI 를 부를지만 정한다(무슨 값인지는 AI 가 판단)
['달러 환율 얼마야', '비트코인 시세', '미국 10년물 금리', '코스피 지금 몇이야', '금값 알려줘', '유가 얼마', '100달러면 몇 원이야', '나스닥 지수', 'btc 가격', '코인 시세 알려줘'].forEach((q) => ok(M.classify(q) && M.classify(q).kind === 'market', '후보: ' + q));
['안녕', '오늘 날씨 어때', '서울 날씨', '허브 코인 모으는 법', '코인을 어디에 쓰면 좋아', '이 코드를 올려 줘', '```js\nconst 환율 = 1\n```', ''].forEach((q) => ok(M.classify(q) === null, '무시: ' + q));
ok(M.classify('x'.repeat(130) + ' 환율') === null, '너무 긴 글은 후보가 아니다');
ok(Ops.classify('달러 환율 얼마야').svc === 'market', 'ops 에 서비스로 등록돼 있다');
// AI 가 준 글 → 서버에 보낼 목록
const f = M.itemsFrom;
eq(f('{"live":true,"items":[{"k":"fx","from":"usd","to":"krw","amount":100}]}'), [{ k: 'fx', from: 'USD', to: 'KRW', amount: 100 }], '환율');
eq(f('설명 {"live":true,"items":[{"k":"coin","sym":"btc"},{"k":"metal","id":"gold","to":"krw","per":"g"}]} 끝'), [{ k: 'coin', sym: 'BTC' }, { k: 'metal', id: 'gold', to: 'KRW', per: 'g' }], '앞뒤 글이 붙어도 JSON 만 읽는다');
eq(f('{"live":true,"items":[{"k":"commodity","id":"wti"},{"k":"commodity","id":"brent"}]}'), [{ k: 'commodity', id: 'wti' }, { k: 'commodity', id: 'brent' }], '유가는 둘');
eq(f('{"live":true,"items":[{"k":"none","what":"나스닥"}]}'), [{ k: 'none', what: '나스닥' }], '목록에 없는 값은 없다고 알린다');
ok(f('{"live":false}') === null && f('모르겠어요') === null && f('') === null && f('{"live":true,"items":[]}') === null, '시세가 아니거나 깨진 글이면 평소 채팅으로');
ok(f('{"live":true,"items":[{"k":"rate","id":"sp500"},{"k":"index","id":"nasdaq"},{"k":"hack","id":"x"},{"k":"fx","from":"US","to":"KRW"}]}') === null, '목록에 없는 id 는 거른다');
ok(f('{"live":true,"items":' + JSON.stringify(Array.from({ length: 9 }, () => ({ k: 'coin', sym: 'BTC' }))) + '}').length === 6, '6개까지');
// 숫자와 시각 보여 주기
eq(M.fmtValue({ value: 1327.77, unit: 'KRW' }), '1,327.77원', '환율은 소수 둘째 자리까지');
eq(M.fmtValue({ value: 4825000, unit: 'KRW' }), '4,825,000원', '큰 원 값은 정수');
eq(M.fmtValue({ value: 80435000, unit: 'KRW' }), '80,435,000원', '큰 원 값');
eq(M.fmtValue({ value: 4.93, unit: '%' }), '4.93%', '금리');
eq(M.fmtValue({ value: 3633.6, unit: 'USD' }), '3,633.60 USD', '달러 값');
eq(M.fmtValue({ value: 0.5, unit: 'EUR' }), '0.5 EUR', '1보다 작은 값');
eq(M.when({ asOfKind: 'date', asOf: '2026-12-02' }), '2026-12-02 기준', '기준일');
eq(M.when({ asOfKind: 'time', asOf: 1796210301186 }), '12월 2일 20:18:21', '체결 시각은 한국 시간');
// 흐름: AI 와 서버는 가짜
const calls = []; let aiText = '', srv = null;
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://w.test' }; globalThis.TaloricAuth = { token: () => Promise.resolve('tok') };
globalThis.fetch = async (url, init) => { const path = String(url).split('/connections/')[1]; calls.push({ path, body: JSON.parse(init.body) }); const j = path === 'list' ? { items: [] } : srv.j; return { status: path === 'list' ? 200 : srv.s, json: async () => j }; };
Ops.ai = () => Promise.resolve(aiText);
(async () => {
  aiText = '{"live":true,"items":[{"k":"fx","from":"USD","to":"KRW"}]}';
  srv = { s: 200, j: { items: [{ k: 'fx', label: '1 USD', value: 1327.77, unit: 'KRW', asOf: '2026-12-02', asOfKind: 'date', source: 'Frankfurter' }], fails: [], fred: false, fetchedAt: 1 } };
  let r = await Ops.answer('달러 환율 얼마야');
  ok(r && r.card && r.card.svc === 'market' && r.card.items[0].value === 1327.77 && calls.some((c) => c.path === 'market' && c.body.items[0].from === 'USD'), '환율 카드');
  aiText = '{"live":false}'; calls.length = 0;
  r = await Ops.answer('환율이 뭐야'); ok(r === null && !calls.some((c) => c.path === 'market'), 'AI 가 시세가 아니라고 하면 서버를 부르지 않고 평소 채팅으로');
  aiText = '{"live":true,"items":[{"k":"coin","sym":"BTC"}]}';
  srv = { s: 200, j: { items: [], fails: [{ what: 'BTC 시세', why: 'net' }], fred: false } };
  r = await Ops.answer('비트코인 시세'); ok(r && !r.card && /가져오지 못했어요/.test(r.lead) && /BTC 시세/.test(r.lead), '전부 실패하면 못 가져왔다고 말하고 카드는 없다');
  srv = { s: 429, j: { error: 'limit' } }; r = await Ops.answer('비트코인 시세'); ok(r && /한도/.test(r.lead), '분당 한도');
  console.log('market.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
