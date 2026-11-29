'use strict';
// node test/wikimedia.test.js  (바깥에 접속하지 않는다)
const assert = require('assert');
const L = require('../knowledge/wikimedia/lib');
const C = require('../knowledge/wikimedia/collect');
const I = require('../knowledge/wikimedia/ingest');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const MB = 1048576;
const BODY = '이 글은 충분히 길게 쓴 설명입니다. '.repeat(15);

// 가짜 위키 API: 사이트별 글 목록, 조회수, 본문
const SITE = {
  'ko.wikibooks.org': { 파이썬: BODY, '파이썬/변수': BODY + 'A', 수학: BODY, 짧은글: '짧다', 조회없음: BODY },
  'ko.wikiversity.org': { 물리학입문: BODY },
  'ko.wikisource.org': { 대한민국헌법: BODY, '대한민국헌법/제1조': BODY + 'B' }
};
const VIEWS = { 파이썬: 500, '파이썬/변수': 300, 수학: 900, 짧은글: 100, 물리학입문: 5, 대한민국헌법: 50, '대한민국헌법/제1조': 40 };
const calls = [];
const fakeApi = async (base, p) => {
  const host = new URL(base).hostname, pages = SITE[host]; calls.push([host, p.list || p.prop, p.titles]);
  if (p.list === 'allpages') { const k = Object.keys(pages); const from = p.apcontinue ? k.indexOf(p.apcontinue) : 0; const part = k.slice(from, from + 3); const more = from + 3 < k.length; return { query: { allpages: part.map((title) => ({ title })) }, ...(more ? { continue: { apcontinue: k[from + 3], continue: '-||' } } : {}) }; }
  if (p.prop === 'pageviews') return { query: { pages: p.titles.split('|').map((title) => ({ title, pageviews: VIEWS[title] ? { '2026-11-01': VIEWS[title] } : {} })) } };
  if (p.prop === 'extracts') return { query: { pages: [{ title: p.titles, extract: pages[p.titles] ? '== 개요 ==\n' + pages[p.titles] : '' }] } };
  throw new Error('모르는 호출');
};
const mkDeps = (o) => { const up = []; return { up, deps: { existing: new Set(), embed256: async (xs) => xs.map(() => [0.5, 0.5, 0.5, 0.5]), upsert: async (d, c) => { up.push({ d, c }); }, dbBytes: async () => 150 * MB, ...(o || {}) } }; };

(async () => {
  await t('pageUrl encodes title, keeps slash', () => { assert.strictEqual(L.pageUrl('ko.wikibooks.org', '파이썬/변수 설명'), 'https://ko.wikibooks.org/wiki/' + encodeURIComponent('파이썬') + '/' + encodeURIComponent('변수_설명')); });
  await t('allTitles pages through and caps', async () => { assert.strictEqual((await L.allTitles(fakeApi, 'ko.wikibooks.org', 100)).length, 5); assert.strictEqual((await L.allTitles(fakeApi, 'ko.wikibooks.org', 4)).length, 4); });
  const plan = () => C.run({ wikipediaTitles: ['수학'], pool: 100 }, { api: fakeApi, log: () => {} });
  await t('collect: drops same-title as wikipedia and too-short, keeps rest with license and project', async () => {
    const p = await plan(); const ids = p.items.map((x) => x.id);
    assert.ok(!ids.some((x) => x.includes('수학')) && !ids.includes('wm/wikibooks/짧은글'));
    assert.ok(ids.includes('wm/wikibooks/파이썬') && ids.includes('wm/wikibooks/파이썬/변수') && ids.includes('wm/wikiversity/물리학입문') && ids.includes('wm/wikisource/대한민국헌법'));
    const b = p.items.find((x) => x.id === 'wm/wikibooks/파이썬'); assert.strictEqual(b.license, 'Wikibooks, CC BY-SA 4.0'); assert.ok(b.url.startsWith('https://ko.wikibooks.org/wiki/')); assert.ok(b.text.startsWith('## 개요'));
    assert.strictEqual(p.stat.wikibooks.dupWikipedia, 1); assert.ok(p.stat.wikibooks.short >= 1);
    assert.ok(!p.items.some((x) => 'views' in x));
  });
  await t('collect: cap respected, most viewed first', async () => {
    const p = await C.run({ caps: { wikibooks: 1, wikiversity: 0, wikisource: 0 }, wikipediaTitles: [], pool: 100 }, { api: fakeApi, log: () => {} });
    assert.deepStrictEqual(p.items.map((x) => x.id), ['wm/wikibooks/수학']);
  });
  await t('hash stable, summary shows license/overlap', async () => { const a = await plan(), b = await plan(); assert.strictEqual(a.hash, b.hash); assert.ok(/지문/.test(C.summaryMd(a)) && /겹/.test(C.summaryMd(a)) && /CC BY-SA 4\.0/.test(C.summaryMd(a))); });
  await t('collect fails when nothing found', async () => { await assert.rejects(C.run({ caps: { wikibooks: 0, wikiversity: 0, wikisource: 0 } }, { api: fakeApi, log: () => {} }), /하나도/); });
  await t('ingest: category wikimedia, per-item license, topic, skips existing, 256 only', async () => {
    const p = await plan(); const { deps, up } = mkDeps({ existing: new Set(['wm/wikibooks/파이썬']), lib: L });
    const s = await I.ingest(p, deps, { approve: p.hash });
    assert.strictEqual(s.added, p.items.length - 1); assert.strictEqual(s.skippedExisting, 1);
    const d = up.find((x) => x.d.id === 'wm/wikisource/대한민국헌법');
    assert.strictEqual(d.d.category, 'wikimedia'); assert.strictEqual(d.d.license, 'Wikisource, CC BY-SA 4.0'); assert.strictEqual(d.d.topic, 'wikisource'); assert.strictEqual(d.c[0].embedding, null);
  });
  await t('ingest refuses wrong hash, tamper, and 85%', async () => {
    const p = await plan(); const a = mkDeps({ lib: L });
    assert.ok(/지문/.test((await I.ingest(p, a.deps, { approve: 'x' })).aborted));
    const bad = JSON.parse(JSON.stringify(p)); bad.items[0].text += '!'; assert.ok(/맞지 않아요/.test((await I.ingest(bad, a.deps, { approve: p.hash })).aborted));
    const b = mkDeps({ lib: L, dbBytes: async () => 430 * MB }); assert.ok(/85%/.test((await I.ingest(p, b.deps, { approve: p.hash })).aborted)); assert.strictEqual(b.up.length, 0);
  });
  console.log('wikimedia: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
