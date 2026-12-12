'use strict';
// node test/codenotes.test.js  (바깥에 접속하지 않는다. docs/code 의 실제 글을 읽어 모양을 확인한다)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../knowledge/codenotes/lib');
const C = require('../knowledge/codenotes/collect');
const I = require('../knowledge/codenotes/ingest');
const { scanSecrets } = require('../knowledge/lib/validate');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const DIR = path.join(__dirname, '../docs/code');

(async () => {
  const plan = C.run({ dir: DIR });
  await t('ids unique, category code under code/own/, fixed license, titles start with 코딩 자료:', () => {
    assert.ok(plan.items.length >= 150, 'too few docs: ' + plan.items.length);
    assert.strictEqual(L.CATEGORY, 'code');
    assert.strictEqual(new Set(plan.items.map((x) => x.id)).size, plan.items.length);
    plan.items.forEach((x) => { assert.ok(/^code\/own\/[a-z0-9가-힣-]+\/[a-z0-9가-힣-]+$/.test(x.id), x.id); assert.ok(x.title.startsWith('코딩 자료: ')); assert.strictEqual(x.license, L.LICENSE); assert.ok(x.text.length <= 6000, x.id + ' too long'); assert.ok(x.text.length >= 150, x.id + ' too short'); });
  });
  await t('every ## section becomes a doc (nothing silently dropped)', () => {
    let want = 0; fs.readdirSync(DIR).filter((f) => /\.md$/.test(f)).forEach((f) => { want += (fs.readFileSync(path.join(DIR, f), 'utf8').match(/^## /gm) || []).length; });
    assert.strictEqual(plan.items.length, want);
  });
  await t('no doc looks like a secret (they would be skipped at ingest)', () => { plan.items.forEach((x) => assert.deepStrictEqual(scanSecrets(x.title + '\n' + x.text), [], x.id)); });
  await t('estimate stays small (well under the 5MB refresh limit)', () => { assert.ok(plan.estimate.totalMb < 5, 'estimate ' + plan.estimate.totalMb); });
  await t('hash is stable and changes with text', () => {
    assert.strictEqual(plan.hash, C.run({ dir: DIR }).hash); const c = JSON.parse(JSON.stringify(plan.items)); c[0].text += '!'; assert.notStrictEqual(L.planHash(c, 500), plan.hash);
  });
  await t('refresh ingest: category code, changed docs only; MDN/React docs are never deleted', async () => {
    const hashes = new Map(plan.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)]));
    hashes.set('code/own/old/gone', 'x'); hashes.set(plan.items[0].id, 'stale');
    hashes.set('code/mdn/web/javascript', 'm'); hashes.set('code/react/learn', 'r');
    const up = [], rm = []; const deps = { hashes, existing: new Set(), lib: L, embed256: async (xs) => xs.map(() => [0.5, 0.5]), upsert: async (d) => { up.push(d); }, remove: async (ids) => { rm.push(...ids); return ids.length; }, dbBytes: async () => 404 * MB };
    const s = await I.ingest(plan, deps, { approve: plan.hash, refresh: true });
    assert.ok(!s.aborted, s.aborted); assert.deepStrictEqual(up.map((d) => d.id), [plan.items[0].id]); assert.strictEqual(up[0].category, 'code'); assert.deepStrictEqual(rm, ['code/own/old/gone']);
    const wrong = await I.ingest(plan, deps, { approve: 'abc', refresh: true }); assert.ok(/지문/.test(wrong.aborted));
  });
  console.log('codenotes: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
