// 실행: node worker/knowledge/marketconn.test.mjs   (Frankfurter, 업비트, FRED, ECOS, 공공데이터포털은 가짜. 실제로는 아무데도 부르지 않는다)
import assert from 'node:assert';
import { call, install, json } from './connfake.mjs';
import { env } from './connfake.mjs';
import { parseFx, parseUpbit, parseFred, parseEcos, parseFsc, RATES, FRED_NOTICE, _resetMarket } from './marketconn.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const hosts = [], state = { fxFail: false, upbitFail: false };
install(async (url) => {
  const u = new URL(url); hosts.push(u.host);
  if (u.host === 'api.frankfurter.dev') {
    if (state.fxFail) return json({}, 500);
    const b = u.searchParams.get('base'), q = u.searchParams.get('quotes'), t = { 'USD|KRW': 1327.77, 'JPY|KRW': 8.3, 'XAU|KRW': 4825000, 'XAU|USD': 3633.6, 'XAG|KRW': 52000 };
    return t[b + '|' + q] ? json([{ date: '2026-12-02', base: b, quote: q, rate: t[b + '|' + q] }]) : json([]);
  }
  if (u.host === 'api.upbit.com') {
    if (state.upbitFail) return json({}, 500);
    const m = u.searchParams.get('markets');
    return m === 'KRW-BTC' ? json([{ market: 'KRW-BTC', trade_price: 80435000, trade_timestamp: 1796210301186, signed_change_rate: 0.0016063557 }]) : json({ error: { name: 'invalid market' } }, 404);
  }
  if (u.host === 'api.stlouisfed.org') {
    if (u.searchParams.get('api_key') !== 'fredkey') return json({}, 400);
    return u.searchParams.get('series_id') === 'DGS10' ? json({ observations: [{ date: '2026-11-30', value: '.' }, { date: '2026-11-27', value: '4.93' }] }) : json({ observations: [{ date: '2026-11-24', value: '82.24' }] });
  }
  if (u.host === 'ecos.bok.or.kr') return json({ StatisticSearch: { list_total_count: 2, row: [{ TIME: '20261120', DATA_VALUE: '3.00' }, { TIME: '20261128', DATA_VALUE: '2.75' }] } });
  if (u.host === 'apis.data.go.kr') return json({ response: { body: { items: { item: [{ basDt: '20261201', idxNm: '코스피', clpr: '2650.12', fltRt: '-0.40' }, { basDt: '20261130', idxNm: '코스피', clpr: '2660.8', fltRt: '0.1' }] } } } });
  return null;
});
// 파서
ok(parseFx([{ date: '2026-12-02', base: 'USD', quote: 'KRW', rate: 1327.77 }], 'USD', 'KRW').rate === 1327.77 && parseFx([], 'USD', 'KRW') === null && parseFx(null, 'USD', 'KRW') === null && parseFx([{ date: 'x', base: 'USD', quote: 'KRW', rate: 1 }], 'USD', 'KRW') === null, 'Frankfurter 모양');
ok(parseUpbit([{ market: 'KRW-BTC', trade_price: 5, trade_timestamp: 9 }], 'KRW-BTC').price === 5 && parseUpbit({ error: 1 }, 'KRW-BTC') === null && parseUpbit([{ market: 'KRW-ETH', trade_price: 1, trade_timestamp: 1 }], 'KRW-BTC') === null, '업비트 모양');
ok(parseFred({ observations: [{ date: '2026-11-30', value: '.' }, { date: '2026-11-27', value: '4.93' }] }).value === 4.93 && parseFred({}) === null && parseFred({ observations: [{ date: '2026-11-30', value: '.' }] }) === null, 'FRED 는 빈 값(.)을 건너뛴다');
ok(parseEcos({ StatisticSearch: { row: [{ TIME: '20261120', DATA_VALUE: '3.00' }, { TIME: '20261128', DATA_VALUE: '2.75' }] } }).date === '2026-11-28' && parseEcos({ RESULT: { CODE: 'INFO-200' } }) === null, 'ECOS 는 가장 늦은 날');
ok(parseFsc({ response: { body: { items: { item: [{ basDt: '20261130', idxNm: '코스피', clpr: '1' }, { basDt: '20261201', idxNm: '코스피', clpr: '2' }] } } } }, '코스피').value === 2 && parseFsc({ response: { body: { items: '' } } }, '코스피') === null, '금융위 지수는 가장 늦은 기준일');
ok(RATES.us10y.series === 'DGS10' && !('sp500' in RATES), '금리 표에 저작권 지수가 없다');
const m = (items, e) => call('/connections/market', { items });
// 환율
_resetMarket();
let r = await m([{ k: 'fx', from: 'USD', to: 'KRW' }]);
ok(r.s === 200 && r.j.items[0].value === 1327.77 && r.j.items[0].asOf === '2026-12-02' && r.j.items[0].asOfKind === 'date' && r.j.items[0].source === 'Frankfurter', '달러-원 환율, 기준일과 출처');
r = await m([{ k: 'fx', from: 'USD', to: 'KRW', amount: 100 }]); ok(Math.abs(r.j.items[0].value - 132777) < 1e-6 && r.j.items[0].label === '100 USD', '금액을 곱한다');
r = await m([{ k: 'fx', from: 'JPY', to: 'KRW' }]); ok(Math.abs(r.j.items[0].value - 830) < 1e-6 && r.j.items[0].label === '100 JPY', '엔은 100엔 기준');
r = await m([{ k: 'fx', from: 'US', to: 'KRW' }]); ok(r.j.items.length === 0 && r.j.fails[0].why === 'bad', '통화 코드가 틀리면 안 부른다');
r = await m([{ k: 'fx', from: 'USD', to: 'ZZZ' }]); ok(r.j.fails[0].why === 'net' || r.j.fails[0].why === 'bad', '모르는 통화는 못 가져옴');
// 금·은
r = await m([{ k: 'metal', id: 'gold', to: 'KRW' }, { k: 'metal', id: 'gold', to: 'KRW', per: 'g' }]);
ok(r.j.items[0].value === 4825000 && r.j.items[0].label === '금 1온스' && Math.abs(r.j.items[1].value - 4825000 / 31.1034768) < 1e-6 && r.j.items[1].label === '금 1g', '금 1온스와 1g');
r = await m([{ k: 'metal', id: 'copper' }]); ok(r.j.fails[0].why === 'bad', '목록에 없는 금속');
// 코인
r = await m([{ k: 'coin', sym: 'btc' }]);
ok(r.j.items[0].value === 80435000 && r.j.items[0].asOfKind === 'time' && r.j.items[0].asOf === 1796210301186 && r.j.items[0].pct === 0.16 && r.j.items[0].source === '업비트', '비트코인 시세와 체결 시각');
r = await m([{ k: 'coin', sym: 'NOPE' }]); ok(r.j.fails[0].why === 'nofound' && r.j.items.length === 0, '업비트에 없는 코인');
r = await m([{ k: 'coin', sym: 'BT C' }]); ok(r.j.fails[0].why === 'bad', '코인 이름 모양 검사');
// 키 없는 칸
r = await m([{ k: 'rate', id: 'us10y' }, { k: 'commodity', id: 'wti' }, { k: 'rate', id: 'krbase' }, { k: 'index', id: 'kospi' }]);
ok(r.j.items.length === 0 && r.j.fails.every((f) => f.why === 'nokey') && !hosts.includes('api.stlouisfed.org') && !hosts.includes('ecos.bok.or.kr') && !hosts.includes('apis.data.go.kr'), '키가 없으면 그 칸만 준비 중, 부르지도 않는다');
r = await m([{ k: 'fx', from: 'USD', to: 'KRW' }, { k: 'rate', id: 'us10y' }]); ok(r.j.items.length === 1 && r.j.fails.length === 1, '키 없는 칸이 있어도 나머지는 동작');
// 키 있을 때
Object.assign(env, { FRED_API_KEY: 'fredkey', ECOS_API_KEY: 'ecoskey', DATA_GO_KR_KEY: 'pubkey' });
_resetMarket();
r = await m([{ k: 'rate', id: 'us10y' }, { k: 'commodity', id: 'wti' }, { k: 'rate', id: 'krbase' }, { k: 'index', id: 'kospi' }]);
const by = Object.fromEntries(r.j.items.map((x) => [x.label, x]));
ok(by['미국 국채 10년'].value === 4.93 && by['미국 국채 10년'].asOf === '2026-11-27' && by['WTI 원유'].value === 82.24 && by['한국 기준금리'].value === 2.75 && by['코스피'].value === 2650.12 && by['코스피'].asOf === '2026-12-01' && by['코스피'].close === true, '금리·원자재·기준금리·지수 값과 기준일');
ok(r.j.fred === true && FRED_NOTICE.includes('not endorsed or certified'), 'FRED 를 썼으면 표기 문구 표시 신호');
r = await m([{ k: 'rate', id: 'sp500' }]); ok(r.j.fails[0].why === 'bad', '목록에 없는 금리 id');
r = await m([{ k: 'index', id: 'nasdaq' }]); ok(r.j.fails[0].why === 'bad', '미국 지수 id 는 서버가 받지 않는다');
r = await m([{ k: 'none', what: '나스닥' }]); ok(r.j.fails[0].why === 'nosource' && r.j.fails[0].what === '나스닥', '출처가 없는 값은 없다고 정직하게');
// 실패하면 옛 값을 쓰지 않는다
_resetMarket(); await m([{ k: 'coin', sym: 'BTC' }]);
state.upbitFail = true; const real = Date.now; Date.now = () => real() + 20000;   // 캐시(10초)가 지난 뒤
r = await m([{ k: 'coin', sym: 'BTC' }]); Date.now = real; state.upbitFail = false;
ok(r.j.items.length === 0 && r.j.fails[0].why === 'nofound', '출처가 실패하면 만료된 옛 값을 최신처럼 주지 않는다');
// 캐시: 짧은 시간 안에 같은 값은 한 번만 부른다
_resetMarket(); hosts.length = 0;
await m([{ k: 'coin', sym: 'BTC' }]); await m([{ k: 'coin', sym: 'BTC' }]);
ok(hosts.filter((h) => h === 'api.upbit.com').length === 1, '짧은 캐시');
// 입력 검사
r = await call('/connections/market', {}); ok(r.s === 400, '목록이 없으면 400');
r = await call('/connections/market', { items: [] }); ok(r.s === 400, '빈 목록');
r = await call('/connections/market', { items: ['x'] }); ok(r.s === 400, '모양이 틀린 목록');
r = await m(Array.from({ length: 10 }, () => ({ k: 'coin', sym: 'BTC' }))); ok(r.j.items.length <= 6, '한 번에 6개까지');
let last; for (let i = 0; i < 40; i++) last = await m([{ k: 'coin', sym: 'BTC' }]); ok(last.s === 429, '분당 한도');
console.log('marketconn.test.mjs OK (' + n + ')');
