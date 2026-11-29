'use strict';
// node test/codedocs.test.js  (바깥에 접속하지 않는다. 임시 폴더에 가짜 문서를 만들어 쓴다)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../knowledge/codedocs/lib');
const C = require('../knowledge/codedocs/collect');
const I = require('../knowledge/codedocs/ingest');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const LONG = '이 문단은 설명을 충분히 길게 만들기 위한 문장입니다. '.repeat(8);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codedocs-'));
const put = (rel, text) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
put('mdn/web/javascript/reference/global_objects/array/map/index.md', '---\ntitle: Array.prototype.map()\nslug: Web/JavaScript/Reference/Global_Objects/Array/map\npage-type: javascript-instance-method\n---\n\n{{JSRef}}\n\n<!-- 숨은 주석 -->\n\n`map()` 메서드는 {{jsxref("Array")}} 의 모든 요소에 함수를 적용합니다. ' + LONG + '\n');
put('mdn/web/javascript/short/index.md', '---\ntitle: 짧음\nslug: Web/JavaScript/short\n---\n\n짧다\n');
put('mdn/web/javascript/nofront/index.md', '제목 없는 글 ' + LONG);
put('mdn/web/css/color/index.md', '---\ntitle: color\nslug: Web/CSS/color\n---\n\n' + LONG + '\n');
put('mdn/web/webassembly/x/index.md', '---\ntitle: wasm\nslug: Web/WebAssembly/x\n---\n\n' + LONG + '\n');
put('react/learn/state/index.md', '---\ntitle: State 보존\n---\n\nimport Sandpack from "x";\n\n<Note>\n\n주의할 점입니다. ' + LONG + '\n\n</Note>\n\n{/* 주석 */}\n\n```js\nconst [a, setA] = useState(0);\n```\n');
put('react/reference/react/useState.md', '---\ntitle: useState\n---\n\n' + LONG + '\n');

const plan = () => C.run({ mdn: path.join(tmp, 'mdn'), mdnInclude: ['javascript', 'css'], react: path.join(tmp, 'react'), reactInclude: ['learn', 'reference'] });
const mkDeps = (o) => { const up = [], embeds = []; return { up, embeds, deps: { existing: new Set(), embed256: async (xs) => { embeds.push(...xs); return xs.map(() => [0.5, 0.5, 0.5, 0.5]); }, upsert: async (d, c) => { up.push({ d, c }); }, dbBytes: async () => 150 * MB, ...(o || {}) } }; };

