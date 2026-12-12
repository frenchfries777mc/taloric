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
  const sbDocs = [{ id: 'a', content_hash: 'h' }, { id: 'b', content_hash: 'h' }];
  const base = { sbDocs: async () => sbDocs, oracleHashes: async () => new Map([['a', 'h'], ['b', 'h'], ['extra', 'x']]), oracleChunkCounts: async () => ({ a: 2, b: 3, extra: 9 }), sbChunkTotal: async () => 5, sampleVectors: async () => ['[1]', '[2]'] };
  const row = (d, i) => ({ doc_id: d, idx: i });
  let r = await verify({ ...base, sbMatch: async () => [row('a', 0), row('b', 1)], oracleMatch: async () => [row('extra', 0), row('a', 0), row('b', 1)] }, ['wikipedia'], {});
  ok(r.countsOk && r.overlap === 1 && r.top1Same === 1 && r.oracleOnlyDocs === 1, 'Oracle 에만 있는 다른 글은 빼고 같은 글 안에서 비교한다');
  r = await verify({ ...base, sbChunkTotal: async () => 6, sbMatch: async () => [row('a', 0)], oracleMatch: async () => [row('z', 0)] }, ['wikipedia'], {});
  ok(!r.countsOk && r.overlap === 0, '조각 수가 다르면 실패');
  r = await verify({ ...base, oracleHashes: async () => new Map([['a', 'OLD']]), sbMatch: async () => [], oracleMatch: async () => [] }, ['wikipedia'], {});
  ok(!r.countsOk && r.missing === 1 && r.hashDiff === 1, '빠진 글, 지문이 다른 글을 센다');
  console.log('move-to-oracle: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
