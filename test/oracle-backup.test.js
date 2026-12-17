'use strict';
// node test/oracle-backup.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const zlib = require('zlib');
const B = require('../knowledge/oracle-backup');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const mk = (i) => ({ id: 'd' + String(i).padStart(3, '0'), title: 'T' + i, url: 'u', category: 'wikipedia', lang: 'ko', license: 'L', content_hash: 'h' + i, chunks: [{ idx: 0, heading: 'h', text: '본문' + i, embedding: '[1,2]' }, { idx: 1, heading: '', text: 'b', embedding: '[3,4]' }] });
  const all = Array.from({ length: 5 }, (_, i) => mk(i));
  const files = new Map();
  const deps = {
    exportPage: async (after) => { const rows = all.filter((d) => d.id > after).slice(0, 2); return { docs: rows, next: rows.length === 2 ? rows[1].id : null }; },
    put: async (name, buf) => { files.set(name, Buffer.from(buf)); }, get: async (name) => files.get(name), list: async () => [...files.keys()],
    remove: async (names) => names.forEach((x) => files.delete(x)), log() {}
  };
  const m = await B.backup(deps, '2026-12-20');
  ok(m.docs === 5 && m.chunks === 10 && m.parts.length === 1 && files.has('2026-12-20/manifest.json'), '백업: 글 5, 조각 10, 파일 1개와 manifest');
  await B.backup(deps, '2026-12-27'); const m3 = await B.backup(deps, '2027-01-03');
  ok(m3.pruned && m3.pruned[0] === '2026-12-20' && ![...files.keys()].some((k) => k.startsWith('2026-12-20/')) && [...files.keys()].some((k) => k.startsWith('2027-01-03/')), '가장 최근 2벌만 남긴다');
  const up = [];
  const s = await B.restore({ ...deps, upsertDoc: async (d, c) => { up.push([d.id, c.length, c[0].embedding256]); } }, '2027-01-03', {});
  ok(s.docs === 5 && s.chunks === 10 && up.length === 5 && up[0][2] === '[1,2]' && !s.errors.length, '복원: 글을 다시 넣고 벡터를 embedding256 으로 넘긴다');
  const dry = []; const s2 = await B.restore({ ...deps, upsertDoc: async () => { dry.push(1); } }, '2027-01-03', { dryRun: true });
  ok(s2.docs === 5 && !dry.length, '시험 복원은 아무것도 안 넣는다');
  files.set('2027-01-03/part-001.jsonl.gz', zlib.gzipSync('x\n'));
  let bad = false; try { await B.restore({ ...deps, upsertDoc: async () => {} }, '2027-01-03', {}); } catch (e) { bad = /지문/.test(e.message); }
  ok(bad, '파일이 바뀌면 지문 검사에서 멈춘다');
  const big = Array.from({ length: 4 }, () => require('crypto').randomBytes(14 * 1048576).toString('base64'));
  const parts = B.pack(big); ok(parts.length >= 2 && parts.every((p) => p.length <= 49 * 1048576), '49MB 를 넘으면 반으로 나눈다');
  let empty = false; try { await B.backup({ ...deps, exportPage: async () => ({ docs: [], next: null }) }, '2028-01-01'); } catch (e) { empty = true; } ok(empty, '글이 하나도 없으면 백업하지 않는다');
  const left = new Map(); let over = false;
  try { await B.backup({ ...deps, maxTotal: 50, put: async (nm, b) => left.set(nm, b), remove: async (ns) => ns.forEach((x) => left.delete(x)) }, '2029-01-01'); } catch (e) { over = /한도/.test(e.message); }
  ok(over && left.size === 0, '한도를 넘으면 올린 조각을 지우고 멈춘다');
  console.log('oracle-backup: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
