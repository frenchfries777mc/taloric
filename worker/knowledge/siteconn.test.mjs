// 실행: node worker/knowledge/siteconn.test.mjs   (Supabase 는 가짜. 실제로는 아무데도 부르지 않는다)
// Taloric 전용 사이트 읽기 통로: 로그인 필수, 누구인지는 토큰의 id 하나뿐, 종류 제한, 사이트 계정이 아니면 unlinked, 한도, 토큰·키 비노출.
import assert from 'node:assert';
import { call, install, json, uid, env } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const rpcs = [];
install(async (url, init, body, h) => {
  if (!/\/rest\/v1\/rpc\/taloric_site_(read|recap)$/.test(url)) return null;
  rpcs.push({ body, key: h.authorization, fn: url.split('/rpc/')[1] });
  if (h.authorization !== 'Bearer ' + env.SUPABASE_SERVICE_KEY) return json({ message: 'denied' }, 401);
  if (unl) return json(null);
  return json({ coins: 120, streak: 6, kind: body.p_kind });
});
let unl = false;
let r = await call('/connections/siteread', { kind: 'today' }, '');
ok(r.s === 401, '로그인 없이는 못 받는다');
r = await call('/connections/siteread', { kind: 'today' });
ok(r.s === 200 && r.j.kind === 'today' && r.j.data.coins === 120 && rpcs.length === 1, '오늘 요약');
ok(rpcs[0].body.p_uid === uid && rpcs[0].key === 'Bearer ' + env.SUPABASE_SERVICE_KEY, '로그인 토큰이 확인한 id 로만, 서비스 키로 부른다');
r = await call('/connections/siteread', { kind: 'today', uid: '00000000-0000-4000-8000-0000000000aa', p_uid: 'x' });
ok(rpcs[1].body.p_uid === uid, '본문에 남의 id 를 넣어도 쓰지 않는다');
r = await call('/connections/siteread', { kind: 'secrets' }); ok(r.s === 400 && rpcs.length === 2, '모르는 종류는 DB 를 부르지 않는다');
r = await call('/connections/siteread', {}); ok(r.s === 400, '종류 없음');
unl = true; r = await call('/connections/siteread', { kind: 'coins' }); ok(r.s === 200 && r.j.error === 'unlinked' && !r.j.data, '사이트 계정이 아니면 unlinked'); unl = false;
for (const k of ['coins', 'apps', 'live']) { r = await call('/connections/siteread', { kind: k }); ok(r.s === 200 && r.j.data.kind === k, k + ' 읽기'); }
ok(!JSON.stringify(r.j).includes('sb_secret') && !JSON.stringify(r.j).includes('TESTKEY'), '응답에 서비스 키가 없다');
// 기록 포스터: 기간(days)을 받아 taloric_site_recap 으로. 기간은 0~365 정수만.
const before = rpcs.length;
r = await call('/connections/siteread', { kind: 'recap', days: 14 });
ok(r.s === 200 && rpcs.length === before + 1 && rpcs[before].fn === 'taloric_site_recap' && rpcs[before].body.p_days === 14 && rpcs[before].body.p_uid === uid, '기간을 담아 recap 함수로 부른다');
r = await call('/connections/siteread', { kind: 'recap' }); ok(r.s === 200 && rpcs[rpcs.length - 1].body.p_days === 30, '기간을 안 주면 30일');
for (const bad of [-1, 366, 1.5, '7', null]) { const c0 = rpcs.length; r = await call('/connections/siteread', { kind: 'recap', days: bad }); ok(r.s === 400 && rpcs.length === c0, '나쁜 기간은 DB 를 부르지 않는다: ' + bad); }
let lim; for (let i = 0; i < 25; i++) lim = await call('/connections/siteread', { kind: 'today' }); ok(lim.s === 429, '1분 20번 한도');
console.log('siteconn.test.mjs OK (' + n + ')');
