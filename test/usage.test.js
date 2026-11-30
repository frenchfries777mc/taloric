'use strict';
// 실행: node test/usage.test.js   (설정 > 계정의 "오늘 남은 양": 비율 계산, 서버 응답 읽기, 관리자 ∞, 실패하면 숨김)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const U = require('../js/usage.js');

ok(U.pct(0.7) === 70 && U.pct(1) === 100 && U.pct(0.5) === 50, '비율을 퍼센트로');
ok(U.pct(0) === 0 && U.pct(-1) === 0, '다 쓰면 0%');
ok(U.pct(0.001) === 1, '조금이라도 남았으면 0%로 보이지 않는다');
ok(U.pct(5) === 100, '1을 넘어도 100%');
ok(U.pct('x') === null && U.pct(undefined) === null && U.pct(NaN) === null, '숫자가 아니면 모름');
ok(U.level(100) === 'ok' && U.level(21) === 'ok' && U.level(20) === 'low' && U.level(1) === 'low' && U.level(0) === 'out', '20% 이하 노랑, 0% 빨강');

let v = U.parse({ me: { left: 0.84, tier: 'user' } }, false);
ok(v && v.pct === 84 && v.text === '84%' && v.level === 'ok' && !v.inf, 'ff-ai me.left 를 읽는다');
ok(U.label(v) === '오늘 84% 남음', '읽어 주는 글');
v = U.parse({ me: { left: 0 } }, false);
ok(v.pct === 0 && v.level === 'out', '0 이면 빨강');
v = U.parse({ me: { left: 0.1 } }, true);
ok(v.inf && v.text === '∞' && v.pct === 100 && U.label(v) === '오늘 제한 없음', '관리자는 ∞');
ok(U.parse(null, false) === null && U.parse({}, false) === null && U.parse({ me: {} }, false) === null && U.parse({ me: 'x' }, false) === null && U.parse('x', false) === null, '모르는 모양이면 숨김');

const cfg = { agentUrl: 'https://ai.example/', knowledgeUrl: 'https://kb.example' };
const mk = (map) => { const calls = []; const f = (url, init) => { calls.push([url, init.headers.authorization]); const r = map(url); return r instanceof Error ? Promise.reject(r) : Promise.resolve(r); }; f.calls = calls; return f; };
const res = (body, okk = true) => ({ ok: okk, json: () => Promise.resolve(body) });

(async () => {
  let f = mk((u) => u.startsWith('https://ai.example') ? res({ me: { left: 0.42 } }) : res({ admin: false }));
  v = await U.fetchUsage(cfg, 'tok', f);
  ok(v.pct === 42 && f.calls.every((c) => c[1] === 'Bearer tok'), '토큰을 붙여 두 곳에 묻고 비율을 돌려준다');
  ok(f.calls.some((c) => c[0] === 'https://ai.example') && f.calls.some((c) => c[0] === 'https://kb.example/admin/overview?probe=1'), '주소 모양');

  f = mk((u) => u.startsWith('https://ai.example') ? res({ me: { left: 0.2 } }) : res({ admin: true }));
  v = await U.fetchUsage(cfg, 'tok', f);
  ok(v.inf, '관리자 확인되면 ∞');

  f = mk((u) => u.startsWith('https://ai.example') ? res({}, false) : res({ admin: false }, false));
  ok(await U.fetchUsage(cfg, 'tok', f) === null, '서버가 실패하면 null(줄 숨김)');
  f = mk(() => new Error('net'));
  ok(await U.fetchUsage(cfg, 'tok', f) === null, '네트워크 오류도 null');
  f = mk((u) => u.startsWith('https://ai.example') ? res({ me: { left: 0.6 } }) : new Error('net'));
  ok((await U.fetchUsage(cfg, 'tok', f)).pct === 60, '관리자 확인이 실패해도 일반 값은 보인다');
  f = mk(() => res({}));
  ok(await U.fetchUsage(cfg, '', f) === null && f.calls.length === 0, '토큰이 없으면 묻지 않는다');
  ok(await U.fetchUsage({}, 'tok', f) === null, '주소가 없으면 묻지 않는다');
  console.log('usage.test.js: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
