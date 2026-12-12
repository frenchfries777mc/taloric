#!/usr/bin/env node
// 승인된 위키백과 계획(plan.json)대로 글을 받아 256차원으로만 임베딩해 DB에 넣는다.
//   node knowledge/wikipedia/ingest.js --plan plan.json --approve <지문> [--dry-run] [--over-cap] [--max-docs N]
// 지켜야 할 것: 지문이 계획과 같아야 하고(사장님이 승인한 계획만), DB가 500MB 의 85% 에 닿으면 멈추고,
// 넣은 뒤 크기가 70% 를 넘을 것 같으면 --over-cap(사장님이 크기를 보고 따로 승인) 없이는 시작하지 않는다. 이미 넣은 글은 건너뛰어서 이어 돌려도 된다.
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, WIKI_CONTACT(선택)
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const L = require('./lib');
const { koExtracts, headings } = require('./collect');
const { chunkDoc, embedInputG } = require('../lib/chunk');
const { scanSecrets } = require('../lib/validate');

const MB = 1048576, LIMIT = 500 * MB, PLAN_CAP = 0.70, STOP = 0.85, LICENSE = 'CC BY-SA 4.0';
const wikiUrl = (title) => 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(String(title).replace(/ /g, '_'));

// 위키 쪽: 20개씩 본문 + 문서 번호(pageid) + 판 번호(revid)
async function fetchPages(api, titles) {
  const out = new Map();
  for (let i = 0; i < titles.length; i += 20) {
    const part = titles.slice(i, i + 20);
    let cont = null;
    for (let g = 0; g < 60; g++) {
      const j = await api(L.KO, { action: 'query', prop: 'extracts|revisions', rvprop: 'ids', explaintext: '1', exsectionformat: 'wiki', exlimit: 'max', redirects: '1', titles: part.join('|'), ...(cont || {}) });
      ((j.query && j.query.pages) || []).forEach((p) => {
        if (p.missing) return;
        const cur = out.get(p.title) || { title: p.title, pageid: p.pageid };
        if (p.extract) cur.text = headings(p.extract);
        if (p.revisions && p.revisions[0]) cur.revid = p.revisions[0].revid;
        out.set(p.title, cur);
      });
      if (!j.continue) break;
      cont = j.continue;
    }
  }
  return out;
}

