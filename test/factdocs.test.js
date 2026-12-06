'use strict';
// node test/factdocs.test.js  (바깥에 접속하지 않는다. docs/facts 의 실제 글을 읽어 모양을 확인한다)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../knowledge/factdocs/lib');
const C = require('../knowledge/factdocs/collect');
const I = require('../knowledge/factdocs/ingest');
const { scanSecrets } = require('../knowledge/lib/validate');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const DIR = path.join(__dirname, '../docs/facts');

(async () => {
  const plan = C.run({ dir: DIR });
  await t('ids unique, fixed license/url, titles start with 자료:, docs not too long', () => {
    assert.ok(plan.items.length >= 60, 'too few fact docs: ' + plan.items.length);
    assert.strictEqual(new Set(plan.items.map((x) => x.id)).size, plan.items.length);
    plan.items.forEach((x) => { assert.ok(/^facts\/[a-z0-9가-힣-]+\/[a-z0-9가-힣-]+$/.test(x.id), x.id); assert.ok(x.title.startsWith('자료: ')); assert.strictEqual(x.license, L.LICENSE); assert.ok(/^https:\/\/frenchfries777\.com\//.test(x.url)); assert.ok(x.text.length <= 6000, x.id + ' too long'); });
  });
  await t('every ## section becomes a doc (nothing silently dropped)', () => {
    let want = 0; fs.readdirSync(DIR).filter((f) => /\.md$/.test(f)).forEach((f) => { want += (fs.readFileSync(path.join(DIR, f), 'utf8').match(/^## /gm) || []).length; });
    assert.strictEqual(plan.items.length, want);
  });
  await t('no fact doc looks like a secret (they would be skipped at ingest)', () => { plan.items.forEach((x) => assert.deepStrictEqual(scanSecrets(x.title + '\n' + x.text), [], x.id)); });
  await t('songs: at least 500 song lines and no long quotation-like lines (facts only, no lyrics)', () => {
    let songs = 0; fs.readdirSync(DIR).filter((f) => /^songs-.*\.md$/.test(f)).forEach((f) => { fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').forEach((ln) => { if (/^- /.test(ln)) { songs++; assert.ok(ln.length <= 330, 'line too long: ' + ln.slice(0, 40)); } }); });
    assert.ok(songs >= 500, 'songs=' + songs);
  });
  await t('estimate stays small (well under the 5MB refresh limit)', () => { assert.ok(plan.estimate.totalMb < 3, 'estimate ' + plan.estimate.totalMb); });
  await t('hash is stable and changes with text', () => {
    assert.strictEqual(plan.hash, C.run({ dir: DIR }).hash); const c = JSON.parse(JSON.stringify(plan.items)); c[0].text += '!'; assert.notStrictEqual(L.planHash(c, 500), plan.hash);
  });
  await t('refresh ingest: category facts, changed docs only, removed doc deleted, mass delete refused', async () => {
    const hashes = new Map(plan.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)]));
    hashes.set('facts/old/gone', 'x'); hashes.set(plan.items[0].id, 'stale');
    const up = [], rm = []; const deps = { hashes, existing: new Set(), lib: L, embed256: async (xs) => xs.map(() => [0.5, 0.5]), upsert: async (d) => { up.push(d); }, remove: async (ids) => { rm.push(...ids); return ids.length; }, dbBytes: async () => 404 * MB };
    const s = await I.ingest(plan, deps, { approve: plan.hash, refresh: true });
    assert.ok(!s.aborted, s.aborted); assert.deepStrictEqual(up.map((d) => d.id), [plan.items[0].id]); assert.strictEqual(up[0].category, 'facts'); assert.deepStrictEqual(rm, ['facts/old/gone']);
    const big = new Map(plan.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)])); for (let i = 0; i < plan.items.length + 5; i++) big.set('facts/z/' + i, 'x');
    const d2 = { ...deps, hashes: big, remove: async () => { throw new Error('should not delete'); } }; assert.ok(/너무 많아서/.test((await I.ingest(plan, d2, { approve: plan.hash, refresh: true })).aborted));
  });
  console.log('factdocs: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
