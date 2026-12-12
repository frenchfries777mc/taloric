'use strict';
// node test/gamedocs.test.js  (바깥에 접속하지 않는다. 임시 폴더의 가짜 자료를 쓴다)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../knowledge/gamedocs/lib');
const C = require('../knowledge/gamedocs/collect');
const I = require('../knowledge/gamedocs/ingest');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const LONG = '캐릭터의 체력은 3326이고 한 발 피해는 384입니다. '.repeat(10);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gamedocs-'));
const put = (rel, text) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const GUIDE = '# 아일포트 정리\n\n머리말입니다. ' + LONG + '\n\n## 1. 배 3종\n\n' + LONG + '\n\n## 2. 선체\n\n짧은 절\n\n## 3. 호위\n\n```\n# 코드 안의 # 제목은 제목이 아니다\n```\n' + LONG + '\n\n### 3.1 세부\n\n' + LONG + '\n';
put('a/combat-guide.md', GUIDE);
put('b/combat-guide.md', GUIDE);                       // 같은 이름은 한 번만
put('c/unknown-file.md', '# 모르는 파일\n\n## x\n\n' + LONG);   // 목록에 없는 파일은 읽지 않는다
put('d/crownenvoy-guide.md', '# 크라운\n\n## 큰 절\n\n' + Array.from({ length: 80 }, (_, i) => '문단 ' + i + ' ' + LONG).join('\n\n') + '\n');
put('e/stickseum-1.1-character-data.md', '# 스틱\n\n## 키 abc\n\nsk-abcdefghijklmnopqrstuvwxyz0123456789 ' + LONG + '\n');
put('f/kitchendefense-guide-2026-11-29.md', '# 주방\n\n## 8. 종합 공략 (추정)\n\n' + '이 부분은 (추정) 입니다. ' + LONG + '\n');
put('g/IRONLINE_AI_REFERENCE.md', '# 아이언라인\n\n## 3. 무기 5종\n\n' + LONG + '\n');
put('g/ironline_data.json', '{"x":1}');
const plan = () => C.run({ dir: tmp });
const mkDeps = (o) => { const up = []; return { up, deps: { existing: new Set(), embed256: async (xs) => xs.map(() => [0.5, 0.5, 0.5, 0.5]), upsert: async (d, c) => { up.push({ d, c }); }, dbBytes: async () => 150 * MB, lib: L, ...(o || {}) } }; };

