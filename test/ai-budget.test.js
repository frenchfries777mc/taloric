'use strict';
// 실행: node test/ai-budget.test.js   (CI 벤치가 하루 무료 AI 몫을 다 쓰지 않게 하는 호출 수 상한)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
process.env.AI_MAX_CALLS = '3';
const B = require('../tools/lib/ai-budget.js');
B._reset();
B.take(); B.take(); B.take(); ok(true, '상한 안은 통과');
let err = ''; try { B.take(); } catch (e) { err = e.message; }
ok(/상한 3번/.test(err), '상한을 넘으면 던진다: ' + err);
B._reset(); B.take(); ok(true, '다시 시작하면 처음부터 센다');
const realFetch = globalThis.fetch;
(async () => {
  globalThis.fetch = async () => ({ json: async () => ({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: [{ sum: { totalNeurons: 2500 } }, { sum: { totalNeurons: 1500 } }] }] } } }) });
  let e2 = ''; try { await B.start('a', 't'); } catch (e) { e2 = e.message; }
  ok(/4000 뉴런/.test(e2), '오늘 이미 3000 넘게 썼으면 시작하지 않는다: ' + e2);
  globalThis.fetch = async () => { throw new Error('net'); };
  ok((await B.start('a', 't')) === null, '읽지 못하면 호출 수 상한만 쓰고 시작한다');
  globalThis.fetch = realFetch;
  console.log('ai-budget ok:', n);
})().catch((e) => { console.error(e); process.exit(1); });
