'use strict';
// node test/hist-backup.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const H = require('../knowledge/hist-backup');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const rows = [{ id: 1, user_id: 'u', kind: 'timed', data: { a: [1, 2, { b: '가' }] }, updated_at: 't1', saved_at: 't2', bytes: 100 }, { id: 2, user_id: 'u', kind: 'timed', data: {}, updated_at: 't1', saved_at: 't2', bytes: 50 }];
  const files = new Map(), inserted = [];
  const deps = { fetchRows: async (ids) => rows.filter((r) => ids.includes(r.id)), put: async (nm, b) => files.set(nm, Buffer.from(b)), get: async (nm) => files.get(nm), now: () => 'T', existingIds: async (ids) => rows.filter((r) => ids.includes(r.id) && r.id === 1).map((r) => ({ id: r.id })), insertRow: async (r) => inserted.push(r.id) };
  const r = await H.backup(deps, [1, 2]);
  ok(r.rows === 2 && r.bytesField === 150 && files.has(r.name) && r.sha256.length === 64, '백업: 행 2개, bytes 합 150, 파일과 지문');
  let bad = false; try { await H.backup(deps, [1, 2, 3]); } catch (e) { bad = /달라요/.test(e.message); } ok(bad, '요청한 행이 다 없으면 멈춘다');
  const d = await H.restore(deps, r.name, { dryRun: true }); ok(d.inFile === 2 && d.alreadyThere === 1 && d.wouldRestore === 1 && !inserted.length, '시험 복원은 안 넣고 센다');
  const x = await H.restore(deps, r.name, {}); ok(x.restored === 1 && inserted[0] === 2, '복원은 이미 있는 id 는 건너뛴다');
  console.log('hist-backup: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