(async () => {
  await t('front matter parsed', () => { const r = L.parseFront('---\ntitle: "A: b"\nslug: x/y\n---\n본문'); assert.strictEqual(r.meta.title, 'A: b'); assert.strictEqual(r.meta.slug, 'x/y'); assert.strictEqual(r.body, '본문'); assert.deepStrictEqual(L.parseFront('그냥 글').meta, {}); });
  await t('cleanMdn keeps macro argument, drops others and comments', () => {
    const s = L.cleanMdn('{{JSRef}}\n\n<!-- 주석 -->\n\n{{jsxref("Array")}} 와 {{domxref("Node.x", "표시")}}');
    assert.ok(!s.includes('{{') && !s.includes('주석')); assert.ok(s.startsWith('Array 와 Node.x'));
  });
  await t('cleanReact drops import, capital tags, mdx comments and keeps code', () => {
    const s = L.cleanReact('import X from "x";\n<Note>\n안녕\n</Note>\n{/* c */}\n<div>유지</div>\n```js\nconst a = <B />;\n```');
    assert.ok(!s.includes('import') && !s.includes('<Note>') && !s.includes('{/*')); assert.ok(s.includes('<div>유지</div>') && s.includes('안녕') && s.includes('const a ='));
  });
  await t('cutDoc cuts at paragraph and drops tiny docs', () => {
    assert.strictEqual(L.cutDoc('짧다'), null);
    const t2 = Array.from({ length: 30 }, (_, i) => '문단 ' + i + ' ' + '가'.repeat(80)).join('\n\n');
    const c = L.cutDoc(t2, 1000); assert.ok(c.length <= 1000 && /가$/.test(c) && !/문단 \d+ 가*$/.test('') ); assert.ok(c.endsWith('가'));
  });
  await t('collect: includes only chosen folders, license/url/id per source', async () => {
    const p = await plan();
    const ids = p.items.map((x) => x.id);
    assert.deepStrictEqual(ids, ['code/mdn/web/css/color', 'code/mdn/web/javascript/reference/global_objects/array/map', 'code/react/learn/state', 'code/react/reference/react/usestate'].sort().map((x) => x === 'code/react/reference/react/usestate' ? 'code/react/reference/react/useState' : x).sort());
    const m = p.items.find((x) => x.id.endsWith('array/map'));
    assert.strictEqual(m.url, 'https://developer.mozilla.org/ko/docs/Web/JavaScript/Reference/Global_Objects/Array/map');
    assert.strictEqual(m.license, 'MDN Contributors, CC BY-SA 2.5'); assert.ok(!m.text.includes('{{') && m.text.includes('Array'));
    const r = p.items.find((x) => x.id === 'code/react/learn/state');
    assert.strictEqual(r.url, 'https://ko.react.dev/learn/state'); assert.strictEqual(r.license, 'React, CC BY 4.0'); assert.ok(!r.text.includes('<Note>') && r.text.includes('useState(0)'));
    assert.ok(!ids.some((x) => /short|nofront|webassembly/.test(x)));
  });
  await t('plan hash stable, changes with text; summary mentions license', async () => {
    const a = await plan(), b = await plan(); assert.strictEqual(a.hash, b.hash); assert.strictEqual(a.hash, L.planHash(a.items, 500));
    const c = JSON.parse(JSON.stringify(a.items)); c[0].text += '!'; assert.notStrictEqual(L.planHash(c, 500), a.hash);
    const md = C.summaryMd(a); assert.ok(/지문/.test(md) && /CC BY-SA 2\.5/.test(md) && /CC BY 4\.0/.test(md));
  });
  await t('collect fails when nothing read', async () => { assert.throws(() => C.run({ mdn: path.join(tmp, 'none'), mdnInclude: ['javascript'], react: '', reactInclude: [] }), /하나도/); });

  await t('ingest refuses wrong hash and tampered plan', async () => {
    const p = await plan(); const { deps, up } = mkDeps();
    assert.ok(/지문/.test((await I.ingest(p, deps, { approve: 'nope' })).aborted));
    const bad = JSON.parse(JSON.stringify(p)); bad.items[0].text += ' 바뀜';
    assert.ok(/맞지 않아요/.test((await I.ingest(bad, deps, { approve: p.hash })).aborted)); assert.strictEqual(up.length, 0);
  });
  await t('dry run writes nothing', async () => { const p = await plan(); const { deps, up } = mkDeps(); const s = await I.ingest(p, deps, { approve: p.hash, dryRun: true }); assert.strictEqual(up.length, 0); assert.strictEqual(s.aborted, null); });
  await t('ingest writes 256 only with source license, category code, skips existing ids', async () => {
    const p = await plan(); const { deps, up, embeds } = mkDeps({ existing: new Set(['code/react/learn/state']) });
    const s = await I.ingest(p, deps, { approve: p.hash });
    assert.strictEqual(s.added, p.items.length - 1); assert.strictEqual(s.skippedExisting, 1);
    const d = up.find((x) => x.d.id.endsWith('array/map'));
    assert.strictEqual(d.d.category, 'code'); assert.strictEqual(d.d.license, 'MDN Contributors, CC BY-SA 2.5'); assert.strictEqual(d.d.topic, 'mdn'); assert.strictEqual(d.d.visibility, 'public');
    assert.strictEqual(d.c[0].embedding, null); assert.ok(/^\[0\.5/.test(d.c[0].embedding256));
    assert.ok(!up.some((x) => x.d.id === 'code/react/learn/state')); assert.ok(embeds.every((e) => e.startsWith('title: ')));
    const again = await I.ingest(p, mkDeps({ existing: deps.existing }).deps, { approve: p.hash }); assert.strictEqual(again.added, 0);
  });
  await t('ingest stops at 85% and needs over-cap above 70%', async () => {
    const p = await plan(); p.estimate.totalMb = 400;
    const a = mkDeps({ dbBytes: async () => 430 * MB }); assert.ok(/85%/.test((await I.ingest(p, a.deps, { approve: p.hash })).aborted)); assert.strictEqual(a.up.length, 0);
    const b = mkDeps({ dbBytes: async () => 100 * MB }); assert.ok(/over_cap/.test((await I.ingest(p, b.deps, { approve: p.hash })).aborted));
    const c = mkDeps({ dbBytes: async () => 100 * MB }); assert.strictEqual((await I.ingest(p, c.deps, { approve: p.hash, overCap: true })).aborted, null);
  });
  await t('ten errors abort', async () => {
    for (let i = 0; i < 20; i++) put('react/learn/many' + i + '/index.md', '---\ntitle: 글' + i + '\n---\n\n' + LONG + i + '\n');
    const p = await plan(); const { deps } = mkDeps({ upsert: async () => { throw new Error('boom'); } });
    const s = await I.ingest(p, deps, { approve: p.hash }); assert.ok(/10번/.test(s.aborted)); assert.strictEqual(s.errors.length, 10);
  });
  await t('secrets are skipped', async () => {
    put('react/learn/secret/index.md', '---\ntitle: 비밀\n---\n\nkey sk-abcdefghijklmnopqrstuvwxyz0123456789 ' + LONG + '\n');
    const p = await plan(); const { deps, up } = mkDeps(); const s = await I.ingest(p, deps, { approve: p.hash }); assert.strictEqual(s.secret, 1); assert.ok(!up.some((x) => x.d.id.endsWith('learn/secret')));
  });
  console.log('codedocs: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
