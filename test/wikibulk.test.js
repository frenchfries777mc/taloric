'use strict';
// node test/wikibulk.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const B = require('../knowledge/wikibulk/lib');
const P = require('../knowledge/wikibulk/plan');
const G = require('../knowledge/wikibulk/ingest');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const BODY = '이 글은 충분히 길게 쓴 설명입니다. '.repeat(40);
const PAGES = { 서울: BODY, 부산: BODY, 대구: BODY, 이미있는글: BODY, 짧은글: '짧다', 성인영화: BODY, 본문성인: '야동 이야기. ' + BODY };
const DAYS = { '2026/11/29': [['대문', 9e6], ['서울', 500], ['특수:검색', 400], ['이미있는글', 300], ['짧은글', 200], ['성인영화', 150], ['본문성인', 100]], '2026/11/28': [['서울', 400], ['부산', 350], ['대구', 20]] };
const getJson = async (u) => { const m = /\/(\d{4})\/(\d{2})\/(\d{2})$/.exec(u); const k = m[1] + '/' + m[2] + '/' + m[3]; if (!DAYS[k]) throw new Error('HTTP 404'); return { items: [{ articles: DAYS[k].map(([a, v]) => ({ article: a.replace(/ /g, '_'), views: v })) }] }; };
const api = async (base, p) => { if (p.prop === 'extracts') return { query: { pages: [{ title: p.titles, extract: PAGES[p.titles] ? '== 개요 ==\n' + PAGES[p.titles] : '' }] } }; throw new Error('모르는 호출'); };
let flaky = 0; const getJsonRaw = getJson;
const NOW = new Date(Date.UTC(2026, 10, 30));

