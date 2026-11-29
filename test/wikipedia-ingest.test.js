'use strict';
// node test/wikipedia-ingest.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../knowledge/wikipedia/lib');
const I = require('../knowledge/wikipedia/ingest');
const { client } = require('../knowledge/lib/supabase');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;

const items = [{ ko: '알파', tier: 'full', topic: 'tech' }, { ko: '베타', tier: 'lead', topic: 'math' }, { ko: '감마', tier: 'full', topic: 'tech' }, { ko: '델타', tier: 'full', topic: 'tech' }, { ko: '엡실론', tier: 'full', topic: 'tech' }];
const mkPlan = (its, extra) => { const p = { params: { chunk: 500 }, items: its || items, estimate: { chunk500: { totalMb: 40 } }, ...(extra || {}) }; p.hash = L.planHash(p.items, 500); return p; };
const body = (x) => x + ' 소개입니다. ' + '문장이 이어집니다. '.repeat(40) + '\n\n== 역사 ==\n' + '역사 내용입니다. '.repeat(60);
const pagesFor = { 알파: body('알파'), 베타: body('베타'), 감마: 'sk-abcdefghijklmnopqrstuvwxyz ' + body('감마'), 델타: '짧음', 엡실론: body('엡실론') };
const fakeApi = (calls) => async (base, p) => {
  calls && calls.push(p);
  const ts = p.titles.split('|');
  return { query: { pages: ts.map((x, i) => (pagesFor[x] === undefined ? { title: x, missing: true } : { title: x, pageid: 100 + Object.keys(pagesFor).indexOf(x), extract: pagesFor[x], revisions: [{ revid: 900 + i }] })) } };
};
const mkDeps = (o) => { const up = [], embeds = []; const deps = { api: fakeApi(), existing: new Set(), embed256: async (xs) => { embeds.push(...xs); return xs.map(() => Array.from({ length: 4 }, () => 0.5)); }, upsert: async (d, c) => { up.push({ d, c }); }, dbBytes: async () => 150 * MB, ...(o || {}) }; return { deps, up, embeds }; };

