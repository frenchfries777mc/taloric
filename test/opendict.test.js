'use strict';
// node test/opendict.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const L = require('../knowledge/opendict/lib');
const C = require('../knowledge/opendict/collect');
const I = require('../knowledge/opendict/ingest');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const KEY = 'a'.repeat(32);

const item = (word, code, no, def, pos, type) => ({ word, sense: { target_code: code, sense_no: no, definition: def, pos: pos || '명사', link: 'https://opendict.korean.go.kr/dictionary/view?sense_no=' + code, type: type || '일반어' } });
const resp = (items, total) => ({ channel: { total: total == null ? items.length : total, start: 1, num: items.length, item: items } });
const mkFetch = (table, calls) => async (url) => {
  const u = new URL(url); calls && calls.push(u);
  const q = u.searchParams.get('q');
  const body = table[q];
  if (body && body.error) return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  if (body && body.status) return { ok: false, status: body.status, text: async () => '' };
  return { ok: true, status: 200, text: async () => JSON.stringify(body || resp([], 0)) };
};
const table = {
  가: resp([item('가나', 11, 1, '첫 번째 뜻풀이가 여기에 들어갑니다.'), item('가나', 12, 2, '두 번째 뜻풀이입니다.'), item('가다', 13, 1, '움직여 나아가다.', '동사'), item('가방', 14, 1, '손으로 들거나 메고 다니는 물건 넣는 주머니.', '명사', '북한어')]),
  각: resp([item('각도', 21, 1, '꺾인 선이나 면이 벌어진 정도를 나타내는 크기.')])
};

