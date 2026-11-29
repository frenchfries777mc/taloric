'use strict';
// node test/knowledge.test.js            (HUB_CONTENT_FILE=경로 를 주면 진짜 파일도 검사한다)
const assert = require('assert');
const fs = require('fs');
const { chunkDoc, embedInput, MAX } = require('../knowledge/lib/chunk');
const { validateDoc, scanSecrets } = require('../knowledge/lib/validate');
const { embedTexts, DIM } = require('../knowledge/lib/embed');
const { runSync, exitCode, summaryMarkdown } = require('../knowledge/lib/sync');
const { client } = require('../knowledge/lib/supabase');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };

const mk = (id, text, extra) => Object.assign({ id, category: '위키', title: 'T ' + id, url: 'https://frenchfries777.com/wiki/#' + id, lang: 'ko', text: text || ('본문입니다. '.repeat(10)), updated: '2026-11-17' }, extra || {});

(async () => {
  // 검사
  await t('valid doc', () => { const v = validateDoc(mk('wiki/a/b')); assert.ok(v.ok); assert.strictEqual(v.doc.category, 'wiki'); assert.ok(/^[0-9a-f]{64}$/.test(v.doc.content_hash)); });
  await t('category map', () => { assert.strictEqual(validateDoc(mk('x', null, { category: '사이트 안내' })).doc.category, 'site'); assert.strictEqual(validateDoc(mk('x', null, { category: '게임' })).doc.category, 'game'); });
  await t('bad category', () => assert.strictEqual(validateDoc(mk('x', null, { category: '비공개' })).kind, 'invalid'));
  await t('bad id', () => { for (const id of ['', 'a b', 'a'.repeat(201), '../x;']) assert.strictEqual(validateDoc(mk(id)).ok, false, id); });
  await t('bad url host', () => assert.strictEqual(validateDoc(mk('x', null, { url: 'https://evil.example/x' })).kind, 'invalid'));
  await t('short text', () => assert.strictEqual(validateDoc(mk('x', '짧아요')).kind, 'invalid'));
  await t('bad date', () => assert.strictEqual(validateDoc(mk('x', null, { updated: '어제' })).kind, 'invalid'));
  await t('private skipped', () => { assert.strictEqual(validateDoc(mk('x', null, { private: true })).kind, 'private'); assert.strictEqual(validateDoc(mk('x', null, { visibility: 'admin' })).kind, 'private'); });
  await t('hash ignores updated', () => assert.strictEqual(validateDoc(mk('x')).doc.content_hash, validateDoc(mk('x', null, { updated: '2030-01-01' })).doc.content_hash));
  await t('hash changes with text', () => assert.notStrictEqual(validateDoc(mk('x')).doc.content_hash, validateDoc(mk('x', '다른 본문입니다. '.repeat(8))).doc.content_hash));

  // 비밀 검사
  const secrets = { jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc', sb: 'sb_secret_abcdefghijkl', role: 'the service_role key', sk: 'sk-abcdefghijklmnopqrstuv', ghp: 'ghp_abcdefghijklmnopqrstuv', aws: 'AKIAABCDEFGHIJKLMNOP', pem: '-----BEGIN RSA PRIVATE KEY-----', mail: 'me@example.com', hex: 'a'.repeat(40), ip: '192.168.0.12', bearer: 'Bearer abcdefghijklmnopqrstuvwxyz0123' };
  for (const [k, v] of Object.entries(secrets)) await t('secret ' + k, () => { const r = validateDoc(mk('x', '앞 글 ' + v + ' 뒤 글 입니다 충분히 길게 쓴 문장.')); assert.strictEqual(r.kind, 'secret', k); assert.ok(!/abcdefghijkl/.test(r.reason) || k === 'role', '본문 전체를 보고서에 싣지 않는다'); });
  await t('normal words not flagged', () => assert.deepStrictEqual(scanSecrets('비밀번호는 로그인 안내, 비밀방 퍼즐 secret room, 버전 1.01.151.5, 토큰 이야기'), []));

  // 조각
  await t('chunk sections and size', () => {
    const body = ':: 주소 = a/b/\n:: 여는 곳 = 메뉴\n\n## 소개\n' + '문장 하나입니다. '.repeat(120) + '\n\n## 둘째\n짧은 글이지만 스물다섯 글자는 넘게 씁니다 정말로.';
    const cs = chunkDoc({ text: body, title: 'T' });
    assert.ok(cs.length >= 4); cs.forEach((c, i) => { assert.strictEqual(c.idx, i); assert.ok(c.text.length <= MAX, '길이 ' + c.text.length); });
    assert.strictEqual(cs[0].heading, ''); assert.ok(cs.some((c) => c.heading === '소개')); assert.ok(cs.some((c) => c.heading === '둘째'));
    assert.ok(embedInput({ title: 'T' }, cs[1]).startsWith('T > 소개\n'));
  });
  await t('chunk tiny doc kept', () => assert.strictEqual(chunkDoc({ text: '스물다섯 글자 이상은 되는 짧은 글입니다' }).length, 1));

  // 임베딩 호출
  const okFetch = (log) => async (url, init) => { const b = JSON.parse(init.body); log.push({ url, auth: init.headers.authorization, n: b.text.length }); return { ok: true, status: 200, json: async () => ({ success: true, result: { shape: [b.text.length, DIM], data: b.text.map((s, i) => Array.from({ length: DIM }, (_, k) => (k === i % DIM ? 0.123456789 : 0))) } }) }; };
  await t('embed batches', async () => {
    const log = []; const r = await embedTexts(Array.from({ length: 40 }, (_, i) => 'x' + i), { accountId: 'acc', token: 'tok', fetch: okFetch(log), batch: 16 });
    assert.strictEqual(r.length, 40); assert.deepStrictEqual(log.map((l) => l.n), [16, 16, 8]); assert.ok(log[0].url.endsWith('/accounts/acc/ai/run/@cf/baai/bge-m3')); assert.strictEqual(log[0].auth, 'Bearer tok'); assert.strictEqual(r[0][0], 0.12346);
  });
  await t('embed retries 429', async () => {
    let calls = 0; const f = async (u, init) => { calls++; if (calls < 3) return { ok: false, status: 429, json: async () => ({}) }; return okFetch([])(u, init); };
    const r = await embedTexts(['a'], { accountId: 'a', token: 't', fetch: f, wait: 1 }); assert.strictEqual(r.length, 1); assert.strictEqual(calls, 3);
  });
  await t('embed wrong dim fails', async () => {
    const f = async () => ({ ok: true, status: 200, json: async () => ({ success: true, result: { data: [[1, 2, 3]] } }) });
    await assert.rejects(embedTexts(['a'], { accountId: 'a', token: 't', fetch: f }), /차원/);
  });
  await t('embed auth error is not retried', async () => {
    let calls = 0; const f = async () => { calls++; return { ok: false, status: 403, json: async () => ({ success: false, errors: [{ message: 'no' }] }) }; };
    await assert.rejects(embedTexts(['a'], { accountId: 'a', token: 't', fetch: f, wait: 1 }), /HTTP 403/); assert.strictEqual(calls, 1);
  });

  // 올리기 흐름
  const world = () => { const db = new Map(), log = { embed: 0, upsert: [], remove: [] };
    const deps = { existing: db, model: 'm', embed: async (xs) => { log.embed += xs.length; return xs.map(() => Array.from({ length: 4 }, () => 0.1)); },
      upsert: async (d, cs) => { log.upsert.push(d.id); assert.ok(cs.length && /^\[[-0-9.,e]+\]$/.test(cs[0].embedding)); db.set(d.id, d.content_hash); },
      remove: async (ids) => { log.remove.push(...ids); ids.forEach((i) => db.delete(i)); return ids.length; } };
    return { db, log, deps }; };
  const docs = () => [mk('a'), mk('b'), mk('c', null, { category: '게임' })];

  await t('first upload', async () => { const w = world(); const s = await runSync(docs(), w.deps); assert.strictEqual(s.added, 3); assert.strictEqual(w.db.size, 3); assert.strictEqual(exitCode(s), 0); });
  await t('second run changes nothing', async () => { const w = world(); await runSync(docs(), w.deps); w.log.embed = 0; w.log.upsert.length = 0; const s = await runSync(docs(), w.deps); assert.strictEqual(s.unchanged, 3); assert.strictEqual(w.log.embed, 0); assert.strictEqual(w.log.upsert.length, 0); });
  await t('only updated date changed: nothing', async () => { const w = world(); await runSync(docs(), w.deps); w.log.embed = 0; const d = docs(); d[0].updated = '2031-01-01'; await runSync(d, w.deps); assert.strictEqual(w.log.embed, 0); });
  await t('changed doc re-uploaded, others untouched', async () => { const w = world(); await runSync(docs(), w.deps); w.log.upsert.length = 0; const d = docs(); d[1].text = '바뀐 본문입니다. '.repeat(10); const s = await runSync(d, w.deps); assert.strictEqual(s.changed, 1); assert.deepStrictEqual(w.log.upsert, ['b']); });
  await t('removed doc deleted', async () => { const w = world(); const many = Array.from({ length: 10 }, (_, i) => mk('d' + i)); await runSync(many, w.deps); const s = await runSync(many.slice(0, 9), w.deps); assert.strictEqual(s.deleted, 1); assert.deepStrictEqual(w.log.remove, ['d9']); assert.ok(!w.db.has('d9')); });
  await t('mass shrink aborts', async () => { const w = world(); const many = Array.from({ length: 10 }, (_, i) => mk('d' + i)); await runSync(many, w.deps); const s = await runSync(many.slice(0, 3), w.deps); assert.ok(s.aborted); assert.strictEqual(w.db.size, 10); assert.strictEqual(exitCode(s), 1); });
  await t('force allows shrink', async () => { const w = world(); const many = Array.from({ length: 10 }, (_, i) => mk('d' + i)); await runSync(many, w.deps); const s = await runSync(many.slice(0, 3), w.deps, { force: true }); assert.strictEqual(s.deleted, 7); });
  await t('empty or broken file aborts', async () => { const w = world(); await runSync(docs(), w.deps); for (const bad of [[], {}, null, [null, 5]]) { const s = await runSync(bad, w.deps); assert.ok(s.aborted); } assert.strictEqual(w.db.size, 3); });
  await t('duplicate ids abort', async () => { const w = world(); const s = await runSync([mk('a'), mk('a')], w.deps); assert.ok(/겹쳐/.test(s.aborted)); assert.strictEqual(w.db.size, 0); });
  await t('secret doc not uploaded, run fails, old copy removed', async () => {
    const w = world(); const many = Array.from({ length: 10 }, (_, i) => mk('d' + i)); await runSync(many, w.deps);
    many[4].text = '여기에 키가 있어요 sk-abcdefghijklmnopqrstuvwxyz 라고 적혀 있습니다.'; const s = await runSync(many, w.deps);
    assert.strictEqual(s.skipped[0].kind, 'secret'); assert.ok(!w.db.has('d4')); assert.strictEqual(exitCode(s), 1);
  });
  await t('private doc not uploaded', async () => { const w = world(); const s = await runSync([mk('a'), mk('p', null, { private: true })], w.deps); assert.ok(!w.db.has('p')); assert.strictEqual(exitCode(s), 0); });
  await t('dry run writes nothing', async () => { const w = world(); const s = await runSync(docs(), w.deps, { dryRun: true }); assert.strictEqual(s.added, 3); assert.strictEqual(w.log.embed, 0); assert.strictEqual(w.db.size, 0); });
  await t('embed budget caps and resumes', async () => {
    const w = world(); const many = Array.from({ length: 6 }, (_, i) => mk('d' + i));
    const s1 = await runSync(many, w.deps, { maxEmbedChars: 300 }); assert.ok(s1.capped); assert.ok(w.db.size > 0 && w.db.size < 6); assert.strictEqual(exitCode(s1), 0);
    await runSync(many, w.deps); assert.strictEqual(w.db.size, 6);
  });
  await t('errors stop deleting', async () => {
    const w = world(); const many = Array.from({ length: 10 }, (_, i) => mk('d' + i)); await runSync(many, w.deps);
    many[0].text = '고친 본문입니다. '.repeat(10); w.deps.embed = async () => { throw new Error('boom'); };
    const s = await runSync(many.slice(0, 9), w.deps); assert.strictEqual(s.errors.length, 1); assert.strictEqual(s.deleted, 0); assert.ok(w.db.has('d9')); assert.strictEqual(exitCode(s), 1);
  });
  await t('too many errors abort', async () => { const w = world(); w.deps.embed = async () => { throw new Error('boom'); }; const s = await runSync(Array.from({ length: 9 }, (_, i) => mk('d' + i)), w.deps); assert.ok(s.aborted); assert.strictEqual(s.errors.length, 5); });
  await t('summary text', () => { const s = { total: 1, valid: 0, added: 0, changed: 0, unchanged: 0, deleted: 0, skipped: [{ id: 'x', kind: 'secret', reason: 'r' }], errors: [], chunks: 0, embeddedChars: 0 }; assert.ok(/올리지 않은 글/.test(summaryMarkdown(s, 'src'))); });

  // Supabase 호출 모양 (키는 헤더에만, 주소와 본문에 안 들어간다)
  await t('supabase client', async () => {
    const calls = []; const f = async (url, init) => { calls.push({ url, init }); const rows = /select=id,content_hash/.test(url) ? [{ id: 'a', content_hash: 'h' }] : (/kb_delete_docs/.test(url) ? 2 : null); return { ok: true, status: 200, text: async () => (rows == null ? '' : JSON.stringify(rows)) }; };
    const c = client({ url: 'https://x.supabase.co/', key: 'SECRETKEY', fetch: f });
    const m = await c.listHashes(); assert.strictEqual(m.get('a'), 'h');
    await c.upsertDoc(validateDoc(mk('a')).doc, [{ idx: 0, heading: '', text: 't', embedding: '[0.1]', model: 'm' }]);
    assert.strictEqual(await c.deleteDocs(['a', 'b']), 2);
    calls.forEach((k) => { assert.strictEqual(k.init.headers.apikey, 'SECRETKEY'); assert.ok(!k.url.includes('SECRETKEY')); assert.ok(!String(k.init.body || '').includes('SECRETKEY')); });
    assert.ok(calls[1].url.endsWith('/rest/v1/rpc/kb_upsert_doc'));
  });
  await t('supabase error has no key', async () => {
    const c = client({ url: 'https://x', key: 'SECRETKEY', fetch: async () => ({ ok: false, status: 401, text: async () => 'nope' }) });
    await assert.rejects(c.listHashes(), (e) => /401/.test(e.message) && !e.message.includes('SECRETKEY'));
  });

  // 진짜 파일 (선택)
  if (process.env.HUB_CONTENT_FILE) await t('real hub file', async () => {
    const L = JSON.parse(fs.readFileSync(process.env.HUB_CONTENT_FILE, 'utf8')); const w = world(); w.deps.embed = async (xs) => xs.map(() => [0.1]);
    const s = await runSync(L, w.deps, { dryRun: true }); assert.strictEqual(s.skipped.length, 0, JSON.stringify(s.skipped.slice(0, 3))); assert.strictEqual(s.valid, L.length); assert.ok(s.chunks > L.length);
  });
  console.log('knowledge: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
