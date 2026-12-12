'use strict';
// node test/move-to-oracle.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const { copy, verify } = require('../knowledge/move-to-oracle');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const docs = [1, 2, 3].map((i) => ({ id: 'd' + i, category: 'wikipedia', title: 'T' + i, url: 'u', lang: 'ko', license: 'L', content_hash: 'h' + i }));
  const get = async (path) => {
    if (path.startsWith('kb_docs?')) return docs;
    const m = /doc_id=eq\.(d\d)/.exec(path);
    if (m) return m[1] === 'd3' ? [{ idx: 0, heading: '', text: 'x', embedding256: null }] : [{ idx: 0, heading: 'h', text: 'a', embedding256: '[1,2]' }, { idx: 1, heading: 'h', text: 'b', embedding256: '[3,4]' }];
    throw new Error('? ' + path);
  };
  const up = [];
  const oracle = { listHashes: async () => new Map([['d1', 'h1']]), upsertDoc: async (d, c) => { up.push([d.id, c.length]); }, dbBytes: async () => 1000 };
  let s = await copy({ get, oracle, log() {} }, ['wikipedia'], { dryRun: true });
  ok(s.docs === 3 && s.already === 1 && s.wouldCopy === 2 && up.length === 0, '시험 실행은 아무것도 안 올린다');
  s = await copy({ get, oracle, log() {} }, ['wikipedia'], {});
  ok(up.length === 1 && up[0][0] === 'd2' && up[0][1] === 2 && s.copied === 1 && s.chunks === 2, '지문이 같은 글은 건너뛰고 나머지만 올린다');
  ok(s.noVector === 1 && s.errors.length === 1, '벡터 없는 글은 올리지 않고 오류로 센다');
  const base = { sbCounts: async () => ({ wikipedia: { docs: 3, chunks: 6 } }), oracleCounts: async () => ({ wikipedia: { docs: 3, chunks: 6 } }), sampleVectors: async () => ['[1]', '[2]'] };
  const row = (d, i, c) => ({ doc_id: d, idx: i, category: c || 'wikipedia' });
  let r = await verify({ ...base, sbMatch: async () => [row('a', 0), row('b', 1)], oracleMatch: async () => [row('x', 0, 'game'), row('a', 0), row('b', 1)] }, ['wikipedia'], {});
  ok(r.countsOk && r.overlap === 1 && r.top1Same === 0, '다른 분류가 끼어도 같은 분류 결과끼리 비교한다(상위 1등은 다름으로 센다)');
  r = await verify({ ...base, oracleCounts: async () => ({ wikipedia: { docs: 3, chunks: 5 } }), sbMatch: async () => [row('a', 0)], oracleMatch: async () => [row('z', 0)] }, ['wikipedia'], {});
  ok(!r.countsOk && r.overlap === 0, '조각 수가 다르면 실패');
  console.log('move-to-oracle: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