(async () => {
  await t('syllables are 2350 hangul', () => { const s = L.syllables(); assert.strictEqual(s.length, 2350); assert.ok(s.every((x) => x >= '가' && x <= '힣')); });
  await t('senses handles object and array and strips tags', () => {
    const a = L.senses({ channel: { item: [{ word: '나^무', sense: { target_code: 1, sense_no: 1, definition: '<b>식물</b>  줄기.', pos: '명사' } }, { word: '물', sense: [{ target_code: 2, sense_no: 1, definition: '액체.' }, { target_code: 3, sense_no: 2, definition: '' }] }] } });
    assert.deepStrictEqual(a.map((x) => [x.word, x.def]), [['나무', '식물 줄기.'], ['물', '액체.']]);
    assert.deepStrictEqual(L.senses({}), []);
  });
  await t('toDocs groups senses per word, numbered, with pos', () => {
    const d = L.toDocs(L.senses(table.가));
    const na = d.find((x) => x.word === '가나');
    assert.ok(na.text.startsWith('가나\n1. [명사] 첫 번째') && /\n2\. \[명사\] 두 번째/.test(na.text));
    assert.strictEqual(na.code, 11);
    assert.ok(/^https:\/\/opendict\.korean\.go\.kr\/dictionary\/view/.test(na.url));
  });
  await t('api sends key and filters, never examples', async () => {
    const calls = []; const api = L.apiClient({ key: KEY, fetch: mkFetch(table, calls), gap: 0 });
    await api.search({ q: '가', advanced: 'y', target: 1, num: 10 });
    const u = calls[0];
    assert.strictEqual(u.searchParams.get('key'), KEY);
    assert.strictEqual(u.searchParams.get('req_type'), 'json');
    assert.ok(!u.searchParams.has('part'));
  });
  await t('api error does not leak the key and is fatal', async () => {
    const api = L.apiClient({ key: KEY, fetch: mkFetch({ 가: { error: { error_code: '020', message: 'Unregistered key' } } }), gap: 0, wait: 0 });
    await assert.rejects(api.search({ q: '가' }), (e) => /020/.test(e.message) && !e.message.includes(KEY));
  });
  await t('api retries 5xx then succeeds', async () => {
    let k = 0; const f = async () => (k++ < 2 ? { ok: false, status: 503, text: async () => '' } : { ok: true, status: 200, text: async () => JSON.stringify(resp([item('가', 1, 1, '정의 정의 정의')])) });
    const api = L.apiClient({ key: KEY, fetch: f, gap: 0, wait: 0 });
    const j = await api.search({ q: '가' }); assert.strictEqual(L.senses(j).length, 1); assert.strictEqual(api.calls, 3);
  });
  await t('collect: only 일반어, grouped, hash stable, 북한어 dropped', async () => {
    const r = await C.run({ key: KEY, per: 20, syllables: 2, gap: 0 }, { fetch: mkFetch(table), log: () => {} });
    assert.deepStrictEqual(r.plan.items.map((x) => x.word), ['가나', '가다', '각도']);
    assert.strictEqual(r.plan.hash, L.planHash(r.plan.items, 500));
    const r2 = await C.run({ key: KEY, per: 20, syllables: 2, gap: 0 }, { fetch: mkFetch(table), log: () => {} });
    assert.strictEqual(r2.plan.hash, r.plan.hash);
    assert.ok(r.plan.estimate.totalMb >= 0 && r.plan.estimate.chunks >= 3);
    assert.ok(/지문/.test(C.summaryMd(r)) && /CC BY-SA 2.0 KR/.test(C.summaryMd(r)));
  });
  await t('collect fails on empty result', async () => { await assert.rejects(C.run({ key: KEY, per: 20, syllables: 1, gap: 0 }, { fetch: mkFetch({}), log: () => {} }), /하나도/); });
  await t('collect pages through when per > 100', async () => {
    const calls = []; const many = (s, k) => resp(Array.from({ length: 100 }, (_, i) => item('낱' + s + k + i, k * 1000 + i, 1, '뜻풀이가 충분히 깁니다 ' + i)), 250);
    const f = async (url) => { const u = new URL(url); calls.push(u.searchParams.get('start')); return { ok: true, status: 200, text: async () => JSON.stringify(many('x', Number(u.searchParams.get('start')))) }; };
    const r = await C.run({ key: KEY, per: 150, syllables: 1, gap: 0 }, { fetch: f, log: () => {} });
    assert.deepStrictEqual(calls, ['1', '101']); assert.ok(r.senses >= 150);
  });

  const mkPlan = async () => (await C.run({ key: KEY, per: 20, syllables: 2, gap: 0 }, { fetch: mkFetch(table), log: () => {} })).plan;
  const mkDeps = (o) => { const up = [], embeds = []; return { up, embeds, deps: { existing: new Set(), embed256: async (xs) => { embeds.push(...xs); return xs.map(() => [0.5, 0.5, 0.5, 0.5]); }, upsert: async (d, c) => { up.push({ d, c }); }, dbBytes: async () => 150 * MB, ...(o || {}) } }; };
  await t('ingest refuses wrong hash and tampered plan', async () => {
    const p = await mkPlan(); const { deps, up } = mkDeps();
    assert.ok(/지문/.test((await I.ingest(p, deps, { approve: 'nope' })).aborted));
    const bad = JSON.parse(JSON.stringify(p)); bad.items[0].text += ' 바뀜';
    assert.ok(/맞지 않아요/.test((await I.ingest(bad, deps, { approve: p.hash })).aborted)); assert.strictEqual(up.length, 0);
  });
  await t('dry run writes nothing', async () => { const p = await mkPlan(); const { deps, up } = mkDeps(); const s = await I.ingest(p, deps, { approve: p.hash, dryRun: true }); assert.strictEqual(up.length, 0); assert.strictEqual(s.aborted, null); });
  await t('ingest writes 256 only, license, category, skips existing', async () => {
    const p = await mkPlan(); const { deps, up, embeds } = mkDeps({ existing: new Set(['가다']) });
    const s = await I.ingest(p, deps, { approve: p.hash });
    assert.strictEqual(s.added, 2); assert.strictEqual(s.skippedExisting, 1);
    const d = up.find((x) => x.d.title === '가나');
    assert.strictEqual(d.d.category, 'dictionary'); assert.strictEqual(d.d.license, '우리말샘, CC BY-SA 2.0 KR'); assert.strictEqual(d.d.id, 'opendict/11');
    assert.strictEqual(d.c[0].embedding, null); assert.ok(/^\[0\.5/.test(d.c[0].embedding256));
    assert.ok(embeds.every((e) => e.startsWith('title: ')));
    const again = await I.ingest(p, mkDeps({ existing: deps.existing }).deps, { approve: p.hash }); assert.strictEqual(again.added, 0);
  });
  await t('ingest stops at 85% and needs over-cap above 70%', async () => {
    const p = await mkPlan(); p.estimate.totalMb = 400;
    const a = mkDeps({ dbBytes: async () => 430 * MB }); assert.ok(/85%/.test((await I.ingest(p, a.deps, { approve: p.hash })).aborted)); assert.strictEqual(a.up.length, 0);
    const b = mkDeps({ dbBytes: async () => 100 * MB }); assert.ok(/over_cap/.test((await I.ingest(p, b.deps, { approve: p.hash })).aborted));
    const c = mkDeps({ dbBytes: async () => 100 * MB }); assert.strictEqual((await I.ingest(p, c.deps, { approve: p.hash, overCap: true })).aborted, null);
  });
  await t('ten errors abort', async () => {
    const many = resp(Array.from({ length: 30 }, (_, i) => item('낱말' + i, 100 + i, 1, '뜻풀이가 충분히 깁니다 ' + i)));
    const p = (await C.run({ key: KEY, per: 30, syllables: 1, gap: 0 }, { fetch: mkFetch({ 가: many }), log: () => {} })).plan;
    const { deps } = mkDeps({ upsert: async () => { throw new Error('boom'); } });
    const s = await I.ingest(p, deps, { approve: p.hash }); assert.ok(/10번/.test(s.aborted)); assert.strictEqual(s.errors.length, 10);
  });
  await t('secrets are skipped', async () => {
    const tbl = { 가: resp([item('가키', 5, 1, '키는 sk-abcdefghijklmnopqrstuvwxyz0123456789 입니다 길게 길게')]) };
    const p = (await C.run({ key: KEY, per: 5, syllables: 1, gap: 0 }, { fetch: mkFetch(tbl), log: () => {} })).plan;
    const { deps, up } = mkDeps(); const s = await I.ingest(p, deps, { approve: p.hash }); assert.strictEqual(s.secret, 1); assert.strictEqual(up.length, 0);
  });
  console.log('opendict: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
