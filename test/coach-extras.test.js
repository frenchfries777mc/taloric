'use strict';
// 실행: node test/coach-extras.test.js   (코치 길에 얹은 두 카드: 기록 포스터·패치 영향이 코치 계산보다 뒤에 오고, 서로 헷갈리지 않고, 붙이기가 맞는 쪽으로 가는지)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
globalThis.TaloricAuth = { state: () => ({ signedIn: false }), token: async () => '' };
globalThis.fetch = async () => new Response('{}', { status: 404 });
require('../js/coach-calc.js'); require('../js/rank-calc.js'); require('../js/patchfx.js'); require('../js/recap.js');
const Co = require('../js/coach.js');
(async () => {
  ok(Co.wants('내 기록 포스터 만들어 줘') && Co.wants('그사이 패치 뭐 바뀌었어?') && Co.wants('실버까지 몇 판 남았어?'), '세 종류 모두 코치 길 후보');
  ok(!Co.wants('스틱시움이 뭐야?'), '일반 질문은 아니다');
  // 포스터 질문은 로그인 전이면 로그인 단추 카드
  let r = await Co.answer('내 기록 포스터 만들어 줘');
  ok(r && r.extra && r.extra.kind === 'action' && r.extra.action === 'login', '포스터: 로그인 전 안내');
  // 코치 계산 질문은 코치가 먼저 받는다(포스터·패치로 새지 않는다)
  r = await Co.answer('실버까지 몇 판 남았어?');
  ok(r && !r.extra && /연동|로그인/.test(r.lead), '코치 계산은 코치가 한다');
  // attachExtra: 모듈로 나눠 준다
  const got = [];
  globalThis.TaloricRecap.attach = (nd, d) => { got.push(['recap', d]); return {}; };
  globalThis.TaloricPatchFx.attach = (nd, d) => { got.push(['patch', d]); return {}; };
  globalThis.TaloricFF777 = { attachAction: (nd, a) => { got.push(['act', a]); return {}; } };
  Co.attachExtra({}, { kind: 'recap', data: 1 }); Co.attachExtra({}, { kind: 'patch', data: 2 }); Co.attachExtra({}, { kind: 'action', action: 'link' }, () => {}); Co.attachExtra({}, { kind: 'zzz' }); Co.attachExtra({}, null);
  ok(got.length === 3 && got[0][0] === 'recap' && got[1][0] === 'patch' && got[2][1] === 'link', '붙이기는 종류별로 간다');
  console.log('coach-extras.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
