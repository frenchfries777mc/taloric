'use strict';
// 실행: node test/ffaccount.test.js   (Frenchfries777 계정 로그인: 이메일 꼴, 비밀번호 변형, 틀림 막기, 프로필, 그리고 auth.js 의 로그인 흐름. Supabase 는 가짜)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const F = require('../js/ffaccount.js');

// 아이디
ok(F.idOk('fry_01') && F.idOk('ABC') && !F.idOk('ab') && !F.idOk('a'.repeat(17)) && !F.idOk('') && !F.idOk(null), '아이디 길이 3~16');
ok(F.idLocal(' Fry 01! ') === 'fry01', '아이디는 소문자·영문숫자·_ 만');
const em = F.emails('Fry_01');
ok(em[0] === 'fry_01@frenchfries777.com' && em.includes('fry_01@arenaclash.local') && em.includes('fry_01@dumbduck.local') && em.length === 3, '새 주소를 먼저, 예전 꼬리도 시도');

// 비밀번호 변형
ok(F.pwVariants('abc').length === 1, '평범한 비밀번호는 한 가지');
const pv = F.pwVariants('a₩b​ ');
ok(pv[0] === 'a₩b​ ' && pv.includes('a₩b') && pv.includes('a\\b') && pv.length <= 6 && new Set(pv).size === pv.length, '₩↔\\ 와 보이지 않는 글자 변형, 중복 없음');

// 틀림 막기
const mem = {}; const store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
let t = 1e6;
for (let i = 0; i < 4; i++) F.lockFail(store, t + i);
ok(F.lockLeft(store, t + 10) === 0, '4번까지는 안 막힘');
F.lockFail(store, t + 5);
ok(F.lockLeft(store, t + 10) > 290000 && F.lockLeft(store, t + 400000) === 0, '5번째에 5분 막고 지나면 풀림');
ok(/5분/.test(F.lockText(300000)) && /30초/.test(F.lockText(30000)), '안내 글');
F.lockClear(store); ok(F.lockLeft(store, t + 10) === 0, '성공하면 초기화');
F.lockFail(store, 1); F.lockFail(store, 2); F.lockFail(store, 1e9); F.lockFail(store, 1e9 + 1); F.lockFail(store, 1e9 + 2);
ok(F.lockLeft(store, 1e9 + 3) === 0, '5분 지난 실패는 세지 않음');
const broken = { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } };
F.lockFail(broken); ok(F.lockLeft(broken) === 0, '저장소가 막혀도 오류 없이 동작');

// 프로필
ok(F.avatarUrl('stk_red') === 'https://frenchfries777.com/games/avatars/stk_red.png' && F.avatarUrl('fries') === 'https://frenchfries777.com/games/avatars/fries.svg', '사진 주소(게임 캐릭터는 png)');
ok(F.avatarUrl('../x') === '' && F.avatarUrl('a b') === '' && F.avatarUrl('') === '' && F.avatarUrl(null) === '' && F.avatarUrl('x"onerror') === '', '이상한 사진 이름은 버림');
const u = { id: 'u1', email: 'fry_01@frenchfries777.com', user_metadata: {} };
let p = F.profileOf(u, { username: 'fry_01', display_name: '감자튀김', stats: { avatar: { bg: '#112233', color: 'red' } } }, 'stk_red');
ok(p.ff && p.name === '감자튀김' && p.avatar.endsWith('stk_red.png') && p.bg === '#112233' && p.color === '#3fe0c5', '닉네임·사진·색(이상한 색은 기본)');
p = F.profileOf(u, { username: 'fry_01', display_name: '' }, null);
ok(p.name === 'fry_01' && p.avatar === '', '닉네임이 비면 아이디, 사진 없으면 빈 값');
p = F.profileOf({ id: 'g1', email: 'someone@gmail.com', user_metadata: { full_name: '홍길동' } }, null, null);
ok(!p.ff && p.name === '홍길동', '구글 계정은 구글 이름');
p = F.profileOf({ id: 'g2', email: 'private@gmail.com', user_metadata: {} }, null, null);
ok(p.name === '', '이름이 없으면 이메일을 보여 주지 않는다');
p = F.profileOf(u, null, null); ok(p.ff && p.name === '', '프로필 줄이 없어도 아이디 계정은 알아본다');
ok(F.initial('감자') === '감' && F.initial('abc') === 'A' && F.initial('') === '?' && F.initial('😀x') === '😀', '첫 글자');