(async () => {
  await t('refuses wrong approval hash', async () => { const { deps, up } = mkDeps(); const s = await I.ingest(mkPlan(), deps, { approve: 'nope' }); assert.ok(/지문/.test(s.aborted)); assert.strictEqual(up.length, 0); });
  await t('refuses missing approval', async () => { const { deps } = mkDeps(); assert.ok((await I.ingest(mkPlan(), deps, {})).aborted); });
  await t('refuses tampered plan (items changed after hash)', async () => { const p = mkPlan(); p.items = p.items.concat([{ ko: '몰래', tier: 'full', topic: 'x' }]); const { deps, up } = mkDeps(); const s = await I.ingest(p, deps, { approve: p.hash }); assert.ok(/맞지 않아요/.test(s.aborted)); assert.strictEqual(up.length, 0); });
  await t('refuses when DB already over 85%', async () => { const p = mkPlan(); const { deps, up } = mkDeps({ dbBytes: async () => 430 * MB }); const s = await I.ingest(p, deps, { approve: p.hash, overCap: true }); assert.ok(/85%/.test(s.aborted)); assert.strictEqual(up.length, 0); });
  await t('refuses when projected size passes 70% cap without over-cap approval', async () => {
    const p = mkPlan(); p.estimate.chunk500.totalMb = 300; p.hash = L.planHash(p.items, 500);
    const { deps, up } = mkDeps(); const s = await I.ingest(p, deps, { approve: p.hash }); assert.ok(/상한/.test(s.aborted)); assert.strictEqual(up.length, 0);
    const ok = await I.ingest(p, mkDeps().deps, { approve: p.hash, overCap: true }); assert.strictEqual(ok.aborted, null);
  });
  await t('dry run writes nothing and fetches nothing', async () => { const calls = []; const { deps, up } = mkDeps({ api: fakeApi(calls) }); const s = await I.ingest(mkPlan(), deps, { approve: mkPlan().hash, dryRun: true }); assert.strictEqual(up.length, 0); assert.strictEqual(calls.length, 0); assert.strictEqual(s.aborted, null); });

  const plan = mkPlan(), run = mkDeps();
  const sum = await I.ingest(plan, run.deps, { approve: plan.hash });
  await t('ingest: counts', () => { assert.strictEqual(sum.aborted, null); assert.strictEqual(sum.added, 3); assert.strictEqual(sum.secret, 1); assert.strictEqual(sum.tooShort, 1); assert.strictEqual(run.up.length, 3); });
  await t('ingest: doc fields (license, category, 256 only, url)', () => {
    const { d, c } = run.up[0];
    assert.strictEqual(d.category, 'wikipedia'); assert.strictEqual(d.license, 'CC BY-SA 4.0'); assert.strictEqual(d.lang, 'ko'); assert.strictEqual(d.topic, 'tech'); assert.ok(/^wikipedia\/ko\/\d+$/.test(d.id)); assert.ok(d.revision > 0);
    assert.strictEqual(d.url, 'https://ko.wikipedia.org/wiki/' + encodeURIComponent('알파'));
    assert.ok(c.length > 1 && c.every((x) => x.embedding === null && /^\[/.test(x.embedding256) && x.model === 'gemma256'));
    assert.ok(run.embeds[0].startsWith('title: 알파 | text: '));
  });
  await t('ingest: tiers cut text (lead stops before first heading; full capped 4000)', () => {
    const lead = run.up.find((x) => x.d.title === '베타'); assert.ok(!lead.c.map((x) => x.text).join('').includes('역사 내용'));
    const full = run.up.find((x) => x.d.title === '알파'); assert.ok(full.c.map((x) => x.text).join('').length <= 4000);
  });
  await t('ingest: resumes (existing titles skipped, no refetch)', async () => {
    const calls = []; const r = mkDeps({ api: fakeApi(calls), existing: new Set(items.map((x) => x.ko)) }); const s = await I.ingest(plan, r.deps, { approve: plan.hash });
    assert.strictEqual(s.skippedExisting, 5); assert.strictEqual(s.added, 0); assert.strictEqual(calls.length, 0);
  });
  await t('ingest: stops at 85% while running', async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ ko: 'T' + i, tier: 'full', topic: 't' })); const p = mkPlan(many); p.estimate.chunk500.totalMb = 10; p.hash = L.planHash(many, 500);
    Object.keys(pagesFor).forEach((k) => delete pagesFor[k]); many.forEach((x) => { pagesFor[x.ko] = body(x.ko); });
    let k = 0; const r = mkDeps({ dbBytes: async () => (++k <= 1 ? 150 * MB : 430 * MB) });
    const s = await I.ingest(p, r.deps, { approve: p.hash });
    assert.ok(/85%/.test(s.stopped)); assert.ok(s.added > 0 && s.added < 300);
  });
  await t('ingest: ten errors abort', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ko: 'E' + i, tier: 'full', topic: 't' })); const p = mkPlan(many); p.hash = L.planHash(many, 500);
    many.forEach((x) => { pagesFor[x.ko] = body(x.ko); });
    const r = mkDeps({ upsert: async () => { throw new Error('db down'); } }); const s = await I.ingest(p, r.deps, { approve: p.hash });
    assert.ok(/10번/.test(s.aborted)); assert.strictEqual(s.errors.length, 10);
  });
  await t('summary renders', () => assert.ok(I.summaryMd(sum, plan.hash).includes('새로 넣음')));

  // supabase helpers + hub sync scope
  await t('listHashes can be scoped to categories', async () => {
    const urls = []; const c = client({ url: 'https://x', key: 'K', fetch: async (u) => { urls.push(u); return { ok: true, status: 200, text: async () => '[]' }; } });
    await c.listHashes(['wiki', 'site', 'game']); await c.listHashes();
    assert.ok(urls[0].includes('category=in.(wiki,site,game)')); assert.ok(!urls[1].includes('category='));
  });
  await t('hub sync only sees hub categories (cannot delete wikipedia docs)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../knowledge/sync.js'), 'utf8');
    assert.ok(/listHashes\(HUB_CATEGORIES\)/.test(src) && /HUB_CATEGORIES = \['wiki', 'site', 'game'\]/.test(src));
  });
  await t('listTitles / dbBytes / upsert license', async () => {
    const calls = []; const c = client({ url: 'https://x', key: 'K', fetch: async (u, i) => { calls.push({ u, i }); const body = /kb_db_size/.test(u) ? '157286400' : /select=title/.test(u) ? '[{"title":"가"},{"title":"나"}]' : 'null'; return { ok: true, status: 200, text: async () => body }; } });
    const titles = await c.listTitles('wikipedia'); assert.ok(titles.has('가') && titles.size === 2); assert.strictEqual(await c.dbBytes(), 157286400);
    await c.upsertDoc({ id: 'a', category: 'wikipedia', title: 't', url: 'u', lang: 'ko', visibility: 'public', topic: 'x', content_hash: 'h', license: 'CC BY-SA 4.0', revision: 7 }, [{}]);
    const sent = JSON.parse(calls[calls.length - 1].i.body).p_doc; assert.strictEqual(sent.license, 'CC BY-SA 4.0'); assert.strictEqual(sent.revision, 7);
  });
  await t('migration 0003 is additive, locked down', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../knowledge/migrations/0003_wikipedia.sql'), 'utf8');
    assert.ok(!/drop\s+(column|table)/i.test(sql)); assert.ok(/add column if not exists license/.test(sql) && /alter column embedding drop not null/.test(sql));
    assert.ok(/revoke execute on function public\.kb_match256.*kb_db_size/s.test(sql) && /to service_role/.test(sql) && !/to (anon|authenticated|public)\s*;/.test(sql));
    assert.ok(/where c\.embedding is not null/.test(sql));
  });
  console.log('wikipedia-ingest: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
