// 경제 실시간 시세 (/connections/market). 저장해 둔 자료가 아니라 질문하는 순간 공개 출처에 바로 물어 값·기준 시각·출처를 돌려준다. 읽기만 한다(로그인한 사용자만, 분당 한도).
// 출처(공식 문서·사이트로 확인한 것만 쓴다. 자세한 비교: /mnt/project-files/taloric-economy/research.md):
//   환율·금·은    Frankfurter (api.frankfurter.dev/v2/rates). 키 없음, 상업 이용·캐시 허용, 표기 불필요. 하루 단위 기준일만 준다(시각은 없다). 금은 XAU, 은은 XAG(트로이온스).
//   코인(원화)    업비트 Quotation (api.upbit.com/v1/ticker). 키 없음, IP당 초당 10회. 체결 시각(timestamp)을 같이 준다.
//   미국 금리·유가 FRED (api.stlouisfed.org). 키 필요(비밀값 FRED_API_KEY, 없으면 이 칸만 "준비 중"). 연준·뉴욕연은·EIA 시리즈만 쓴다(S&P·나스닥·다우·닛케이는 저작권이라 쓰지 않는다). FRED 표기 문구를 카드에 붙인다.
//   한국 기준금리  한국은행 ECOS (ecos.bok.or.kr). 키 필요(ECOS_API_KEY). 응답 모양은 문서 기준이고 아직 실제 키로 시험하지 못했다.
//   코스피·코스닥  금융위원회 지수시세정보 (공공데이터포털, data.go.kr 15094807). 키 필요(DATA_GO_KR_KEY). 실시간이 아니라 기준일 다음 영업일 오후에 갱신되는 종가이고, 비상업·공공누리 4유형이다. 응답 모양은 문서 기준으로 아직 실제 키로 시험하지 못했다.
// 원칙: 값은 DB 에 저장하지 않는다. 짧은 캐시(메모리)만 쓰고, 출처가 실패하면 만료된 옛 값을 쓰지 않고 못 가져왔다고 돌려준다. 부를 곳은 아래 주소들로 고정이고 사용자 글은 값(통화·코인 이름·목록 이름)으로만 들어간다.
import { registerRoute } from './connections.js';

export const MK_LIMITS = { perMin: 30, items: 6, timeoutMs: 6000, fxTtl: 30000, coinTtl: 10000, dailyTtl: 600000, amountMax: 1e12 };
const FX = 'https://api.frankfurter.dev/v2/rates', UPBIT = 'https://api.upbit.com/v1/ticker', FRED = 'https://api.stlouisfed.org/fred/series/observations', ECOS = 'https://ecos.bok.or.kr/api/StatisticSearch', FSC = 'https://apis.data.go.kr/1160100/GetMarketIndexInfoService_V2/getStockMarketIndex_V2';
export const FRED_NOTICE = 'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.';

// 금리·원자재 목록(서버가 아는 것만). id 는 AI 가 고르고 서버가 다시 이 표로 확인한다.
export const RATES = {
  us2y: { name: '미국 국채 2년', series: 'DGS2', unit: '%' }, us10y: { name: '미국 국채 10년', series: 'DGS10', unit: '%' }, us30y: { name: '미국 국채 30년', series: 'DGS30', unit: '%' },
  fedfunds: { name: '미국 기준금리(실효)', series: 'DFF', unit: '%' }, sofr: { name: 'SOFR', series: 'SOFR', unit: '%' }, spread: { name: '미국 10년-2년 금리차', series: 'T10Y2Y', unit: '%p' }
};
export const COMMODITIES = { wti: { name: 'WTI 원유', series: 'DCOILWTICO', unit: '달러/배럴' }, brent: { name: '브렌트유', series: 'DCOILBRENTEU', unit: '달러/배럴' }, natgas: { name: '천연가스(헨리허브)', series: 'DHHNGSP', unit: '달러/MMBtu' } };
export const KR_INDEX = { kospi: { name: '코스피', idx: '코스피' }, kosdaq: { name: '코스닥', idx: '코스닥' }, kospi200: { name: '코스피 200', idx: '코스피 200' } };
const METALS = { gold: { name: '금', code: 'XAU' }, silver: { name: '은', code: 'XAG' } };
const OZ_G = 31.1034768;   // 트로이온스 → 그램
const SCALE100 = { JPY: 1, VND: 1, IDR: 1 };   // 한국에서는 100엔·100동처럼 말한다

