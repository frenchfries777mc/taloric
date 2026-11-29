'use strict';
// node test/gap-requests.test.js  (서고 후보 → 위키백과 넣기. 바깥에 접속하지 않는다: 위키 API 와 DB 는 가짜)
const assert = require('assert');
const R = require('../knowledge/wikipedia/requests');
const I = require('../knowledge/wikipedia/ingest');
const L = require('../knowledge/wikipedia/lib');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const body = (x) => x + ' 소개입니다. ' + '문장이 이어집니다. '.repeat(40) + '\n\n== 역사 ==\n' + '역사 내용입니다. '.repeat(60);

// 가짜 위키: 글 이름 → { pageid, text, disambig }, 리다이렉트, 검색
const WIKI = { 세종대왕: { id: 11, text: body('세종대왕') }, 이순신: { id: 12, text: body('이순신') }, 사과: { id: 13, text: '', disambig: true }, 광개토대왕: { id: 14, text: body('광개토대왕') } };
const REDIR = { 세종: '세종대왕' };
const SEARCH = { 세종대왕업적: '세종대왕', 이순신장군: '이순신' };
const calls = [];
const fakeApi = async (base, p) => {
  calls.push(p);
  if (p.list === 'search') { const h = SEARCH[String(p.srsearch).replace(/\s+/g, '')]; return { query: { search: h ? [{ title: h }] : [] } }; }
  const titles = String(p.titles).split('|');
  return { query: { pages: titles.map((x) => {
    const to = REDIR[x] || x, w = WIKI[to];
    if (!w) return { title: x, missing: true };
    const pg = { title: to, pageid: w.id };
    if (p.prop === 'pageprops') { if (w.disambig) pg.pageprops = { disambiguation: '' }; return pg; }
    pg.extract = w.text; pg.revisions = [{ revid: 900 + w.id }]; return pg;
  }) } };
};

(async () => {
  await t('resolveTitle: exact, redirect, search fallback, missing, disambiguation', async () => {
    assert.deepStrictEqual(await R.resolveTitle(fakeApi, '세종대왕'), { ko: '세종대왕' });
    assert.deepStrictEqual(await R.resolveTitle(fakeApi, '세종'), { ko: '세종대왕' });
    assert.deepStrictEqual(await R.resolveTitle(fakeApi, '세종대왕 업적'), { ko: '세종대왕' });
    assert.ok(/못 찾/.test((await R.resolveTitle(fakeApi, '없는글')).reason));
    assert.ok(/동음이의/.test((await R.resolveTitle(fakeApi, '사과')).reason));
  });

  const rows = [{ key: 'q1', topic: '세종' }, { key: 'q2', topic: '세종대왕' }, { key: 'q3', topic: '이순신' }, { key: 'q4', topic: '없는글' }, { key: 'q5', topic: '사과' }];
  let b;
  await t('buildPlan: dedupes same article, sorts, drops unresolved, stable hash', async () => {
    b = await R.buildPlan(rows, { api: fakeApi, existing: new Set() });
    assert.deepStrictEqual(b.plan.items.map((x) => x.ko), ['세종대왕', '이순신']);
    assert.deepStrictEqual(b.keysByKo.get('세종대왕'), ['q1', 'q2']);
    assert.deepStrictEqual(b.unresolved.map((u) => u.key), ['q4', 'q5']);
    assert.strictEqual(b.plan.hash, L.planHash(b.plan.items, 500));
    const again = await R.buildPlan(rows.slice().reverse(), { api: fakeApi, existing: new Set() });
    assert.strictEqual(again.plan.hash, b.plan.hash, '순서가 달라도 같은 지문');
    const other = await R.buildPlan(rows.concat([{ key: 'q6', topic: '광개토대왕' }]), { api: fakeApi, existing: new Set() });
    assert.notStrictEqual(other.plan.hash, b.plan.hash, '후보가 늘면 지문이 달라진다');
    assert.ok(b.plan.items.every((x) => x.tier === 'full' && x.topic === 'request'));
  });
  await t('buildPlan: caps one run at MAX', async () => {
    const many = Array.from({ length: R.MAX + 5 }, (_, i) => ({ key: 'k' + i, topic: '세종대왕' }));
    const m = await R.buildPlan(many, { api: fakeApi, existing: new Set() });
    assert.strictEqual(m.truncated, true);
  });
  await t('only the typed topic is sent to the wiki (never the question text)', () => {
    assert.ok(calls.every((c) => !/업적 알려줘|question/.test(JSON.stringify(c))));
    assert.ok(R.planMd(b, () => false).includes(b.plan.hash) && R.planMd(b, () => false).includes('없는글'));
  });

  await t('ingest through the existing path; added keys are the ones that really went in', async () => {
    const up = [], existing = new Set(['이순신']);   // 이순신은 이미 서고에 있음
    const bb = await R.buildPlan(rows, { api: fakeApi, existing });
    const sum = await I.ingest(bb.plan, { api: fakeApi, existing, embed256: async (xs) => xs.map(() => [0.5, 0.5]), upsert: async (d, c) => { up.push(d); }, dbBytes: async () => 80 * MB }, { approve: bb.plan.hash });
    assert.strictEqual(sum.aborted, null); assert.strictEqual(sum.added, 1); assert.strictEqual(sum.skippedExisting, 1);
    assert.strictEqual(up[0].title, '세종대왕'); assert.strictEqual(up[0].license, 'CC BY-SA 4.0'); assert.strictEqual(up[0].category, 'wikipedia');
    assert.deepStrictEqual(R.doneKeys(bb, existing).sort(), ['q1', 'q2', 'q3']);
  });
  await t('failed docs are not marked done', async () => {
    const existing = new Set(), bb = await R.buildPlan([{ key: 'a', topic: '세종대왕' }, { key: 'b', topic: '이순신' }], { api: fakeApi, existing });
    WIKI.이순신.text = '짧음';
    const sum = await I.ingest(bb.plan, { api: fakeApi, existing, embed256: async (xs) => xs.map(() => [0.5]), upsert: async () => {}, dbBytes: async () => 80 * MB }, { approve: bb.plan.hash });
    WIKI.이순신.text = body('이순신');
    assert.strictEqual(sum.tooShort, 1); assert.deepStrictEqual(R.doneKeys(bb, existing), ['a']);
  });
  await t('wrong approval hash does not write; size limits still apply', async () => {
    const up = [], existing = new Set();
    const deps = (bytes) => ({ api: fakeApi, existing, embed256: async (xs) => xs.map(() => [0.5]), upsert: async (d) => { up.push(d); }, dbBytes: async () => bytes });
    assert.ok((await I.ingest(b.plan, deps(80 * MB), { approve: 'nope' })).aborted);
    assert.ok(/85%/.test((await I.ingest(b.plan, deps(430 * MB), { approve: b.plan.hash, overCap: true })).aborted));
    assert.strictEqual(up.length, 0);
  });
  console.log('gap-requests: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
