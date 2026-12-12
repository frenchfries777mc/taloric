'use strict';
// node test/wikiextra.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const L = require('../knowledge/wikiextra/lib');
const C = require('../knowledge/wikiextra/collect');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const BODY = '이 글은 충분히 길게 쓴 설명입니다. '.repeat(40);
const PAGES = { 서울: BODY, 부산: BODY, 이미있는글: BODY, 짧은글: '짧다', 성인영화: BODY, 본문성인: '야동 이야기. ' + BODY, 랜덤A: BODY, 랜덤B: BODY, 랜덤짧음: '이 글은 짧은 토막입니다. '.repeat(20), 랜덤이미: BODY };
const TOP = { '2026/10': [['대문', 9e6], ['서울', 500], ['특수:검색', 400], ['이미있는글', 300], ['짧은글', 200], ['성인영화', 150], ['본문성인', 100]], '2026/09': [['서울', 400], ['부산', 350], ['없는글', 10]] };
const fakeGet = async (u) => { const m = /\/(\d{4})\/(\d{2})\/all-days/.exec(u); const k = m[1] + '/' + m[2]; if (!TOP[k]) throw new Error('HTTP 404'); return { items: [{ articles: TOP[k].map(([a, v]) => ({ article: a.replace(/ /g, '_'), views: v })) }] }; };
let rnd = ['랜덤A', '랜덤B', '랜덤짧음', '랜덤이미', '서울', '특수:무작위'];
const fakeApi = async (base, p) => {
  if (p.list === 'random') return { query: { random: rnd.map((title) => ({ title })) } };
  if (p.prop === 'extracts') return { query: { pages: [{ title: p.titles, extract: PAGES[p.titles] ? '== 개요 ==\n' + PAGES[p.titles] : '' }] } };
  throw new Error('모르는 호출');
};

(async () => {
  await t('lastMonths counts back from last full month', () => {
    assert.deepStrictEqual(L.lastMonths(new Date(Date.UTC(2026, 0, 15)), 2), [{ y: 2025, m: 12 }, { y: 2025, m: 11 }]);
    assert.deepStrictEqual(L.lastMonths(new Date(Date.UTC(2026, 10, 30)), 1), [{ y: 2026, m: 10 }]);
  });
  await t('topViews sums months, drops main page and namespaces', async () => {
    const r = await L.topViews(fakeGet, [{ y: 2026, m: 10 }, { y: 2026, m: 9 }, { y: 2026, m: 8 }]);
    const m = new Map(r);
    assert.strictEqual(m.get('서울'), 900); assert.ok(!m.has('대문') && !m.has('특수:검색'));
    assert.strictEqual(r[0][0], '서울');
  });
  const plan = () => C.run({ top: 5, random: 5, months: 2, now: new Date(Date.UTC(2026, 10, 30)), exclude: ['이미있는글', '랜덤이미'] }, { api: fakeApi, getJson: fakeGet, log: () => {} });
  await t('collect: dedupes against existing titles, drops short and adult, keeps license and url', async () => {
    const p = await plan(); const titles = p.items.map((x) => x.title);
    assert.ok(!titles.includes('이미있는글') && !titles.includes('랜덤이미') && !titles.includes('짧은글') && !titles.includes('성인영화') && !titles.includes('본문성인') && !titles.includes('랜덤짧음'), titles.join());
    assert.deepStrictEqual(titles.sort(), ['랜덤A', '랜덤B', '부산', '서울']);
    assert.strictEqual(p.stat.overlap, 0); assert.strictEqual(p.stat.top.adult, 2); assert.strictEqual(p.stat.top.dup, 1);
    const s = p.items.find((x) => x.title === '서울'); assert.strictEqual(s.license, 'Wikipedia, CC BY-SA 4.0'); assert.ok(s.url.startsWith('https://ko.wikipedia.org/wiki/')); assert.strictEqual(s.id, 'wikipedia/ko/서울');
    assert.strictEqual(p.items.filter((x) => x.topic === 'random').length, 2, '무작위에서 서울은 위쪽과 겹쳐 빠진다');
  });
  await t('plan is deterministic for same inputs and hash binds content', async () => {
    const a = await plan(), b = await plan(); assert.strictEqual(a.hash, b.hash);
    const c = await C.run({ top: 5, random: 0, months: 2, now: new Date(Date.UTC(2026, 10, 30)), exclude: [] }, { api: fakeApi, getJson: fakeGet, log: () => {} });
    assert.notStrictEqual(a.hash, c.hash);
  });
  await t('top cap respected', async () => {
    const p = await C.run({ top: 1, random: 0, months: 2, now: new Date(Date.UTC(2026, 10, 30)), exclude: [] }, { api: fakeApi, getJson: fakeGet, log: () => {} });
    assert.strictEqual(p.items.length, 1);
  });
  await t('summary mentions zero overlap and hash', async () => { const p = await plan(); const md = C.summaryMd(p); assert.ok(md.includes(p.hash) && md.includes('**0개**')); });
  await t('ingest refuses without --oracle', () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, ['knowledge/wikiextra/ingest.js', '--plan', 'x'], { encoding: 'utf8' });
    assert.notStrictEqual(r.status, 0); assert.ok(/--oracle/.test(r.stderr));
  });
  await t('shards split the work and merge back without duplicates', async () => {
    const o = { top: 2, random: 4, months: 2, now: new Date(Date.UTC(2026, 10, 30)), exclude: ['이미있는글', '랜덤이미'] };
    const a = await C.run({ ...o, shard: { i: 0, n: 2 } }, { api: fakeApi, getJson: fakeGet, log: () => {} });
    const b = await C.run({ ...o, shard: { i: 1, n: 2 } }, { api: fakeApi, getJson: fakeGet, log: () => {} });
    const m = C.mergePlans([a, b], o);
    const titles = m.items.map((x) => x.title);
    assert.strictEqual(new Set(titles).size, titles.length);
    assert.strictEqual(m.items.filter((x) => x.topic === 'top').length, 2);
    assert.strictEqual(m.items.filter((x) => x.topic === 'random').length, 2);
    assert.strictEqual(m.stat.overlap, 0);
  });
  console.log('wikiextra: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
