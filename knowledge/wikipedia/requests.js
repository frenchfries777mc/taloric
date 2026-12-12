#!/usr/bin/env node
// 사장님이 관리자 화면에서 승인한 서고 후보(위키백과 글 제목)를 위키백과에서 받아 256차원으로 DB에 넣는다. 기존 넣기(ingest.js)를 그대로 쓴다.
//   node knowledge/wikipedia/requests.js                  → 계획만 만든다(DB 안 바꿈): 어떤 글이 들어갈지 표와 지문을 보여 준다
//   node knowledge/wikipedia/requests.js --approve <지문> → 같은 계획이 다시 만들어지고 지문이 같을 때만 넣는다. 넣은 후보는 "넣음" 으로 표시한다
// 사장님이 승인한 제목만 쓴다(질문 글은 위키백과에 보내지 않는다: 사장님이 적은 제목만 보낸다). 크기 한도는 ingest.js 와 같다(85% 멈춤, 70% 넘으면 --over-cap).
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, (넣을 때) CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, WIKI_CONTACT(선택)
'use strict';
const fs = require('fs');
const L = require('./lib');
const I = require('./ingest');

const MB_PER_DOC = 0.02, CHUNK = 500, MAX = 50;   // 글 하나(full 등급) 어림 크기, 조각 크기, 한 번에 넣을 최대 개수

// 제목 하나를 한국어판의 실제 글로 바꾼다: 같은 제목(리다이렉트 따라감) → 없으면 검색 첫 결과. 동음이의 쪽과 없는 글은 못 찾은 것으로 본다.
async function resolveTitle(api, topic) {
  const q = async (titles) => {
    const j = await api(L.KO, { action: 'query', prop: 'pageprops', ppprop: 'disambiguation', redirects: '1', titles });
    return ((j.query && j.query.pages) || [])[0] || null;
  };
  let p = await q(topic);
  if (!p || p.missing || p.invalid) {
    const j = await api(L.KO, { action: 'query', list: 'search', srsearch: topic, srlimit: '1', srnamespace: '0', srwhat: 'nearmatch' });
    let hit = ((j.query && j.query.search) || [])[0];
    if (!hit) { const j2 = await api(L.KO, { action: 'query', list: 'search', srsearch: topic, srlimit: '1', srnamespace: '0' }); hit = ((j2.query && j2.query.search) || [])[0]; }
    if (!hit) return { reason: '위키백과에서 못 찾았어요' };
    p = await q(hit.title);
    if (!p || p.missing) return { reason: '위키백과에서 못 찾았어요' };
  }
  if (p.pageprops && 'disambiguation' in p.pageprops) return { reason: '동음이의 쪽이에요(더 구체적인 제목이 필요해요)' };
  return { ko: p.title };
}

// rows: [{ key, topic, question }] → 계획. 같은 글을 가리키는 후보는 한 번만 넣는다(둘 다 "넣음" 이 된다).
async function buildPlan(rows, deps) {
  const items = [], unresolved = [], byKo = new Map();
  for (const r of rows.slice(0, MAX)) {
    let res;
    try { res = await resolveTitle(deps.api, r.topic); } catch (e) { res = { reason: '위키백과 조회 실패: ' + String(e.message).slice(0, 80) }; }
    if (!res.ko) { unresolved.push({ key: r.key, topic: r.topic, reason: res.reason }); continue; }
    if (!byKo.has(res.ko)) { byKo.set(res.ko, []); items.push({ ko: res.ko, en: null, tier: 'full', topic: 'request', level: 0, views: 0 }); }
    byKo.get(res.ko).push(r.key);
  }
  items.sort((a, b) => (a.ko < b.ko ? -1 : a.ko > b.ko ? 1 : 0));   // 항상 같은 순서(같은 지문)
  const hash = L.planHash(items, CHUNK);
  const fresh = items.filter((x) => !(deps.existing && deps.existing.has(x.ko))).length;
  const plan = { hash, created: new Date().toISOString().slice(0, 10), params: { chunk: CHUNK }, counts: { full: items.length, lead: 0 }, estimate: { chunk500: { totalMb: Math.ceil(items.length * MB_PER_DOC * 100) / 100 } }, items };
  return { plan, unresolved, keysByKo: byKo, fresh, truncated: rows.length > MAX };
}