(async () => {
  await t('lastDays counts back from yesterday across month edge', () => {
    assert.deepStrictEqual(B.lastDays(new Date(Date.UTC(2026, 2, 1)), 2), [{ y: 2026, m: 2, d: 28 }, { y: 2026, m: 2, d: 27 }]);
  });
  await t('topDays sums days, drops main page and namespaces, skips missing days', async () => {
    const r = await B.topDays(getJson, B.lastDays(NOW, 5), { gap: 0 });
    const m = new Map(r.ranked); assert.strictEqual(r.ok, 2);
    assert.strictEqual(m.get('서울'), 900); assert.ok(!m.has('대문') && !m.has('특수:검색')); assert.strictEqual(r.ranked[0][0], '서울');
  });
  const plan = (o) => P.run({ days: 2, max: 10, sample: 5, now: NOW, exclude: ['이미있는글'], dayGap: 0, dayWait: 1, ...o }, { api, getJson, log: () => {} });
  await t('topDays retries 429 and then succeeds, but gives up quickly on 404', async () => {
    let calls = 0; const gj = async (u) => { calls++; if (calls <= 2) throw new Error('HTTP 429'); return getJson(u); };
    const r = await B.topDays(gj, B.lastDays(NOW, 1), { gap: 0, wait: 1 });
    assert.strictEqual(r.ok, 1); assert.ok(calls >= 3);
    let c404 = 0; await B.topDays(async () => { c404++; throw new Error('HTTP 404'); }, B.lastDays(NOW, 1), { gap: 0, wait: 1 });
    assert.strictEqual(c404, 1);
  });
  await t('plan: dedupes existing titles, drops adult titles, hash binds titles', async () => {
    const p = await plan({ days: 2 });
    assert.ok(!p.titles.includes('이미있는글') && !p.titles.includes('성인영화'));
    assert.deepStrictEqual(p.titles, ['서울', '부산', '짧은글', '본문성인', '대구'].filter((x) => p.titles.includes(x)));
    assert.strictEqual(p.hash, B.titlesHash(p.titles)); assert.strictEqual((await plan({ max: 2 })).titles.length, 2);
    assert.notStrictEqual(p.hash, (await plan({ max: 2 })).hash); assert.ok(p.estimate.totalMb >= 0);
    assert.ok(P.summaryMd(p).includes(p.hash));
  });
  const page = (ti, ns, by, red) => '<page><title>' + ti + '</title><ns>' + ns + '</ns><id>1</id>' + (red ? '<redirect title="x" />' : '') + '<revision><text bytes="' + by + '" /></revision></page>\n';
  const XML = '<mediawiki>' + page('서울', 0, 90000) + page('부산', 0, 20000) + page('짧은글', 0, 100) + page('대문', 0, 9000, true) + page('분류:가', 14, 9000) + page('한국의 목록', 0, 50000) + page('대구', 0, 7000) + page('AT&amp;T', 0, 8000) + '</mediawiki>';
  const fakeStream = async () => (async function* () { yield XML.slice(0, 100); yield XML.slice(100, 400); yield XML.slice(400); })();
  await t('dump: keeps long non-redirect main articles, drops lists, handles split chunks and entities', async () => {
    const r = await B.dumpCandidates(await fakeStream(), { minBytes: 6000 });
    assert.deepStrictEqual(r.items.map((x) => x[0]).sort(), ['AT&T', '대구', '부산', '서울'].sort());
    assert.strictEqual(r.redirects, 1); assert.strictEqual(r.listy, 1); assert.strictEqual(r.short, 1);
    assert.deepStrictEqual(B.byHash(r.items), B.byHash(r.items.slice().reverse()));
  });
  await t('plan with dump: pageview titles first, dump titles after, dedupes and respects max', async () => {
    const p = await P.run({ days: 2, max: 10, sample: 5, now: NOW, exclude: ['부산'], dayGap: 0, dayWait: 1, dump: true, minBytes: 6000 }, { api, getJson, log: () => {}, dumpChunks: fakeStream });
    assert.strictEqual(p.titles[0], '서울'); assert.ok(!p.titles.includes('부산')); assert.ok(p.titles.includes('대구') && p.titles.includes('AT&T'));
    assert.strictEqual(new Set(p.titles).size, p.titles.length); assert.ok(p.params.dump.added >= 1);
    assert.strictEqual(p.hash, B.titlesHash(p.titles)); assert.ok(P.summaryMd(p).includes('덤프'));
    const q = await P.run({ days: 2, max: 2, sample: 5, now: NOW, exclude: [], dayGap: 0, dayWait: 1, dump: true }, { api, getJson, log: () => {}, dumpChunks: fakeStream });
    assert.strictEqual(q.titles.length, 2);
  });
  await t('plan refuses when too few days could be read', async () => {
    await assert.rejects(() => P.run({ days: 40, max: 5, sample: 2, now: NOW, exclude: [], dayGap: 0, dayWait: 1 }, { api, getJson, log: () => {} }), /읽은 날/);
  });
  const mkDeps = (extra) => {
    const upserts = []; let bytes = 1000;
    return { upserts, deps: { existing: new Set(), api, remove: null, embed256: async (a) => a.map(() => new Array(256).fill(0.1)), upsert: async (d, c) => { upserts.push([d, c]); bytes += 5000; }, limitBytes: 1e9, dbBytes: async () => bytes, ...extra } };
  };
  await t('ingest: fetches text, drops short and adult, writes wikipedia docs with license and url', async () => {
    const { upserts, deps } = mkDeps();
    const s = await G.ingestTitles(['서울', '부산', '짧은글', '본문성인', '없는글'], deps, {});
    assert.strictEqual(s.added, 2); assert.strictEqual(s.short, 2); assert.strictEqual(s.adult, 1); assert.strictEqual(s.errors.length, 0);
    const d = upserts.find((u) => u[0].title === '서울')[0];
    assert.strictEqual(d.id, 'wikipedia/ko/서울'); assert.strictEqual(d.category, 'wikipedia'); assert.strictEqual(d.license, 'Wikipedia, CC BY-SA 4.0'); assert.ok(d.url.startsWith('https://ko.wikipedia.org/wiki/'));
  });
  await t('ingest: resumes (skips ids already in the library) and respects max docs', async () => {
    const { deps } = mkDeps(); deps.existing.add('wikipedia/ko/서울');
    const s = await G.ingestTitles(['서울', '부산', '대구'], deps, { maxDocs: 1 });
    assert.strictEqual(s.skippedExisting, 1); assert.strictEqual(s.added, 1);
  });
  await t('ingest: stops when the library is past the size line', async () => {
    const { upserts, deps } = mkDeps({ limitBytes: 1000 });
    const s = await G.ingestTitles(['서울', '부산'], deps, {});
    assert.strictEqual(upserts.length, 0); assert.ok(s.aborted);
  });
  await t('ingest: stops for the day on the Cloudflare AI daily limit (429), not as a failure', async () => {
    const { upserts, deps } = mkDeps({ embed256: async () => { throw new Error('gemma 임베딩 재시도 끝: HTTP 429'); } });
    const s = await G.ingestTitles(['서울', '부산'], deps, {});
    assert.strictEqual(upserts.length, 0); assert.strictEqual(s.quota, true); assert.ok(s.stopped); assert.strictEqual(s.aborted, null); assert.strictEqual(s.complete, false);
  });
  await t('ingest: remembers short/adult titles, skips them next time, and says when every title was looked at', async () => {
    const { deps } = mkDeps();
    const s = await G.ingestTitles(['서울', '짧은글', '본문성인', '없는글'], deps, {});
    assert.deepStrictEqual(s.newSkips.sort(), ['본문성인', '없는글', '짧은글'].sort()); assert.strictEqual(s.complete, true);
    const again = mkDeps({ skip: new Set(s.newSkips) }).deps;
    const s2 = await G.ingestTitles(['짧은글', '본문성인', '부산'], again, {});
    assert.strictEqual(s2.skippedKnown, 2); assert.strictEqual(s2.added, 1); assert.strictEqual(s2.complete, true);
    const s3 = await G.ingestTitles(['서울', '부산', '대구'], mkDeps().deps, { maxDocs: 1 });
    assert.strictEqual(s3.complete, false);
  });
  await t('local embed: keeps the first 256 numbers, length 1, rounded like the Cloudflare path', async () => {
    const { to256 } = require('../knowledge/lib/embed-local');
    const full = new Float32Array(768); for (let k = 0; k < 768; k++) full[k] = k < 256 ? (k % 2 ? 0.3 : -0.1) : 9;
    const v = to256(full);
    assert.strictEqual(v.length, 256); assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-4);
    assert.ok(v.every((x) => Math.round(x * 1e5) / 1e5 === x)); assert.ok(v[0] < 0 && v[1] > 0);
  });
  console.log('wikibulk tests passed: ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
