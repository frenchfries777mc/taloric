'use strict';
// node test/wikipedia.test.js  (바깥에 접속하지 않는다: 가짜 위키백과)
const assert = require('assert');
const L = require('../knowledge/wikipedia/lib');
const C = require('../knowledge/wikipedia/collect');
let n = 0;
const t = async (name, f) => { try { await f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };

(async () => {
  await t('topicOf', () => {
    assert.strictEqual(L.topicOf('Wikipedia:Vital articles/Level 4/Technology'), 'tech');
    assert.strictEqual(L.topicOf('Wikipedia:Vital articles/Level 5/Mathematics/Geometry'), 'math');
    assert.strictEqual(L.topicOf('Wikipedia:Vital articles/Level 4/Biological and health sciences'), 'bio');
    assert.strictEqual(L.topicOf('Wikipedia:Vital articles/Level 4'), 'other'); assert.strictEqual(L.topicOf('Wikipedia:Vital articles/Level/4/Technology'), 'tech');
    assert.strictEqual(L.topicOf('Wikipedia:Vital articles/Level 4/Weird Thing!'), 'weird_thing');
  });
  await t('mergeCandidates prefers lower level', () => {
    const m = L.mergeCandidates([{ ko: 'A', en: 'a', level: 5, topic: 'tech', views: 1 }, { ko: 'A', en: 'a', level: 4, topic: 'math', views: 1 }]);
    assert.strictEqual(m.length, 1); assert.strictEqual(m[0].level, 4); assert.strictEqual(m[0].topic, 'math');
  });
  await t('rank is level, views, title (deterministic)', () => {
    const r = L.rank([{ ko: 'b', level: 5, views: 9 }, { ko: 'c', level: 4, views: 1 }, { ko: 'a', level: 4, views: 1 }, { ko: 'd', level: 4, views: 5 }]);
    assert.deepStrictEqual(r.map((x) => x.ko), ['d', 'a', 'c', 'b']);
  });
  await t('tiers split', () => { const x = L.tiers(L.rank([1, 2, 3, 4, 5].map((i) => ({ ko: 'k' + i, level: 4, views: 10 - i, topic: 't' }))), 2, 2); assert.deepStrictEqual(x.map((y) => y.tier), ['full', 'full', 'lead', 'lead']); });
  await t('planHash stable and sensitive', () => {
    const a = [{ ko: 'x', tier: 'full', topic: 't' }], b = [{ ko: 'x', tier: 'lead', topic: 't' }]; assert.notStrictEqual(L.planHash(a, 500), L.planHash(a, 800));
    assert.strictEqual(L.planHash(a), L.planHash(a.map((x) => ({ ...x, views: 99 })))); assert.notStrictEqual(L.planHash(a), L.planHash(b));
  });
  await t('cut: caps at sentence, lead stops at first heading, too short is null', () => {
    const body = '가나다라마. '.repeat(1000);
    const full = L.cut(body, 'full'); assert.ok(full.length <= 4000 && full.length > 3000 && full.endsWith('.'));
    const lead = L.cut('첫 문단입니다. '.repeat(40) + '\n\n== 역사 ==\n' + '뒤 내용입니다. '.repeat(100), 'lead'); assert.ok(!lead.includes('뒤 내용') && lead.length > 200);
    assert.strictEqual(L.cut('짧음', 'full'), null); assert.strictEqual(L.cut(null, 'lead'), null);
  });
  await t('estimate scales by counts', () => {
    const s = [{ tier: 'full', text: 'x'.repeat(1000), heading: '' }, { tier: 'lead', text: 'y'.repeat(500), heading: '' }];
    const e = L.estimate(s, { full: 1000, lead: 2000 }, { chunker: (d) => [{ text: d.text, heading: '' }, { text: d.text, heading: '' }], perChunkOverhead: 1000 });
    assert.strictEqual(e.full.chunksPerDoc, 2); assert.ok(e.full.mb > e.lead.mb * 0 && e.totalMb === e.full.mb + e.lead.mb);
  });
  await t('api retries 429 and maxlag, fails on 404', async () => {
    let k = 0;
    const f = async () => { k++; if (k === 1) return { ok: false, status: 429 }; if (k === 2) return { ok: true, status: 200, json: async () => ({ error: { code: 'maxlag' } }) }; return { ok: true, status: 200, json: async () => ({ ok: 1 }) }; };
    const api = L.apiClient({ fetch: f, gap: 0, wait: 1 });
    assert.deepStrictEqual(await api(L.EN, { a: '1' }), { ok: 1 }); assert.strictEqual(k, 3);
    await assert.rejects(L.apiClient({ fetch: async () => ({ ok: false, status: 404 }), gap: 0, wait: 1 })(L.EN, {}), /404/);
  });
  await t('api honors Retry-After and keeps going', async () => {
    let k = 0; const f = async () => (++k < 3 ? { ok: false, status: 429, headers: { get: () => '0' } } : { ok: true, status: 200, json: async () => ({ ok: 2 }) });
    assert.deepStrictEqual(await L.apiClient({ fetch: f, gap: 0, wait: 1 })(L.EN, {}), { ok: 2 }); assert.strictEqual(k, 3);
  });
  await t('uaFor adds contact only when given', () => { assert.ok(!/github/.test(L.uaFor(''))); assert.ok(/github\.com\/x\/y/.test(L.uaFor('https://github.com/x/y'))); });
  await t('api sends a generic user agent only', async () => {
    let h; await L.apiClient({ fetch: async (u, i) => { h = i.headers; return { ok: true, status: 200, json: async () => ({}) }; }, gap: 0 })(L.EN, {});
    assert.ok(!/frenchfries|taloric|@/i.test(JSON.stringify(h)));
  });

  // 가짜 위키백과
  const pageLinksByTitle = {
    'Wikipedia:Vital articles/Level 4/Technology': ['Alpha', 'Beta', 'Gamma'],
    'Wikipedia:Vital articles/Level 4/Mathematics': ['Delta', 'Alpha'],
    'Wikipedia:Vital articles/Level 5/Technology/Computing': ['Epsilon', 'Zeta', 'Beta']
  };
  const koOf = { Alpha: '알파', Beta: '베타', Delta: '델타', Epsilon: '엡실론', Zeta: '제타' };   // Gamma 는 한국어판 없음
  const views = { 알파: 500, 베타: 300, 델타: 100, 엡실론: 900, 제타: 50 };
  const J = (x) => ({ ok: true, status: 200, json: async () => x });
  const fake = async (url) => {
    const u = new URL(url), p = Object.fromEntries(u.searchParams), ko = u.hostname === 'ko.wikipedia.org';
    if (!ko && p.list === 'allpages') {
      const lv = /Level (\d)\//.exec(p.apprefix)[1], all = Object.keys(pageLinksByTitle).filter((k) => k.includes('Level ' + lv + '/')).concat(lv === '4' ? ['Wikipedia:Vital articles/Level 4/Article alerts', 'Wikipedia:Vital articles/Level 4/Removed'] : []);
      if (!p.apcontinue && all.length > 1) return J({ query: { allpages: [{ title: all[0] }] }, continue: { apcontinue: 'x' } });
      return J({ query: { allpages: p.apcontinue ? all.slice(1).map((title) => ({ title })) : all.map((title) => ({ title })) } });
    }
    if (!ko && p.generator === 'links') return J({ query: { pages: (pageLinksByTitle[p.titles] || []).map((title) => ({ title })).concat([{ title: 'RedLink', missing: true }]) } });
    if (!ko && p.prop === 'langlinks') { const ts = p.titles.split('|'); return J({ query: { normalized: [], redirects: [], pages: ts.filter((x) => koOf[x]).map((x) => ({ title: x, langlinks: [{ lang: 'ko', title: koOf[x] }] })).concat(ts.filter((x) => !koOf[x]).map((x) => ({ title: x }))) } }); }
    if (ko && p.prop === 'pageviews') return J({ query: { pages: p.titles.split('|').map((title) => ({ title, pageviews: { d1: views[title] || 0, d2: 1 } })) } });
    if (ko && p.prop === 'extracts') {
      const ts = p.titles.split('|');
      const body = (x) => x + ' 소개입니다. ' + '문장이 이어집니다. '.repeat(30) + '\n\n== 역사 ==\n' + '역사 내용입니다. '.repeat(40);
      if (!p.excontinue && ts.length > 2) return J({ query: { pages: ts.slice(0, 2).map((x) => ({ title: x, extract: body(x) })) }, continue: { excontinue: 2 } });
      return J({ query: { pages: (p.excontinue ? ts.slice(2) : ts).map((x) => ({ title: x, extract: body(x) })) } });
    }
    throw new Error('예상 못한 요청 ' + url);
  };
  const opt = { levels: [4, 5], full: 3, lead: 2, sample: 10, gap: 0, wait: 1 };
  const { plan } = await C.run(opt, { fetch: fake, log() {} });
  await t('collect: candidates, ranking, tiers', () => {
    assert.strictEqual(plan.candidates, 5);   // Gamma(한국어판 없음)와 RedLink 제외
    assert.deepStrictEqual(plan.items.map((x) => x.ko), ['알파', '베타', '델타', '엡실론', '제타']);   // Level 4 먼저(조회수 순), 그 뒤 Level 5
    assert.deepStrictEqual(plan.items.map((x) => x.tier), ['full', 'full', 'full', 'lead', 'lead']);
    assert.strictEqual(plan.items[0].topic, 'tech');   // Alpha 는 Technology 와 Mathematics 둘 다에 있어도 첫 주제
    assert.strictEqual(plan.byTopic.tech.full, 2); assert.strictEqual(plan.byTopic.math.full, 1);
  });
  await t('collect: sample measured through continue paging', () => {
    assert.strictEqual(plan.sample.n, 5); assert.strictEqual(plan.sample.usable, 5);
    assert.ok(plan.estimate.chunk500.totalMb >= 0 && plan.estimate.chunk800.full.chunksPerDoc <= plan.estimate.chunk500.full.chunksPerDoc);
    assert.ok(/^[0-9a-f]{64}$/.test(plan.hash));
  });
  await t('collect: same input gives same hash', async () => { const again = await C.run(opt, { fetch: fake, log() {} }); assert.strictEqual(again.plan.hash, plan.hash); });
  await t('summary has hash, tiers and topics', () => { const md = C.summaryMd(plan); assert.ok(md.includes(plan.hash) && md.includes('| tech |') && /500자/.test(md)); });
  await t('headings converted for chunker', () => assert.strictEqual(C.headings('앞\n\n== 역사 ==\n내용\n=== 하위 ===\n끝'), '앞\n\n## 역사\n내용\n## 하위\n끝'));
  console.log('wikipedia: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