// deps: { api, existing:Set(이미 들어간 글의 제목), embed256(texts), upsert(doc,chunks), dbBytes()→n, log }
async function ingest(plan, deps, opt) {
  const sum = { total: plan.items.length, skippedExisting: 0, added: 0, tooShort: 0, secret: 0, missing: 0, chunks: 0, errors: [], aborted: null, stopped: null, dryRun: !!opt.dryRun, bytesBefore: 0, bytesAfter: 0, projectedMb: null };
  const chunk = (plan.params && plan.params.chunk) || 500;
  if (!opt.approve || opt.approve !== plan.hash) { sum.aborted = '승인한 지문이 계획의 지문과 달라요'; return sum; }
  if (L.planHash(plan.items, chunk) !== plan.hash) { sum.aborted = '계획 파일이 지문과 맞지 않아요(파일이 바뀐 것 같아요)'; return sum; }

  sum.bytesBefore = await deps.dbBytes();
  const est = plan.estimate && plan.estimate['chunk' + chunk];
  const remaining = plan.items.filter((x) => !deps.existing.has(x.ko)).length;
  sum.projectedMb = est ? Math.round((sum.bytesBefore / MB) + est.totalMb * (remaining / Math.max(1, plan.items.length))) : null;
  if (sum.bytesBefore >= LIMIT * STOP) { sum.aborted = 'DB 가 이미 한도의 85% 를 넘었어요'; return sum; }
  if (sum.projectedMb != null && sum.projectedMb * MB > LIMIT * PLAN_CAP && !opt.overCap) { sum.aborted = '넣은 뒤 예상 크기 ' + sum.projectedMb + 'MB 가 계획 상한(350MB, 70%)을 넘어요. 크기를 보고 승인하셨다면 over_cap 을 켜고 다시 실행하세요'; return sum; }
  if (opt.dryRun) return sum;

  // 한 번에 받을 제목 묶음. 이미 있는 글은 건너뛴다.
  const todo = [];
  plan.items.forEach((x) => { if (deps.existing.has(x.ko)) sum.skippedExisting++; else todo.push(x); });
  const limit = opt.maxDocs || Infinity;
  const byTitle = new Map(todo.map((x) => [x.ko, x]));
  for (let i = 0; i < todo.length && sum.added < limit; i += 20) {
    const group = todo.slice(i, i + 20);
    let pages;
    try { pages = await fetchPages(deps.api, group.map((x) => x.ko)); } catch (e) { sum.errors.push({ id: group[0].ko, reason: String(e.message).slice(0, 200) }); if (sum.errors.length >= 10) { sum.aborted = '오류가 10번 나서 멈췄어요'; return sum; } continue; }
    const seenTitles = new Set(), jobs = [];
    for (const p of pages.values()) {
      const item = byTitle.get(p.title) || group.find((g) => g.ko === p.title);
      if (!item || seenTitles.has(p.title)) continue;
      seenTitles.add(p.title);
      if (!p.pageid || !p.text) { sum.missing++; continue; }
      const id = 'wikipedia/ko/' + p.pageid;
      const text = L.cut(p.text, item.tier);
      if (!text) { sum.tooShort++; continue; }
      if (scanSecrets(p.title + '\n' + text).length) { sum.secret++; continue; }
      const doc = { id, category: 'wikipedia', title: p.title, url: wikiUrl(p.title), lang: 'ko', visibility: 'public', topic: item.topic, text, updated: null, license: LICENSE, revision: p.revid || null };
      doc.content_hash = crypto.createHash('sha256').update(JSON.stringify([id, p.title, text, p.revid || 0])).digest('hex');
      const chunks = chunkDoc(doc, chunk);
      if (!chunks.length) { sum.tooShort++; continue; }
      jobs.push({ item, p, doc, chunks });
    }
    // 임베딩과 저장은 4개씩 동시에(위키 쪽 요청은 위에서 순서대로 한다)
    let next = 0;
    const work = async () => {
      while (next < jobs.length && !sum.aborted && sum.added < limit) {
        const { item, p, doc, chunks } = jobs[next++];
        try {
          const vecs = await deps.embed256(chunks.map((c) => embedInputG(doc, c)));
          if (vecs.length !== chunks.length) throw new Error('임베딩 개수가 달라요');
          await deps.upsert(doc, chunks.map((c, k) => ({ idx: c.idx, heading: c.heading, text: c.text, embedding: null, model: 'gemma256', embedding256: '[' + vecs[k].join(',') + ']' })));
          sum.added++; sum.chunks += chunks.length; deps.existing.add(item.ko); deps.existing.add(p.title);
        } catch (e) { if (sum.errors.length < 10) sum.errors.push({ id: doc.id, reason: String(e.message).slice(0, 200) }); if (sum.errors.length >= 10) sum.aborted = '오류가 10번 나서 멈췄어요'; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, work));
    if (sum.aborted) return sum;
    if ((i / 20) % 10 === 9) {   // 200개마다 크기 확인
      const b = await deps.dbBytes();
      if (b >= LIMIT * STOP) { sum.stopped = 'DB 가 한도의 85%(' + Math.round(b / MB) + 'MB)에 닿아서 멈췄어요'; break; }
      if (deps.log) deps.log('  ' + sum.added + '개 넣음, DB ' + Math.round(b / MB) + 'MB');
    }
  }
  sum.bytesAfter = await deps.dbBytes();
  return sum;
}
function summaryMd(s, hash) {
  const L2 = ['## 위키백과 넣기 결과' + (s.dryRun ? ' (시험 실행, DB는 안 바꿨어요)' : ''), '', '지문: `' + hash + '`', ''];
  if (s.aborted) L2.push('**멈춤:** ' + s.aborted, '');
  if (s.stopped) L2.push('**멈춤선:** ' + s.stopped, '');
  L2.push('| 항목 | 값 |', '|---|---|', '| 계획의 글 | ' + s.total + ' |', '| 새로 넣음 | ' + s.added + ' |', '| 이미 있어서 건너뜀 | ' + s.skippedExisting + ' |', '| 만든 조각 | ' + s.chunks + ' |', '| 본문이 너무 짧음 | ' + s.tooShort + ' |', '| 비밀처럼 보여 뺌 | ' + s.secret + ' |', '| 위키에서 못 찾음 | ' + s.missing + ' |',
    '| DB 크기 전 → 후 | ' + Math.round(s.bytesBefore / MB) + 'MB → ' + (s.bytesAfter ? Math.round(s.bytesAfter / MB) + 'MB' : '-') + ' |', '| 넣은 뒤 예상 | ' + (s.projectedMb == null ? '-' : s.projectedMb + 'MB') + ' |');
  if (s.errors.length) { L2.push('', '### 오류 (' + s.errors.length + ')'); s.errors.slice(0, 20).forEach((e) => L2.push('- `' + e.id + '` ' + e.reason)); }
  return L2.join('\n') + '\n';
}

module.exports = { ingest, summaryMd, fetchPages, wikiUrl, LICENSE };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; }, env = process.env;
    if (!process.env.KB_ALLOW_SUPABASE_WIKI) throw new Error('위키백과·위키미디어 자료는 Oracle 서고로 옮겨졌어요. 새로 넣을 때는 wikiextra-ingest 를 쓰세요(Supabase 에 다시 넣지 않아요).');
    ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) throw new Error(k + ' 가 필요해요'); });
    const plan = JSON.parse(fs.readFileSync(arg('--plan', 'plan.json'), 'utf8'));
    const { client } = require('../lib/supabase'), { embedGemma } = require('../lib/embed');
    const sb = client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
    const existing = await sb.listTitles('wikipedia');   // 이미 넣은 글은 건너뛴다(이어 돌릴 수 있다)
    const api = L.apiClient({});
    const sum = await ingest(plan, {
      api, existing,
      embed256: (t) => embedGemma(t, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 }),
      upsert: async (d, c) => { for (let a = 0; ; a++) { try { return await sb.upsertDoc(d, c); } catch (e) { if (a >= 3 || !/57014|timeout|HTTP 5\d\d/.test(String(e.message))) throw e; await new Promise((r) => setTimeout(r, 4000 * (a + 1))); } } },
      dbBytes: () => sb.dbBytes(), log: console.log
    }, { dryRun: a.includes('--dry-run'), approve: arg('--approve', ''), overCap: a.includes('--over-cap'), maxDocs: Number(arg('--max-docs', 0)) || 0 });
    const md = summaryMd(sum, plan.hash);
    console.log(md);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
    process.exit(sum.aborted || sum.errors.length ? 1 : 0);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
}
