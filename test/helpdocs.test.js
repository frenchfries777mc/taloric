'use strict';
// node test/helpdocs.test.js  (바깥에 접속하지 않는다. docs/help 의 실제 글을 읽어 모양을 확인한다)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const L = require('../knowledge/helpdocs/lib');
const C = require('../knowledge/helpdocs/collect');
const I = require('../knowledge/helpdocs/ingest');
const { scanSecrets } = require('../knowledge/lib/validate');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const DIR = path.join(__dirname, '../docs/help');

(async () => {
  const plan = C.run({ dir: DIR });
  await t('real help docs: ids unique, titles/license/url fixed, each doc ends up in the plan', () => {
    assert.ok(plan.items.length >= 25, 'too few help docs: ' + plan.items.length);
    assert.strictEqual(new Set(plan.items.map((x) => x.id)).size, plan.items.length);
    plan.items.forEach((x) => { assert.ok(/^help\/[a-z0-9가-힣-]+\/[a-z0-9가-힣-]+$/.test(x.id), x.id); assert.ok(x.title.startsWith('Taloric 사용 안내: ')); assert.strictEqual(x.license, 'Taloric 사용 안내'); assert.ok(/^https:\/\/frenchfries777\.com\//.test(x.url)); assert.ok(x.text.length <= 6000, x.id + ' too long'); });
  });
  await t('every ## section of every help file becomes a doc (nothing silently dropped)', () => {
    let want = 0; fs.readdirSync(DIR).filter((f) => /\.md$/.test(f)).forEach((f) => { want += (fs.readFileSync(path.join(DIR, f), 'utf8').match(/^## /gm) || []).length; });
    assert.strictEqual(plan.items.length, want);
  });
  await t('no help doc looks like a secret (they would be skipped at ingest)', () => { plan.items.forEach((x) => assert.deepStrictEqual(scanSecrets(x.title + '\n' + x.text), [], x.id)); });
  await t('unbuilt features are written as "아직 없어요" (guard against promising what does not exist)', () => {
    const all = plan.items.map((x) => x.title + '\n' + x.text).join('\n');
    ['메일 보내기', '요금제'].forEach((k) => assert.ok(new RegExp(k + '[^\\n]{0,80}(아직|없어요)|아직[^\\n]{0,60}' + k).test(all), k));
    const nl = plan.items.find((x) => /^help\/not-yet\/지금-없는-기능-목록$/.test(x.id)); assert.ok(nl && /아직 없어요/.test(nl.text));
    assert.ok(!plan.items.some((x) => /^help\/not-yet\/게임-동반-ai$/.test(x.id)) || /아직 없어요/.test(plan.items.find((x) => /^help\/not-yet\/게임-동반-ai$/.test(x.id)).text), '만든 기능은 not-yet 에 남기지 않는다');
  });
  await t('built features are not listed as missing (GitHub, 확장, 서버 브라우저, 지켜보기 ...) and have their own help sections', () => {
    const nl = plan.items.find((x) => /^help\/not-yet\/지금-없는-기능-목록$/.test(x.id));
    ['GitHub', '크롬 확장', '브라우저 에이전트', '지켜보기', '맡겨', '예약'].forEach((k) => assert.ok(!nl.text.includes(k), '없는 기능 목록에 만든 기능이 있어요: ' + k));
    ['work/github-작업-pr-열기-합치기-저장소-만들기', 'work/내-크롬-탭-대신-눌러-주기-taloric-손-확장', 'work/설치-없이-눌러-주는-서버-브라우저', 'work/맡겨-두는-일-카드', 'tools/코딩-답의-코드를-실제로-돌려-확인하기', 'personal/예약-정해-둔-시간에-프롬프트-대신-물어보기'].forEach((k) => assert.ok(plan.items.some((x) => x.id === 'help/' + k), k));
  });
  await t('hash is stable and changes with text; summary lists counts', () => {
    assert.strictEqual(plan.hash, C.run({ dir: DIR }).hash); const c = JSON.parse(JSON.stringify(plan.items)); c[0].text += '!'; assert.notStrictEqual(L.planHash(c, 500), plan.hash); assert.ok(/지문/.test(C.summaryMd(plan)));
  });
  await t('missing folder is fine with --allow-empty (nothing planned) but fails without it', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'help-')); const out = path.join(d, 'o');
    const o = execFileSync('node', [path.join(__dirname, '../knowledge/helpdocs/collect.js'), '--dir', path.join(d, 'none'), '--out', out, '--allow-empty']).toString(); assert.ok(/아무것도 바꾸지 않아요/.test(o) && !fs.existsSync(path.join(out, 'plan.json')));
    assert.throws(() => C.run({ dir: path.join(d, 'none') }), /하나도/);
  });
  await t('refresh ingest: category help, changed docs only, deleted file removes its docs, mass delete refused', async () => {
    const hashes = new Map(plan.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)]));
    hashes.set('help/old/gone', 'x'); hashes.set(plan.items[0].id, 'stale');
    const up = [], rm = []; const deps = { hashes, existing: new Set(), lib: L, embed256: async (xs) => xs.map(() => [0.5, 0.5]), upsert: async (d) => { up.push(d); }, remove: async (ids) => { rm.push(...ids); return ids.length; }, dbBytes: async () => 371 * MB };
    const s = await I.ingest(plan, deps, { approve: plan.hash, refresh: true });
    assert.ok(!s.aborted, s.aborted); assert.deepStrictEqual(up.map((d) => d.id), [plan.items[0].id]); assert.strictEqual(up[0].category, 'help'); assert.deepStrictEqual(rm, ['help/old/gone']);
    const big = new Map(plan.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)])); for (let i = 0; i < plan.items.length + 5; i++) big.set('help/z/' + i, 'x');
    const d2 = { ...deps, hashes: big, remove: async () => { throw new Error('should not delete'); } }; assert.ok(/너무 많아서/.test((await I.ingest(plan, d2, { approve: plan.hash, refresh: true })).aborted));
  });
  console.log('helpdocs: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
