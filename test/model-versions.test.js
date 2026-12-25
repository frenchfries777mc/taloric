'use strict';
// 실행: node test/model-versions.test.js   (모델 이름의 버전: 한 곳에서 관리, 올리는 규칙)
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const S = require('../tools/models/sync.js'), A = require('../tools/models/auto.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const v = S.load(), r = S.render(v);
  ok(fs.readFileSync(path.join(ROOT, 'js', 'model-versions.js'), 'utf8') === r.client && fs.readFileSync(path.join(ROOT, 'worker', 'knowledge', 'model-versions-data.js'), 'utf8') === r.worker, '사본이 data/model-versions.json 과 달라요: node tools/models/sync.js');
  const MV = require('../js/model-versions.js');
  ok(MV.name('finch') === 'Taloric Finch ' + v.finch && MV.name('metis') === 'Taloric Metis ' + v.metis && MV.name('fledge') === 'Taloric Fledge ' + v.fledge, '화면 이름');
  const W = await import('../worker/knowledge/worker.js');
  ok(W.FINCH_NAME === MV.name('finch') && W.FLEDGE_NAME === MV.name('fledge'), 'Worker 이름');
  const b = S.bump({ metis: '1.9', fledge: '1.0', finch: '1.0', since: 5 }, ['metis', 'fledge']);
  ok(b.metis === '1.10' && b.fledge === '1.1' && b.finch === '1.0' && b.since === 5, '소수 자리 +1');
  const act = (lora, chat) => JSON.stringify({ lora, chat: { lora: chat } }), L = { repo: 'a/b', file: 'adapter.gguf', scale: 1 };
  ok(A.loraApplied(act(null, null), act(L, null)) && A.loraApplied(act(null, null), act(null, L)), '어댑터가 새로 붙으면 Finch');
  ok(!A.loraApplied(act(L, null), act(L, null)) && !A.loraApplied(act(L, null), act(null, null)) && !A.loraApplied('', '{}'), '그대로거나 빼면 안 올림');
  ok(A.loraApplied(act(L, null), act({ ...L, repo: 'a/c' }, null)) === true, '어댑터가 바뀌면 Finch');
  ok(A.decide({ library: false, activeBefore: '', activeAfter: '' }).length === 0, '자료가 쌓여도 손으로 돌리기 전에는 안 올림');
  ok(A.decide({ library: true, activeBefore: act(null, null), activeAfter: act(L, null) }).join() === 'metis,fledge,finch', '손으로 돌리면 Metis·Fledge, 어댑터면 Finch');
  console.log('model-versions ok ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