// ---- auth.js 흐름 ----
globalThis.window = globalThis;
globalThis.TaloricFF = F;
const docL = {}; globalThis.document = { addEventListener: (e, f) => { docL[e] = f; }, visibilityState: 'visible', createElement: () => ({}), head: { appendChild() {} } };
globalThis.localStorage = store;
globalThis.location = { search: '', hash: '', origin: 'https://taloric.frenchfries777.com', pathname: '/' };
let attempts = [], listeners = [], users = { 'fry_01@frenchfries777.com': { pw: 'secret-pass-1', id: 'u-ff' }, 'old_1@arenaclash.local': { pw: 'oldpass-123', id: 'u-old' } };
let throttled = false, tables = { profiles: { 'u-ff': { username: 'fry_01', display_name: '감자튀김', stats: { avatar: { bg: '#112233', color: '#ff0000' } } } }, ff_avatar: { 'u-ff': 'stk_red' } };
let session = null;
const q = (table) => { const o = { _id: null, select() { return o; }, eq(_c, v) { o._id = v; return o; }, limit() { return Promise.resolve({ data: tables[table][o._id] ? [{ pick: tables[table][o._id] }] : [] }); }, maybeSingle() { return Promise.resolve({ data: tables[table][o._id] || null }); } }; return o; };
const client = {
  auth: {
    onAuthStateChange(f) { listeners.push(f); },
    getSession: async () => ({ data: { session } }),
    signInWithPassword: async ({ email, password }) => {
      attempts.push([email, password]);
      if (throttled) return { error: { status: 429, message: 'rate limit' } };
      const a = users[email];
      if (a && a.pw === password) { session = { access_token: 'a.b.c', user: { id: a.id, email, user_metadata: {} } }; return { data: { session } }; }
      return { error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } };
    },
    signOut: async () => { session = null; }
  },
  from: (t) => q(t)
};
globalThis.supabase = { createClient: () => client };
require('../js/auth.js');
const A = globalThis.TaloricAuth;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  ok(!A.state().signedIn && A.state().name === '', '처음엔 로그아웃');
  let seen = 0; A.onChange(() => { seen++; });
  await A.loginFF('fry_01', 'secret-pass-1');
  ok(A.state().signedIn && A.state().ff && attempts.length === 1 && attempts[0][0] === 'fry_01@frenchfries777.com', '새 주소로 한 번에 성공');
  await wait(20);
  const s = A.state();
  ok(s.name === '감자튀김' && s.avatar.endsWith('stk_red.png') && s.bg === '#112233' && s.color === '#ff0000', '닉네임과 사진이 따라온다: ' + JSON.stringify(s));
  ok(seen >= 2, '로그인과 프로필 불러오기가 각각 화면에 알려진다');
  ok((await A.token()) === 'a.b.c', '서버에 보낼 토큰은 구글 로그인과 같은 자리');
  await A.logout();
  ok(!A.state().signedIn && A.state().name === '' && A.state().avatar === '', '로그아웃하면 이름·사진도 지운다');

  attempts = []; mem['taloric.v1.ffLock'] = undefined; delete mem['taloric.v1.ffLock'];
  await A.loginFF('old_1', 'oldpass-123');
  ok(A.state().signedIn && attempts.length === 2 && attempts[1][0] === 'old_1@arenaclash.local', '예전 이메일 꼬리도 찾아 준다');
  await A.logout(); await wait(5);

  attempts = [];
  let err = null; try { await A.loginFF('fry_01', 'wrong-pass-1'); } catch (e) { err = e; }
  ok(err && /맞지 않아요/.test(err.message) && !A.state().signedIn, '틀리면 안내 글');
  ok(attempts.length === 3, '평범한 비밀번호는 이메일 3가지만 시도: ' + attempts.length);
  for (let i = 0; i < 4; i++) { try { await A.loginFF('fry_01', 'wrong-pass-1'); } catch (e) { err = e; } }
  ok(/너무 많이 틀렸어요/.test(err.message), '5번 틀리면 막는다');
  attempts = []; err = null; try { await A.loginFF('fry_01', 'secret-pass-1'); } catch (e) { err = e; }
  ok(err && attempts.length === 0, '막힌 동안은 서버에 묻지도 않는다');
  delete mem['taloric.v1.ffLock'];
  err = null; try { await A.loginFF('x', 'y'); } catch (e) { err = e; }
  ok(err && attempts.length === 0, '아이디가 너무 짧으면 서버에 묻지 않는다');
  throttled = true; attempts = []; err = null; try { await A.loginFF('fry_01', 'secret-pass-1'); } catch (e) { err = e; }
  ok(err && /너무 많아요/.test(err.message) && attempts.length === 1, '서버가 요청 많다 하면 바로 멈춘다');
  throttled = false;
  console.log('통과 ' + n + '개');
})().catch((e) => { console.error(e); process.exit(1); });
