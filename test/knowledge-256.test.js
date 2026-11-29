'use strict';
// node test/knowledge-256.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { runSync } = require('../knowledge/lib/sync');
const { embedGemma } = require('../knowledge/lib/embed');
const { embedInputG } = require('../knowledge/lib/chunk');
const { client } = require('../knowledge/lib/supabase');
const { backfill } = require('../knowledge/backfill256');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const mk = (id) => ({ id, category: '위키', title: 'T ' + id, url: 'https://frenchfries777.com/wiki/#' + id, lang: 'ko', text: '본문입니다. '.repeat(10), updated: '2026-11-17' });
const v = (len) => Array.from({ length: len }, () => 0.5);

(async () => {
  await t('sync dual-writes 256 with gemma input format', async () => {
    const up = [], seenInputs = [];
    const deps = { existing: new Map(), model: 'm', embed: async (xs) => xs.map(() => v(4)), embed256: async (xs) => { seenInputs.push(...xs); return xs.map(() => v(3)); }, upsert: async (d, cs) => { up.push(cs); }, remove: async () => 0 };
    const s = await runSync([mk('a')], deps);
    assert.strictEqual(s.added, 1);
    assert.strictEqual(up[0][0].embedding256, '[0.5,0.5,0.5]');
    assert.ok(/^title: T a \| text: /.test(seenInputs[0]));
  });
  await t('sync without embed256 leaves null (old behaviour)', async () => {
    const up = [];
    await runSync([mk('a')], { existing: new Map(), model: 'm', embed: async (xs) => xs.map(() => v(4)), upsert: async (d, cs) => { up.push(cs); }, remove: async () => 0 });
    assert.strictEqual(up[0][0].embedding256, null);
  });
  await t('sync without embed leaves the 1024 column null and still writes 256', async () => {
    const up = [];
    const s = await runSync([mk('a')], { existing: new Map(), model: 'm', embed256: async (xs) => xs.map(() => v(3)), upsert: async (d, cs) => { up.push(cs); }, remove: async () => 0 });
    assert.strictEqual(s.errors.length, 0);
    assert.strictEqual(up[0][0].embedding, null);
    assert.ok(/^\[/.test(up[0][0].embedding256));
  });
  await t('sync 256 count mismatch is an error, nothing written', async () => {
    let wrote = 0;
    const s = await runSync([mk('a')], { existing: new Map(), model: 'm', embed: async (xs) => xs.map(() => v(4)), embed256: async () => [], upsert: async () => { wrote++; }, remove: async () => 0 });
    assert.strictEqual(wrote, 0); assert.strictEqual(s.errors.length, 1);
  });
  await t('embedInputG shape', () => assert.strictEqual(embedInputG({ title: 'X' }, { heading: 'H', text: 'body' }), 'title: X | text: H\nbody'));

  await t('embedGemma sends dimensions and input, rounds', async () => {
    let body;
    const f = async (url, init) => { body = JSON.parse(init.body); assert.ok(url.endsWith('/ai/run/@cf/google/embeddinggemma-2')); return { ok: true, status: 200, json: async () => ({ success: true, result: { data: body.input.map(() => ({ embedding: Array.from({ length: 256 }, () => 0.123456789) })) } }) }; };
    const out = await embedGemma(['a', 'b'], { fetch: f, accountId: 'x', token: 'T', dimensions: 256 });
    assert.strictEqual(body.dimensions, 256); assert.deepStrictEqual(body.input, ['a', 'b']);
    assert.strictEqual(out.length, 2); assert.strictEqual(out[0].length, 256); assert.strictEqual(out[0][0], 0.12346);
  });
  await t('embedGemma rejects wrong dimension', async () => assert.rejects(embedGemma(['a'], { fetch: async () => ({ ok: true, status: 200, json: async () => ({ result: { data: [v(128)] } }) }), accountId: 'x', token: 'T', dimensions: 256 }), /256/));
  await t('embedGemma rejects NaN', async () => assert.rejects(embedGemma(['a'], { fetch: async () => ({ ok: true, status: 200, json: async () => ({ result: { data: [[NaN, ...v(255)]] } }) }), accountId: 'x', token: 'T', dimensions: 256 }), /256|차원/));

  // backfill
  const fakeDb = (count) => {
    const rows = Array.from({ length: count }, (_, i) => ({ id: i + 1, doc_id: 'd' + (i % 3), heading: '', text: 't' + i, e: null }));
    return { rows, deps: {
      count: async () => rows.filter((r) => !r.e).length,
      pending: async (k) => rows.filter((r) => !r.e).slice(0, k),
      titles: async (ids) => new Map(ids.map((i) => [i, 'title ' + i])),
      embed: async (xs) => xs.map(() => v(256)),
      save: async (part) => { part.forEach((p) => { rows.find((r) => r.id === p.id).e = p.embedding; }); return part.length; }
    } };
  };
  await t('backfill fills all and counts', async () => { const d = fakeDb(250); const s = await backfill(d.deps, { page: 100 }); assert.strictEqual(s.before, 250); assert.strictEqual(s.filled, 250); assert.strictEqual(s.after, 0); assert.ok(d.rows.every((r) => /^\[/.test(r.e))); });
  await t('backfill dry run writes nothing', async () => { const d = fakeDb(10); const s = await backfill(d.deps, { dryRun: true }); assert.strictEqual(s.before, 10); assert.strictEqual(s.filled, 0); assert.ok(d.rows.every((r) => !r.e)); });
  await t('backfill limit and resume', async () => { const d = fakeDb(30); const s1 = await backfill(d.deps, { limit: 10, page: 7 }); assert.strictEqual(s1.filled, 10); assert.strictEqual(s1.after, 20); const s2 = await backfill(d.deps, {}); assert.strictEqual(s2.after, 0); });
  await t('backfill uses gemma doc format with title', async () => { const d = fakeDb(3); let seen; const e = d.deps.embed; d.deps.embed = async (xs) => { seen = xs; return e(xs); }; await backfill(d.deps, {}); assert.ok(/^title: title d0 \| text: /.test(seen[0])); });
  await t('backfill retries a timeout then succeeds', async () => { const d = fakeDb(5); let k = 0; const sv = d.deps.save; d.deps.save = async (p) => { if (++k <= 2) throw new Error('Supabase POST rpc/kb_set_embeddings256 → HTTP 500 statement timeout'); return sv(p); }; const s = await backfill(d.deps, { wait: 1 }); assert.strictEqual(s.after, 0); assert.strictEqual(k, 3); });
  await t('backfill does not retry real errors', async () => { const d = fakeDb(5); let k = 0; d.deps.save = async () => { k++; throw new Error('HTTP 401 nope'); }; await assert.rejects(backfill(d.deps, { wait: 1 }), /401/); assert.strictEqual(k, 1); });
  await t('backfill stops if save count differs', async () => { const d = fakeDb(5); d.deps.save = async () => 0; await assert.rejects(backfill(d.deps, {}), /줄 수/); });
  await t('backfill stops on embed count mismatch', async () => { const d = fakeDb(5); d.deps.embed = async () => []; await assert.rejects(backfill(d.deps, {}), /개수/); });

  // supabase helpers
  await t('supabase pending/save/count use right endpoints, no key in url', async () => {
    const calls = [];
    const f = async (url, init) => { calls.push({ url, init }); const hdr = { get: () => '0-0/42' }; return { ok: true, status: 200, headers: hdr, text: async () => '[]' }; };
    const c = client({ url: 'https://x.example', key: 'SECRETKEY', fetch: f });
    await c.pendingChunks256(50); await c.setEmbeddings256([{ id: 1, embedding: '[1]' }]);
    assert.strictEqual(await c.countChunks256(), 42);
    assert.ok(calls[0].url.includes('embedding256=is.null') && calls[0].url.includes('limit=50'));
    assert.ok(calls[1].url.endsWith('/rpc/kb_set_embeddings256') && JSON.parse(calls[1].init.body).p.length === 1);
    assert.strictEqual(calls[2].init.method, 'HEAD');
    calls.forEach((k) => assert.ok(!k.url.includes('SECRETKEY')));
  });

  // 마이그레이션 문장 점검
  const sql = fs.readFileSync(path.join(__dirname, '../knowledge/migrations/0002_embedding_256.sql'), 'utf8');
  await t('migration is additive and locked down', () => {
    assert.ok(!/drop\s+(column|table|function)/i.test(sql), '지우는 문장 없음');
    assert.ok(/add column if not exists embedding256 extensions\.halfvec\(256\)/.test(sql));
    assert.ok(/revoke execute on function public\.kb_set_embeddings256\(jsonb\), public\.kb_match256/.test(sql) && /to service_role/.test(sql));
    assert.ok(!/to (anon|authenticated|public)\s*;/.test(sql));
    assert.ok(/c\.embedding256 is not null/.test(sql));
  });
  console.log('knowledge-256: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