const cache = new Map(), recent = new Map();
export const _resetMarket = () => { cache.clear(); recent.clear(); };
const num = (v) => { const n = typeof v === 'string' && v.trim() !== '' && v.trim() !== '.' ? Number(v.replace(/,/g, '')) : v; return typeof n === 'number' && isFinite(n) ? n : null; };
async function getJson(url) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), MK_LIMITS.timeoutMs);
  try { const r = await fetch(url, { signal: ctl.signal, redirect: 'manual', headers: { accept: 'application/json' } }); return r.ok ? await r.json().catch(() => null) : null; } catch (e) { return null; } finally { clearTimeout(timer); }
}
// 짧은 캐시. 값이 만료되면 지운다: 출처가 실패했을 때 옛 값을 최신처럼 돌려주지 않는다.
async function cached(key, ttl, make) {
  const now = Date.now(), hit = cache.get(key);
  if (hit && now - hit.at < ttl) return hit.v;
  cache.delete(key);
  const v = await make();
  if (v) { cache.set(key, { at: now, v }); if (cache.size > 400) cache.clear(); }
  return v;
}

// ---------- 환율·금·은 ----------
const CUR = /^[A-Z]{3}$/;
export function parseFx(j, base, quote) {
  const row = (Array.isArray(j) ? j : []).find((r) => r && r.base === base && r.quote === quote && num(r.rate) != null && /^\d{4}-\d{2}-\d{2}/.test(String(r.date || '')));
  return row ? { rate: num(row.rate), date: String(row.date).slice(0, 10) } : null;
}
const fxRate = (base, quote) => cached('fx|' + base + '|' + quote, MK_LIMITS.fxTtl, async () => parseFx(await getJson(FX + '?base=' + base + '&quotes=' + quote), base, quote));
async function fxItem(it) {
  const from = String(it.from || '').toUpperCase(), to = String(it.to || '').toUpperCase();
  if (!CUR.test(from) || !CUR.test(to) || from === to) return fail('환율', 'bad');
  let amount = num(it.amount); if (amount == null || amount <= 0 || amount > MK_LIMITS.amountMax) amount = SCALE100[from] ? 100 : 1;
  const r = await fxRate(from, to);
  if (!r) return fail(from + '→' + to + ' 환율', 'net');
  return { k: 'fx', label: fmtAmount(amount) + ' ' + from, value: r.rate * amount, unit: to, asOf: r.date, asOfKind: 'date', source: 'Frankfurter' };
}
async function metalItem(it) {
  const m = METALS[String(it.id || '')], to = CUR.test(String(it.to || '').toUpperCase()) ? String(it.to).toUpperCase() : 'KRW';
  if (!m) return fail('금속', 'bad');
  const r = await fxRate(m.code, to);
  if (!r) return fail(m.name + ' 시세', 'net');
  const per = String(it.per || '') === 'g';
  return { k: 'metal', label: m.name + (per ? ' 1g' : ' 1온스'), value: per ? r.rate / OZ_G : r.rate, unit: to, asOf: r.date, asOfKind: 'date', source: 'Frankfurter' };
}
const fmtAmount = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1e6) / 1e6));

// ---------- 코인(업비트, 원화) ----------
export function parseUpbit(j, market) {
  const row = (Array.isArray(j) ? j : []).find((r) => r && r.market === market);
  const price = row ? num(row.trade_price) : null, ts = row ? num(row.trade_timestamp != null ? row.trade_timestamp : row.timestamp) : null;
  return price == null || ts == null ? null : { price, ts, pct: num(row.signed_change_rate) };
}
async function coinItem(it) {
  const sym = String(it.sym || '').toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(sym)) return fail('코인', 'bad');
  const r = await cached('coin|' + sym, MK_LIMITS.coinTtl, async () => parseUpbit(await getJson(UPBIT + '?markets=KRW-' + sym), 'KRW-' + sym));
  if (!r) return fail(sym + ' 시세', 'nofound');
  return { k: 'coin', label: sym, value: r.price, unit: 'KRW', pct: r.pct == null ? null : Math.round(r.pct * 10000) / 100, asOf: r.ts, asOfKind: 'time', source: '업비트' };
}

// ---------- FRED (미국 금리·원자재) ----------
export function parseFred(j) {
  const obs = j && Array.isArray(j.observations) ? j.observations : [];
  for (const o of obs) { const v = o ? num(o.value) : null; if (v != null && /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || ''))) return { value: v, date: o.date }; }
  return null;
}
async function fredItem(env, def, kind) {
  if (!env.FRED_API_KEY) return fail(def.name, 'nokey');
  const r = await cached('fred|' + def.series, MK_LIMITS.dailyTtl, async () => parseFred(await getJson(FRED + '?series_id=' + def.series + '&api_key=' + encodeURIComponent(env.FRED_API_KEY) + '&file_type=json&sort_order=desc&limit=7')));
  if (!r) return fail(def.name, 'net');
  return { k: kind, label: def.name, value: r.value, unit: def.unit, asOf: r.date, asOfKind: 'date', source: 'FRED', fred: true };
}