function planMd(b, existingHas) {
  const L2 = ['## 서고 후보 → 위키백과 넣기 계획 (읽기만 했고 DB는 안 바꿨어요)', '', '**지문(승인할 값):** `' + b.plan.hash + '`', '', '| 위키백과 글 | 상태 |', '|---|---|'];
  b.plan.items.forEach((x) => L2.push('| ' + x.ko + ' | ' + (existingHas(x.ko) ? '이미 서고에 있음' : '새로 넣음') + ' |'));
  if (!b.plan.items.length) L2.push('| (없음) | 승인된 후보가 없거나 모두 못 찾았어요 |');
  if (b.unresolved.length) { L2.push('', '### 못 찾은 제목 (관리자 화면에서 제목을 고쳐 다시 승인해 주세요)'); b.unresolved.forEach((u) => L2.push('- `' + u.topic + '` ' + u.reason)); }
  if (b.truncated) L2.push('', '※ 한 번에 ' + MAX + '개까지만 계획에 넣었어요. 나머지는 다음에 다시 돌려 주세요.');
  L2.push('', '새로 넣을 글 ' + b.fresh + '개, 예상 크기 약 ' + b.plan.estimate.chunk500.totalMb + 'MB. 이 지문으로 다시 실행하면 넣어요.');
  return L2.join('\n') + '\n';
}

// 넣은 뒤: 서고에 들어간(또는 이미 있던) 글을 가리키는 후보를 "넣음" 으로 표시한다.
function doneKeys(b, existing) {
  const keys = [];
  b.keysByKo.forEach((ks, ko) => { if (existing.has(ko)) ks.forEach((k) => keys.push(k)); });
  return keys;
}

module.exports = { resolveTitle, buildPlan, planMd, doneKeys, MAX, MB_PER_DOC };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; }, env = process.env;
    ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY'].forEach((k) => { if (!env[k]) throw new Error(k + ' 가 필요해요'); });
    const approve = arg('--approve', '');
    if (approve) ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) throw new Error(k + ' 가 필요해요'); });
    const { client } = require('../lib/supabase'), { embedGemma } = require('../lib/embed');
    const sb = client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
    const rows = (await sb.approvedGaps()).filter((r) => r && r.key && typeof r.topic === 'string' && r.topic.trim()).map((r) => ({ key: r.key, topic: r.topic.trim(), question: r.question }));
    const existing = await sb.listTitles('wikipedia');
    if (env.ORACLE_WRITE_TOKEN) (await require('../lib/oracle').client({ url: env.ORACLE_URL || 'https://kb.frenchfries777.com', token: env.ORACLE_WRITE_TOKEN }).listTitles('wikipedia')).forEach((t) => existing.add(t));   // 옮겨 간 글도 "이미 있음"으로 본다
    const api = L.apiClient({});
    const b = await buildPlan(rows, { api, existing });
    const md = planMd(b, (t) => existing.has(t));
    console.log(md);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
    if (!approve) return;
    if (approve !== b.plan.hash) throw new Error('승인한 지문이 지금 계획과 달라요(후보나 위키백과가 바뀌었어요). 위 계획의 지문으로 다시 실행해 주세요');
    if (!b.plan.items.length) throw new Error('넣을 글이 없어요');
    const sum = await I.ingest(b.plan, {
      api, existing,
      embed256: (t) => embedGemma(t, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 }),
      upsert: async (d, c) => { for (let t = 0; ; t++) { try { return await sb.upsertDoc(d, c); } catch (e) { if (t >= 3 || !/57014|timeout|HTTP 5\d\d/.test(String(e.message))) throw e; await new Promise((r) => setTimeout(r, 4000 * (t + 1))); } } },
      dbBytes: () => sb.dbBytes(), log: console.log
    }, { approve, overCap: a.includes('--over-cap'), maxDocs: 0 });
    const out = I.summaryMd(sum, b.plan.hash);
    console.log(out);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, out);
    if (!sum.aborted) {
      const keys = doneKeys(b, existing);   // ingest 가 넣은 글은 existing 에 추가돼 있다
      if (keys.length) { const n = await sb.markGapsAdded(keys); console.log('후보 ' + n + '개를 "넣음" 으로 표시했어요'); }
    }
    process.exit(sum.aborted || sum.errors.length ? 1 : 0);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
}
