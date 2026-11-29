'use strict';
// node test/knowledge-eval.test.js  (바깥에 접속하지 않는다: 가짜 fetch)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../knowledge/eval/metrics');
const R = require('../knowledge/eval/run');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };

const rk = (...a) => a.map(([doc_id, score, text]) => ({ doc_id, score, text: text || '' }));

(async () => {
  // metrics
  await t('baseId', () => { assert.strictEqual(M.baseId('wiki/a/b@en'), 'wiki/a/b'); assert.strictEqual(M.baseId('wiki/a/b'), 'wiki/a/b'); });
  await t('goldRank counts translations as same doc', () => { const g = M.goldRank(rk(['x', .9], ['wiki/a/b@de', .8], ['y', .7]), 'wiki/a/b'); assert.deepStrictEqual(g, { rank: 2, score: .8 }); });
  await t('goldRank missing', () => assert.strictEqual(M.goldRank(rk(['x', .9]), 'z'), null));
  await t('auc', () => { assert.strictEqual(M.auc([.9, .8], [.1, .2]), 1); assert.strictEqual(M.auc([.1], [.9]), 0); assert.strictEqual(M.auc([.5], [.5]), .5); assert.strictEqual(M.auc([], [.5]), null); });
  const qs = [
    { id: 'p1', type: 'A', q: 'a', gold: 'g1', key: '열쇠', neg: false },
    { id: 'p2', type: 'A', q: 'b', gold: 'g2', key: null, neg: false },
    { id: 'n1', type: 'B', q: 'c', gold: null, key: null, neg: true },
    { id: 'n2', type: 'B', q: 'd', gold: null, key: null, neg: true }
  ];
  const rankings = {
    p1: rk(['g1', .8, '열쇠 있음'], ['o', .5]),
    p2: rk(['o', .6], ['g2@en', .55]),
    n1: rk(['o', .4]),
    n2: rk(['o', .7])
  };
  const ev = M.evaluate(qs, rankings);
  await t('evaluate groups', () => { const g = ev.groups['전체']; assert.strictEqual(g.n, 2); assert.strictEqual(g.hit1, .5); assert.strictEqual(g.hit3, 1); assert.strictEqual(g.mrr, .75); assert.strictEqual(g.exact1, .5); assert.strictEqual(g.keyHit5, 1); });
  await t('evaluate neg and auc', () => { assert.strictEqual(ev.neg.n, 2); assert.strictEqual(ev.neg.max, .7); assert.strictEqual(ev.auc, .75); });
  await t('threshold tradeoff', () => { const x = ev.thresholds.find((r) => r.t === .5); assert.strictEqual(x.recall, 1); assert.strictEqual(x.far, .5); const y = ev.thresholds.find((r) => r.t === .75); assert.strictEqual(y.recall, .5); assert.strictEqual(y.far, 0); assert.strictEqual(ev.recommend.far5.t, .71); assert.strictEqual(ev.recommend.far5.recall, .5); });
  await t('mutation: wrong gold changes result', () => { const bad = M.evaluate(qs.map((q) => q.id === 'p1' ? Object.assign({}, q, { gold: 'zzz' }) : q), rankings); assert.strictEqual(bad.groups['전체'].hit5, .5); assert.strictEqual(bad.missing.length, 1); });
  await t('markdown renders', () => { const md = M.markdown([{ name: 'm', ev }], { when: 'x' }); assert.ok(/AUC/.test(md) && /\| m \|/.test(md)); });

  // run.js 조각들
  await t('extractVectors shapes', () => {
    assert.deepStrictEqual(R.extractVectors({ result: { data: [[1, 2]] } }), [[1, 2]]);
    assert.deepStrictEqual(R.extractVectors({ data: [{ embedding: [1, 2] }] }), [[1, 2]]);
    assert.strictEqual(R.extractVectors({ data: [{ x: 1 }] }), null);
    assert.strictEqual(R.extractVectors({}), null);
  });
  await t('shrink normalises', () => { const v = R.shrink([3, 4, 100], 2); assert.ok(Math.abs(v[0] - .6) < 1e-6 && Math.abs(v[1] - .8) < 1e-6); });

  // 전체 흐름(가짜 서버). 주제 3개: 0 불, 1 물, 2 풀. 벡터는 주제 번호에서 만든다.
  const topicOf = (s) => /불/.test(s) ? 0 : /물/.test(s) ? 1 : /풀/.test(s) ? 2 : -1;
  const vec = (s, dim) => { const v = new Array(dim).fill(0), k = topicOf(s); if (k < 0) { v[dim - 1] = 1; } else v[k] = 1; return v; };
  const chunksDb = [
    { id: 1, doc_id: 'wiki/g/fire', idx: 0, heading: '', text: '불 이야기 열쇠' },
    { id: 2, doc_id: 'wiki/g/water@en', idx: 0, heading: '', text: '물 이야기' },
    { id: 3, doc_id: 'wiki/g/grass', idx: 0, heading: '', text: '풀 이야기' }
  ];
  const calls = [];
  const fake = async (url, init) => {
    calls.push(url);
    const body = init && init.body ? JSON.parse(init.body) : null;
    const J = (x, ok = true, status = 200) => ({ ok, status, json: async () => x, text: async () => JSON.stringify(x) });
    if (url.includes('/ai/run/@cf/baai/bge-m3')) return J({ success: true, result: { data: body.text.map((s) => vec(s, 1024)) } });
    if (url.includes('/ai/run/@cf/google/embeddinggemma-2')) { assert.ok([768, 256].includes(body.dimensions)); return J({ success: true, result: { data: body.input.map((s) => ({ embedding: vec(s, body.dimensions) })) } }); }
    if (url.includes('/rest/v1/kb_docs')) return J(chunksDb.map((c) => ({ id: c.doc_id, title: c.doc_id })));
    if (url.includes('/rest/v1/kb_chunks')) return J(chunksDb);
    if (url.includes('/rest/v1/rpc/kb_match256')) {
      const q = JSON.parse(body.query_embedding); assert.strictEqual(q.length, 256);
      return J(chunksDb.map((c) => ({ doc_id: c.doc_id, text: c.text, score: vec(c.text, 256).reduce((s, x, i) => s + x * q[i], 0) })).sort((a, b) => b.score - a.score));
    }
    if (url.includes('/rest/v1/rpc/kb_match')) {
      const q = JSON.parse(body.query_embedding), score = (c) => { const v = vec(c.text, 1024); return v.reduce((s, x, i) => s + x * q[i], 0); };
      return J(chunksDb.map((c) => ({ doc_id: c.doc_id, text: c.text, score: score(c) })).sort((a, b) => b.score - a.score));
    }
    throw new Error('예상 못한 주소 ' + url);
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbeval-'));
  const qf = path.join(dir, 'q.jsonl'), out = path.join(dir, 'out.json');
  fs.writeFileSync(qf, [
    { id: 'a', type: 'A', lang: 'ko', q: '불 알려줘', gold: 'wiki/g/fire', key: '열쇠', neg: false },
    { id: 'b', type: 'C', lang: 'en', q: '물 알려줘', gold: 'wiki/g/water', key: null, neg: false },
    { id: 'c', type: 'B', lang: 'ko', q: '전혀 다른 이야기', gold: null, key: null, neg: true }
  ].map((x) => JSON.stringify(x)).join('\n'));
  const env = { SUPABASE_URL: 'https://sb.example', SUPABASE_SERVICE_KEY: 'SECRETKEY', CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'TOK', GITHUB_STEP_SUMMARY: path.join(dir, 'sum.md') };
  const logs = [];
  const r = await R.main(['--questions', qf, '--out', out], env, { fetch: fake, log: (s) => logs.push(s), wait: 1 });
  await t('main runs both models', () => {
    assert.deepStrictEqual(r.results.map((x) => x.name), ['bge-m3 1024', 'gemma 768', 'gemma 512', 'gemma 256', 'gemma 128']);
    r.results.forEach((x) => { assert.strictEqual(x.ev.groups['전체'].hit1, 1, x.name); assert.strictEqual(x.ev.groups['전체'].keyHit5, 1); });
    assert.ok(r.results.every((x) => x.ev.neg.max <= 0.01 || x.ev.neg.n === 1));
  });
  await t('output files', () => { assert.ok(JSON.parse(fs.readFileSync(out, 'utf8')).md.includes('AUC')); assert.ok(fs.readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8').includes('Taloric 검색 평가')); });
  await t('no secrets in logs or urls', () => { assert.ok(!logs.join('\n').includes('SECRETKEY') && !logs.join('\n').includes('TOK')); calls.forEach((u) => assert.ok(!u.includes('SECRETKEY'))); });
  await t('--only bge skips gemma', async () => { calls.length = 0; await R.main(['--questions', qf, '--out', out, '--only', 'bge'], env, { fetch: fake, log() {}, wait: 1 }); assert.ok(!calls.some((u) => u.includes('embeddinggemma') || u.includes('kb_chunks'))); });
  await t('--only db256 searches the real 256 column', async () => {
    calls.length = 0;
    const r2 = await R.main(['--questions', qf, '--out', out, '--only', 'db256'], env, { fetch: fake, log() {}, wait: 1 });
    assert.deepStrictEqual(r2.results.map((x) => x.name), ['DB gemma 256 (실제 열)', 'DB gemma 256 + 게임 도우미', 'bge-m3 1024 (실제 열)']);
    assert.strictEqual(r2.results[1].ev.groups['전체'].hit1, 1);
    assert.strictEqual(r2.results[0].ev.groups['전체'].hit1, 1);
    assert.ok(calls.some((u) => u.includes('kb_match256')) && !calls.some((u) => u.includes('kb_chunks')));
  });
  await t('game mode reorders only game questions, scores untouched', async () => {
    const mk = (id, score) => ({ doc_id: id, text: '', score });
    const ranks = { g: [mk('wiki/stickseum/getting-started', 0.86), mk('wiki/stickseum/characters', 0.84)], n: [mk('wiki/stickseum/getting-started', 0.86), mk('wiki/stickseum/characters', 0.84)] };
    const qs = [{ id: 'g', type: 'G', q: 'Stickseum 캐릭터 추천', gold: 'wiki/stickseum/characters' }, { id: 'n', type: 'A', q: '오늘 날씨', gold: 'x' }];
    const out = await R.gameModeRank(qs, ranks);
    assert.deepStrictEqual(out.g.map((x) => x.doc_id), ['wiki/stickseum/characters', 'wiki/stickseum/getting-started']);
    assert.deepStrictEqual(out.g.map((x) => x.score), [0.84, 0.86]);
    assert.deepStrictEqual(out.n.map((x) => x.doc_id), ['wiki/stickseum/getting-started', 'wiki/stickseum/characters']);
    assert.strictEqual(R.top1Changes(qs, ranks, out).length, 1);
  });
  await t('missing env', async () => assert.rejects(R.main([], {}, { fetch: fake, log() {} }), /환경변수/));
  await t('gemma bad shape is fatal', async () => assert.rejects(R.gemmaEmbed(['x'], { fetch: async () => ({ ok: true, status: 200, json: async () => ({ success: true, result: { nope: 1 } }) }), accountId: 'a', token: 't', wait: 1 }), /모양/));
  await t('gemma retries 429 then ok', async () => { let k = 0; const f = async () => (++k < 3 ? { ok: false, status: 429, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ result: { data: [new Array(768).fill(0.1)] } }) }); const v = await R.gemmaEmbed(['x'], { fetch: f, accountId: 'a', token: 't', wait: 1 }); assert.strictEqual(v.length, 1); assert.strictEqual(k, 3); });
  console.log('knowledge-eval: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