(async () => {
  await t('sections ignores # inside code fences', () => { const s = L.sections('# t\n\n## a\nx\n```\n## 가짜\n```\n## b\ny', 2); assert.deepStrictEqual(s.map((x) => x.title), ['', 'a', 'b']); });
  await t('reads only known files, once each, per game', async () => {
    const p = await plan(); assert.deepStrictEqual(p.files.map((f) => f.game).sort(), ['crownenvoy', 'ironline', 'isleport', 'kitchendefense', 'stickseum']);
    assert.ok(p.items.every((x) => !/모르는 파일/.test(x.title)));
  });
  await t('docs: game name in title, game page url, own-material license, category source', async () => {
    const p = await plan(); const x = p.items.find((i) => i.id.startsWith('gamesrc/isleport/1-'));
    assert.ok(x.title.startsWith('아일포트(Isleport) 자료: 1. 배 3종')); assert.strictEqual(x.url, 'https://frenchfries777.com/games/isleport/'); assert.strictEqual(x.license, 'Frenchfries777 자체 자료'); assert.strictEqual(x.source, 'isleport');
  });
  await t('short section is merged into previous doc, not lost; ### becomes ## heading', async () => {
    const p = await plan(); const b = p.items.find((i) => i.id.startsWith('gamesrc/isleport/1-')); assert.ok(b.text.includes('## 2. 선체') && b.text.includes('짧은 절'));
    const h = p.items.find((i) => i.id.startsWith('gamesrc/isleport/3-')); assert.ok(/^## 3\.1 세부$/m.test(h.text) && h.text.includes('# 코드 안의 # 제목'));
  });
  await t('big section is split into numbered parts under the cap', async () => {
    const p = await plan(); const parts = p.items.filter((i) => i.source === 'crownenvoy'); assert.ok(parts.length >= 3 && parts.every((x) => x.text.length <= L.MAXDOC + 2000)); assert.ok(/\(1\/\d+\)$/.test(parts[0].title));
  });
  await t('guess marks (추정) stay in title and text', async () => { const p = await plan(); const k = p.items.find((i) => i.source === 'kitchendefense'); assert.ok(/\(추정\)/.test(k.title) && /\(추정\)/.test(k.text)); });
  await t('hash stable and changes with text; summary mentions license', async () => {
    const a = await plan(), b = await plan(); assert.strictEqual(a.hash, b.hash); assert.strictEqual(a.hash, L.planHash(a.items, 500));
    const c = JSON.parse(JSON.stringify(a.items)); c[0].text += '!'; assert.notStrictEqual(L.planHash(c, 500), a.hash); assert.ok(/자체 자료/.test(C.summaryMd(a)) && /지문/.test(C.summaryMd(a)));
  });
  await t('collect fails when nothing read', () => { assert.throws(() => C.run({ dir: path.join(tmp, 'c') }), /하나도/); });
  await t('ingest: category gamesrc, license, 256 only, secrets skipped, existing skipped', async () => {
    const p = await plan(); const first = p.items[0].id; const { deps, up } = mkDeps({ existing: new Set([first]) });
    const s = await I.ingest(p, deps, { approve: p.hash });
    assert.strictEqual(s.secret, 1); assert.strictEqual(s.skippedExisting, 1); assert.strictEqual(s.added, p.items.length - 2);
    const d = up[0]; assert.strictEqual(d.d.category, 'gamesrc'); assert.strictEqual(d.d.license, 'Frenchfries777 자체 자료'); assert.strictEqual(d.c[0].embedding, null);
    assert.ok(!up.some((x) => x.d.id === first) && !up.some((x) => /키-abc/.test(x.d.id)));
  });
  await t('ingest refuses wrong hash, tamper and 85%', async () => {
    const p = await plan(); const a = mkDeps();
    assert.ok(/지문/.test((await I.ingest(p, a.deps, { approve: 'x' })).aborted));
    const bad = JSON.parse(JSON.stringify(p)); bad.items[0].text += '!'; assert.ok(/맞지 않아요/.test((await I.ingest(bad, a.deps, { approve: p.hash })).aborted));
    const b = mkDeps({ dbBytes: async () => 430 * MB }); assert.ok(/85%/.test((await I.ingest(p, b.deps, { approve: p.hash })).aborted)); assert.strictEqual(b.up.length, 0);
  });
  await t('refresh: only changed docs re-embedded, old docs of the same game removed, other games untouched', async () => {
    const p = await plan(); const stick = p.items.filter((x) => x.source === 'stickseum');
    const hashes = new Map(p.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)]));
    hashes.set('gamesrc/stickseum/옛-글', 'old'); hashes.set('gamesrc/otherg/a', 'z'); hashes.set('gamesrc/otherg/b', 'z');
    const changed = p.items.find((x) => x.source === 'isleport'); hashes.set(changed.id, 'stale');
    const removed = []; const { deps, up } = mkDeps({ hashes, existing: new Set(), remove: async (ids) => { removed.push(...ids); return ids.length; } });
    const s = await I.ingest(p, deps, { approve: p.hash, refresh: true });
    assert.ok(!s.aborted, s.aborted); assert.deepStrictEqual(up.map((x) => x.d.id), [changed.id]); assert.strictEqual(s.updated, 1);
    assert.deepStrictEqual(removed, ['gamesrc/stickseum/옛-글']); assert.strictEqual(s.removed, 1);
    assert.ok(stick.length >= 0 && !removed.some((x) => x.startsWith('gamesrc/otherg')));
    assert.ok(/바뀐 글 1/.test(I.summaryMd(s, p.hash, 'x')));
  });
  await t('refresh: dry run and errors do not delete; mass delete is refused', async () => {
    const p = await plan(); const hashes = new Map(p.items.map((x) => [x.id, I.docHash(x.id, x.title, x.text)])); hashes.set('gamesrc/stickseum/옛-글', 'old');
    const rm = []; const a = mkDeps({ hashes, remove: async (ids) => rm.push(...ids) });
    await I.ingest(p, a.deps, { approve: p.hash, refresh: true, dryRun: true }); assert.strictEqual(rm.length, 0);
    hashes.set(p.items[0].id, 'stale'); const c = mkDeps({ hashes, remove: async (ids) => rm.push(...ids), upsert: async () => { throw new Error('boom'); } });
    await I.ingest(p, c.deps, { approve: p.hash, refresh: true }); assert.strictEqual(rm.length, 0);
    const big = new Map(); for (let i = 0; i < 10; i++) big.set('gamesrc/stickseum/old' + i, 'x'); p.items.filter((x) => x.source === 'stickseum').forEach((x) => big.set(x.id, I.docHash(x.id, x.title, x.text)));
    const q = { ...p, items: p.items.filter((x) => x.source === 'stickseum') }; q.hash = L.planHash(q.items, 500);
    const d = mkDeps({ hashes: big, remove: async (ids) => rm.push(...ids) }); const sd = await I.ingest(q, d.deps, { approve: q.hash, refresh: true });
    assert.ok(/너무 많아서/.test(sd.aborted) && rm.length === 0);
  });
  await t('daily: keepMassGone skips deleting that game only, still adds new docs', async () => {
    const p = await plan(); const q = { ...p, items: p.items.filter((x) => x.source === 'stickseum') }; q.hash = L.planHash(q.items, 500);
    const big = new Map(); for (let i = 0; i < 10; i++) big.set('gamesrc/stickseum/old' + i, 'x');
    const rm = []; const d = mkDeps({ hashes: big, remove: async (ids) => rm.push(...ids) });
    const sd = await I.ingest(q, d.deps, { approve: q.hash, refresh: true, keepMassGone: true });
    assert.ok(!sd.aborted, sd.aborted); assert.strictEqual(rm.length, 0); assert.strictEqual(sd.removed, 0); assert.ok(sd.keptScopes && sd.keptScopes.length === 1 && sd.total === 1 && sd.skippedExisting === 0);
  });
  await t('daily: allowMassGone replaces old docs of only the approved game', async () => {
    const p = await plan(); const q = { ...p, items: p.items.filter((x) => x.source === 'stickseum') }; q.hash = L.planHash(q.items, 500);
    const big = new Map(); for (let i = 0; i < 10; i++) big.set('gamesrc/stickseum/old' + i, 'x');
    const rm = []; const d = mkDeps({ hashes: big, remove: async (ids) => rm.push(...ids) });
    await I.ingest(q, d.deps, { approve: q.hash, refresh: true, keepMassGone: true, allowMassGone: 'gamesrc/other/' }); assert.strictEqual(rm.length, 0);
    const e = mkDeps({ hashes: new Map(big), remove: async (ids) => rm.push(...ids) });
    const se = await I.ingest(q, e.deps, { approve: q.hash, refresh: true, allowMassGone: 'gamesrc/stickseum/' });
    assert.ok(!se.aborted, se.aborted); assert.ok(rm.length === 10 && rm.every((id) => id.startsWith('gamesrc/stickseum/old')));
  });
  await t('daily guide names: game found from file name; unknown names ignored; no folder is fine', async () => {
    assert.strictEqual(L.metaFor('/x/seumarena-guide.md').game, 'seumarena'); assert.strictEqual(L.metaFor('/g/guides/Crown-Envoy.md').game, 'crownenvoy'); assert.strictEqual(L.metaFor('/g/guides/stickseum.md').game, 'stickseum');
    assert.strictEqual(L.metaFor('/g/guides/notes.md'), null); assert.strictEqual(L.metaFor('/g/guides/stickseum.json'), null); assert.strictEqual(L.metaFor('/a/combat-guide.md').game, 'isleport');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-')); fs.writeFileSync(path.join(d, 'stickseum.md'), '# 스틱\n\n## 규칙\n\n' + LONG);
    const r = L.fromDir(d); assert.ok(r.items.length >= 1 && r.items.every((x) => x.id.startsWith('gamesrc/stickseum/')));
    const { execFileSync } = require('child_process'); const out = path.join(d, 'out');
    const o1 = execFileSync('node', [path.join(__dirname, '../knowledge/gamedocs/collect.js'), '--dir', path.join(d, 'nope'), '--out', out, '--allow-empty']).toString(); assert.ok(/아직 없어요/.test(o1) && !fs.existsSync(path.join(out, 'plan.json')));
    execFileSync('node', [path.join(__dirname, '../knowledge/gamedocs/collect.js'), '--dir', d, '--out', out, '--allow-empty']); assert.ok(fs.existsSync(path.join(out, 'plan.json')));
  });
  await t('refresh: small growth passes above 70% line, big growth is refused, 85% still stops', async () => {
    const p = await plan(); p.estimate = { ...p.estimate, totalMb: 2 };
    const a = mkDeps({ hashes: new Map(), dbBytes: async () => 371 * MB, remove: async () => 0 }); const s = await I.ingest(p, a.deps, { approve: p.hash, refresh: true, dryRun: true }); assert.ok(!s.aborted, s.aborted);
    const q = { ...p, estimate: { ...p.estimate, totalMb: 30 } }; const b = mkDeps({ hashes: new Map(), dbBytes: async () => 371 * MB, remove: async () => 0 }); assert.ok(/5MB/.test((await I.ingest(q, b.deps, { approve: p.hash, refresh: true, dryRun: true })).aborted));
    const c = mkDeps({ hashes: new Map(), dbBytes: async () => 430 * MB, remove: async () => 0 }); assert.ok(/85%/.test((await I.ingest(p, c.deps, { approve: p.hash, refresh: true })).aborted));
  });
  console.log('gamedocs: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
