// 날씨·미세먼지 (/connections/weather). 연결도 키도 필요 없다: Open-Meteo 의 공개 예보·공기질 API 를 부른다(로그인한 사용자만, 분당 한도).
// 쓰는 일은 없다(읽기만). 부를 곳은 아래 세 주소로 고정이고, 사용자가 말한 곳 이름은 검색어로만 간다.
// 확인 못 한 것: Open-Meteo 무료 이용은 비영리 조건이다(상업 이용은 유료 키). 공기질은 모델 추정값이라 측정소 값과 조금 다를 수 있다.
import { registerRoute } from './connections.js';

export const WX_LIMITS = { perMin: 20, timeoutMs: 8000, nameMax: 60 };
const GEO = 'https://geocoding-api.open-meteo.com/v1/search', FC = 'https://api.open-meteo.com/v1/forecast', AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const recent = new Map();
const CODES = { 0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '안개', 51: '이슬비', 53: '이슬비', 55: '이슬비', 56: '언 이슬비', 57: '언 이슬비', 61: '비', 63: '비', 65: '강한 비', 66: '언 비', 67: '언 비', 71: '눈', 73: '눈', 75: '강한 눈', 77: '싸락눈', 80: '소나기', 81: '소나기', 82: '강한 소나기', 85: '눈 소나기', 86: '눈 소나기', 95: '천둥번개', 96: '천둥번개와 우박', 99: '천둥번개와 우박' };
export const gradeOf = (kind, v) => { if (typeof v !== 'number' || !isFinite(v)) return ''; const cut = kind === 'pm25' ? [15, 35, 75] : [30, 80, 150]; return v <= cut[0] ? '좋음' : v <= cut[1] ? '보통' : v <= cut[2] ? '나쁨' : '매우 나쁨'; };
async function getJson(url) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), WX_LIMITS.timeoutMs);
  try { const r = await fetch(url, { signal: ctl.signal, redirect: 'manual' }); return r.ok ? await r.json().catch(() => null) : null; } catch (e) { return null; } finally { clearTimeout(timer); }
}
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
// 곳 이름 찾기. Open-Meteo 지오코더는 「서울」「부산」「대구」「제주」 같은 짧은 이름을 못 찾거나 같은 이름의 산·시골 마을(충북 부산산, 강원 대구리)을 먼저 주어서,
// 공식 이름(서울특별시, 부산광역시, 수원시 …)으로 먼저 찾고, 결과는 마을·시·행정구역만 남겨 한국 말이면 한국을 앞에 두고 인구순으로 고른다.
const METRO = { 서울: '서울특별시', 부산: '부산광역시', 대구: '대구광역시', 인천: '인천광역시', 광주: '광주광역시', 대전: '대전광역시', 울산: '울산광역시', 세종: '세종', 제주: '제주시', 제주도: '제주시' };
const SEOUL_GU = new Set('강남구 강동구 강북구 관악구 광진구 구로구 금천구 노원구 도봉구 동대문구 동작구 마포구 서대문구 서초구 성동구 성북구 송파구 양천구 영등포구 용산구 은평구 종로구 중랑구'.split(' '));
export function placeQueries(name) {
  const n = String(name || '').trim(), out = [];
  if (METRO[n]) out.push(METRO[n]);
  else if (SEOUL_GU.has(n)) out.push('서울특별시');
  else if (/^[가-힣]{2,4}$/.test(n) && !/[시군구도읍면동]$/.test(n)) out.push(n + '시');
  if (!out.includes(n)) out.push(n);
  if (/^[가-힣]{2,4}시$/.test(n)) out.push(n.slice(0, -1));   // 「포항시」처럼 공식 이름이 안 잡히면 시를 뗀 이름
  return out;
}
export function pickPlace(results, hangul) {
  const list = (Array.isArray(results) ? results : []).map((r, i) => ({ r, i })).filter((x) => x.r && /^(PPL|ADM)/.test(String(x.r.feature_code || 'PPL')) && num(x.r.latitude) != null && num(x.r.longitude) != null);
  list.sort((a, b) => (hangul ? (b.r.country_code === 'KR') - (a.r.country_code === 'KR') : 0) || (num(b.r.population) || 0) - (num(a.r.population) || 0) || a.i - b.i);
  return list.length ? list[0].r : null;
}
async function findPlace(name) {
  const hangul = /[가-힣]/.test(name);
  let net = false;
  for (const q of placeQueries(name)) {
    const g = await getJson(GEO + '?count=10&language=ko&format=json&name=' + encodeURIComponent(q));
    if (!g) { net = true; continue; }
    const p = pickPlace(g.results, hangul);
    if (p) return { p };
  }
  return { p: null, net };
}
async function weather(env, d, uid, b) {
  const name = String(b && b.place || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, WX_LIMITS.nameMax);
  if (name.length < 1) return { s: 400, body: { error: 'place' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= WX_LIMITS.perMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const found = await findPlace(name);
  const p = found.p;
  if (!p || num(p.latitude) == null || num(p.longitude) == null) return { body: { error: found.net ? 'net' : 'nofound' } };
  const q = 'latitude=' + p.latitude + '&longitude=' + p.longitude;
  const [f, a] = await Promise.all([
    getJson(FC + '?' + q + '&timezone=auto&forecast_days=1&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max'),
    getJson(AQ + '?' + q + '&timezone=auto&current=pm10,pm2_5')
  ]);
  const c = f && f.current;
  if (!c) return { body: { error: 'net' } };
  const day = f.daily || {}, first = (k) => (Array.isArray(day[k]) ? num(day[k][0]) : null);
  const pm10 = a && a.current ? num(a.current.pm10) : null, pm25 = a && a.current ? num(a.current.pm2_5) : null;
  return { body: {
    place: String(p.name || name).slice(0, 60), area: [p.admin1, p.country].filter(Boolean).join(' ').slice(0, 80),
    temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m), rain: num(c.precipitation), wind: num(c.wind_speed_10m),
    sky: CODES[c.weather_code] || '', min: first('temperature_2m_min'), max: first('temperature_2m_max'), chance: first('precipitation_probability_max'),
    pm10, pm10Grade: gradeOf('pm10', pm10), pm25, pm25Grade: gradeOf('pm25', pm25)
  } };
}
registerRoute('weather', weather);