// ---------- 한국 기준금리(ECOS) ----------
const ymd = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
export function parseEcos(j) {
  const rows = j && j.StatisticSearch && Array.isArray(j.StatisticSearch.row) ? j.StatisticSearch.row : [];
  let best = null;
  for (const r of rows) { const v = r ? num(r.DATA_VALUE) : null, t = String(r && r.TIME || ''); if (v != null && /^\d{8}$/.test(t) && (!best || t > best.t)) best = { value: v, t }; }
  return best ? { value: best.value, date: best.t.slice(0, 4) + '-' + best.t.slice(4, 6) + '-' + best.t.slice(6, 8) } : null;
}
async function krRateItem(env) {
  if (!env.ECOS_API_KEY) return fail('한국 기준금리', 'nokey');
  const r = await cached('ecos|base', MK_LIMITS.dailyTtl, async () => parseEcos(await getJson(ECOS + '/' + encodeURIComponent(env.ECOS_API_KEY) + '/json/kr/1/40/722Y001/D/' + ymd(Date.now() - 120 * 86400000) + '/' + ymd(Date.now()) + '/0101000')));
  if (!r) return fail('한국 기준금리', 'net');
  return { k: 'rate', label: '한국 기준금리', value: r.value, unit: '%', asOf: r.date, asOfKind: 'date', source: '한국은행' };
}

// ---------- 코스피·코스닥 (금융위원회, 공공데이터포털) ----------
export function parseFsc(j, name) {
  const body = j && j.response && j.response.body, it = body && body.items ? body.items.item : null, list = Array.isArray(it) ? it : it ? [it] : [];
  let best = null;
  for (const r of list) { const v = r ? num(r.clpr) : null, d = String(r && r.basDt || ''); if (v != null && /^\d{8}$/.test(d) && (!name || !r.idxNm || String(r.idxNm).trim() === name) && (!best || d > best.d)) best = { d, v, pct: num(r.fltRt) }; }
  return best ? { value: best.v, pct: best.pct, date: best.d.slice(0, 4) + '-' + best.d.slice(4, 6) + '-' + best.d.slice(6, 8) } : null;
}
async function krIndexItem(env, id) {
  const def = KR_INDEX[id];
  if (!def) return fail('지수', 'bad');
  if (!env.DATA_GO_KR_KEY) return fail(def.name, 'nokey');
  const key = /%[0-9A-Fa-f]{2}/.test(env.DATA_GO_KR_KEY) ? env.DATA_GO_KR_KEY : encodeURIComponent(env.DATA_GO_KR_KEY);
  const r = await cached('fsc|' + id, MK_LIMITS.dailyTtl, async () => parseFsc(await getJson(FSC + '?serviceKey=' + key + '&resultType=json&numOfRows=10&pageNo=1&idxNm=' + encodeURIComponent(def.idx) + '&beginBasDt=' + ymd(Date.now() - 12 * 86400000)), def.idx));
  if (!r) return fail(def.name, 'net');
  return { k: 'index', label: def.name, value: r.value, unit: '', pct: r.pct, asOf: r.date, asOfKind: 'date', source: '금융위원회(공공데이터포털)', close: true };
}

const fail = (what, why) => ({ fail: true, what, why });
// 서버가 지원하지 않는 값(미국 지수 등)은 AI 가 k:"none" 으로 알려 준다. 이유를 정직하게 돌려준다.
const NONE_WHY = 'nosource';

export async function marketItems(env, list) {
  const out = await Promise.all(list.slice(0, MK_LIMITS.items).map(async (it) => {
    try {
      const k = it && typeof it === 'object' ? String(it.k || '') : '';
      if (k === 'fx') return await fxItem(it);
      if (k === 'metal') return await metalItem(it);
      if (k === 'coin') return await coinItem(it);
      if (k === 'rate') return it.id === 'krbase' ? await krRateItem(env) : RATES[it.id] ? await fredItem(env, RATES[it.id], 'rate') : fail('금리', 'bad');
      if (k === 'commodity') return COMMODITIES[it.id] ? await fredItem(env, COMMODITIES[it.id], 'commodity') : fail('원자재', 'bad');
      if (k === 'index') return await krIndexItem(env, String(it.id || ''));
      if (k === 'none') return fail(String(it.what || '요청한 값').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 40), NONE_WHY);
    } catch (e) { return fail('시세', 'net'); }
    return fail('시세', 'bad');
  }));
  const items = out.filter((x) => x && !x.fail), fails = out.filter((x) => x && x.fail).map((x) => ({ what: x.what, why: x.why }));
  return { items, fails, fred: items.some((x) => x.fred), fetchedAt: Date.now() };
}

async function market(env, d, uid, b) {
  const list = b && Array.isArray(b.items) ? b.items : null;
  if (!list || !list.length || list.some((x) => !x || typeof x !== 'object')) return { s: 400, body: { error: 'items' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= MK_LIMITS.perMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  return { body: await marketItems(env, list) };
}
registerRoute('market', market);
