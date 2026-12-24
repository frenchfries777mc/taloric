'use strict';
// 실행: node test/router-warm.test.js   (바깥에 접속하지 않는다) 처음 한 말도 전용 계정 사이트 목록을 받은 뒤에 고른다: 「frenchfries777.com 읽어줘」가 대화로 빠지지 않는다
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
let loaded = false, prompts = [];
globalThis.TaloricBrowse = {
  wanted: () => true,
  warm: () => new Promise((res) => setTimeout(() => { loaded = true; res(); }, 30)),   // 서버에서 목록을 받는 데 걸리는 시간
  acctNames: (t) => (loaded && /frenchfries777\.com/.test(t) ? ['FF777'] : [])
};
globalThis.TaloricAgent = { pick: async (p) => { prompts.push(p); return '{"route":"webact"}'; } };   // 기능 고르기는 고른 모델(Metis, pick)이 한다
const R = require('../js/router.js');
(async () => {
  const r = await R.route('frenchfries777.com 읽어줘', [{ role: 'user', text: 'frenchfries777.com 읽어줘' }], null, { mode: 'new' });
  ok(r === 'webact', '고른 길: ' + r);
  if (process.env.D) console.log(prompts);
  ok(prompts.length === 1 && /FF777 에는 Taloric 전용 계정이 있어요/.test(prompts[0]), '첫 말부터 하이쿠에게 「전용 계정이 있다」는 알림이 간다');
  globalThis.TaloricBrowse.warm = () => { throw new Error('x'); };
  R._forget();
  ok((await R.route('frenchfries777.com 읽어줘 2', [], null, { mode: 'new' })) === 'webact', '목록 받기가 실패해도 라우터는 멈추지 않는다');
  console.log('router-warm: ' + n + ' 검사 통과');
})();
