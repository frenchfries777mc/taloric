// 실행: node worker/knowledge/weatherconn.test.mjs   (Open-Meteo, DeepL, Papago 는 가짜. 실제로는 아무데도 부르지 않는다)
import assert from 'node:assert';
import { db, call, install, json } from './connfake.mjs';
import { gradeOf, placeQueries, pickPlace } from './weatherconn.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const calls = [];
const DK = '12345678-1234-1234-1234-123456789abc:fx', PK = 'clientid12:secretsecret34';
install(async (url, init, body, h) => {
  const u = new URL(url); calls.push(u.host + u.pathname);
  if (u.host === 'geocoding-api.open-meteo.com') return String(u.searchParams.get('name')).startsWith('없는곳') ? json({}) : json({ results: [{ name: '서울', admin1: '서울특별시', country: '대한민국', latitude: 37.5, longitude: 127 }] });
  if (u.host === 'api.open-meteo.com') return json({ current: { temperature_2m: 3.2, apparent_temperature: 0.5, relative_humidity_2m: 60, precipitation: 0, weather_code: 3, wind_speed_10m: 4 }, daily: { temperature_2m_max: [7], temperature_2m_min: [-1], precipitation_probability_max: [20] } });
  if (u.host === 'air-quality-api.open-meteo.com') return json({ current: { pm10: 45, pm2_5: 40 } });
  if (u.host === 'api-free.deepl.com') {
    if (h.authorization !== 'DeepL-Auth-Key ' + DK) return json({}, 403);
    if (u.pathname === '/v2/usage') return json({ character_count: 1 });
    const b = JSON.parse(init.body); return b.target_lang === 'VI' ? json({}, 400) : json({ translations: [{ text: '[' + b.target_lang + ']' + b.text[0] }] });
  }
  if (u.host === 'papago.apigw.ntruss.com') {
    if (h['X-NCP-APIGW-API-KEY-ID'] !== 'clientid12' || h['X-NCP-APIGW-API-KEY'] !== 'secretsecret34') return json({}, 401);
    const b = JSON.parse(init.body); return json({ message: { result: { translatedText: '(p:' + b.target + ')' + b.text } } });
  }
  return null;
});
ok(gradeOf('pm10', 30) === '좋음' && gradeOf('pm10', 31) === '보통' && gradeOf('pm25', 36) === '나쁨' && gradeOf('pm25', 80) === '매우 나쁨' && gradeOf('pm10', null) === '', '미세먼지 등급(한국 기준)');
// 곳 이름 찾기(실제 Open-Meteo 지오코더가 준 모양): 짧은 이름은 공식 이름으로 먼저 묻고, 산·시골 마을보다 시를 고른다
ok(placeQueries('서울')[0] === '서울특별시' && placeQueries('부산')[0] === '부산광역시' && placeQueries('제주')[0] === '제주시' && placeQueries('강남구')[0] === '서울특별시' && placeQueries('수원')[0] === '수원시' && placeQueries('Seoul').join() === 'Seoul' && placeQueries('포항시').join() === '포항시,포항', '공식 이름으로 먼저 묻는다');
const busan = [{ name: '부산', country_code: 'KR', feature_code: 'MT', latitude: 36.8, longitude: 127.7 }, { name: 'Pusan', country_code: 'KR', feature_code: 'PPL', latitude: 36.1, longitude: 128.9 }];
ok(pickPlace(busan, true).feature_code === 'PPL', '산(MT)은 고르지 않는다');
const dae = [{ name: '대구', country_code: 'KP', feature_code: 'PPL', latitude: 38, longitude: 127, population: 5000 }, { name: '대구', country_code: 'KR', feature_code: 'PPL', latitude: 35, longitude: 127 }];
ok(pickPlace(dae, true).country_code === 'KR' && pickPlace(dae, false).country_code === 'KP', '한글이면 한국을 앞에, 인구순');
ok(pickPlace([{ name: 'x', feature_code: 'PASS', latitude: 1, longitude: 1 }], true) === null && pickPlace(null, true) === null, '고를 게 없으면 null');
let r = await call('/connections/weather', { place: '서울' });
ok(r.j.place === '서울' && r.j.temp === 3.2 && r.j.sky === '흐림' && r.j.max === 7 && r.j.pm10Grade === '보통' && r.j.pm25Grade === '나쁨', '날씨와 미세먼지, 연결 없이');
r = await call('/connections/weather', { place: '없는곳' }); ok(r.j.error === 'nofound', '못 찾는 곳');
r = await call('/connections/weather', { place: '  ' }); ok(r.s === 400, '빈 곳 이름');
// 번역
r = await call('/connections/translate', { text: '안녕', target: 'en' }); ok(r.j.error === 'unlinked', '키가 없으면 안 한다');
r = await call('/connections/put', { service: 'deepl', token: '00000000-0000-0000-0000-000000000000:fx' }); ok(r.j.error === 'rejected', '틀린 DeepL 키');
r = await call('/connections/put', { service: 'deepl', token: DK }); ok(r.j.ok && r.j.label === 'DeepL 무료', 'DeepL 연결');
r = await call('/connections/put', { service: 'papago', token: 'clientid12:wrongsecret99' }); ok(r.j.error === 'rejected', '틀린 Papago 키');
r = await call('/connections/put', { service: 'papago', token: PK }); ok(r.j.ok, 'Papago 연결');
ok(!JSON.stringify(db.taloric_connections).includes(DK) && !JSON.stringify(db.taloric_connections).includes('secretsecret34'), '키는 암호문');
r = await call('/connections/translate', { text: '안녕하세요', target: 'en' }); ok(r.j.ok && r.j.engine === 'deepl' && r.j.text === '[EN-US]안녕하세요', '기본은 DeepL');
r = await call('/connections/translate', { text: '안녕', target: 'vi' }); ok(r.j.ok && r.j.engine === 'papago', 'DeepL 이 못 하는 말은 Papago');
r = await call('/connections/translate', { text: '안녕', target: 'ja', engine: 'papago' }); ok(r.j.engine === 'papago' && r.j.text === '(p:ja)안녕', '엔진을 말하면 그것으로');
r = await call('/connections/translate', { text: 'x'.repeat(5001), target: 'en' }); ok(r.j.error === 'long', '5000자 초과');
r = await call('/connections/translate', { text: '안녕', target: 'xx' }); ok(r.s === 400, '모르는 언어');
await call('/connections/remove', { service: 'deepl' }); r = await call('/connections/translate', { text: '안녕', target: 'en' }); ok(r.j.engine === 'papago', 'DeepL 을 지우면 Papago');
console.log('weatherconn.test.mjs OK (' + n + ')');
