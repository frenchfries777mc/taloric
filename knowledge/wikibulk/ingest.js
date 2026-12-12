#!/usr/bin/env node
// 승인한 대량 수집 계획(제목 목록)을 Oracle 서고에 넣는다. 제목을 120개씩 끊어 본문을 받고(짧은 글·성인 글 제외),
// 기존 넣기 흐름(codedocs/ingest.js)에 그대로 태운다: 비밀 모양 검사, 임베딩, 넣기, 크기 85% 멈춤. 이어 돌려도 안전하다(이미 있는 글은 건너뜀).
//   node knowledge/wikibulk/ingest.js --plan plan.json --approve <지문> [--shard 0/8] [--limit-gb 20] [--max-docs N] [--dry-run]
'use strict';
const fs = require('fs');
const X = require('../wikiextra/lib');
const W = require('../wikipedia/lib');
const B = require('./lib');
const I = require('../codedocs/ingest');

const SLICE = 120, MB = 1048576;

async function ingestTitles(titles, deps, opt) {
  const sum = { total: titles.length, fetched: 0, short: 0, adult: 0, skippedExisting: 0, added: 0, chunks: 0, errors: [], aborted: null, stopped: null };
  const log = deps.log || (() => {});
  for (let i = 0; i < titles.length && !sum.aborted && !sum.stopped; i += SLICE) {
    if (opt.maxDocs && sum.added >= opt.maxDocs) break;
    const part = titles.slice(i, i + SLICE).filter((t) => { if (deps.existing.has(B.idOf(t))) { sum.skippedExisting++; return false; } return true; });
    const items = [];
    for (let k = 0; k < part.length; k += 6) {
      const grp = part.slice(k, k + 6);
      const got = await Promise.all(grp.map(async (t) => { try { return X.cut(await X.extract(deps.api, t)); } catch (e) { return null; } }));
      grp.forEach((t, j) => {
        const text = got[j]; sum.fetched++;
        if (!text || text.length < X.MIN_TEXT) { sum.short++; return; }
        if (X.isAdult(t, text)) { sum.adult++; return; }
        items.push({ id: B.idOf(t), title: t, url: X.pageUrl(t), text, license: X.LICENSE, source: 'popular', topic: 'bulk' });
      });
    }
    if (opt.maxDocs && sum.added + items.length > opt.maxDocs) items.length = Math.max(0, opt.maxDocs - sum.added);   // 시험용 상한
    if (!items.length) continue;
    const plan = { hash: X.planHash(items), items, params: { chunk: 500 } };
    const s = await I.ingest(plan, { ...deps, lib: X }, { approve: plan.hash, overCap: true, maxDocs: opt.maxDocs ? Math.max(0, opt.maxDocs - sum.added) : 0 });
    sum.added += s.added; sum.chunks += s.chunks; sum.errors.push(...s.errors.slice(0, Math.max(0, 10 - sum.errors.length)));
    sum.bytesAfter = s.bytesAfter; if (s.aborted) sum.aborted = s.aborted; if (s.stopped) sum.stopped = s.stopped;
    log('  ' + Math.min(i + SLICE, titles.length) + '/' + titles.length + ' 살펴봄, 넣음 ' + sum.added + ', DB ' + Math.round((s.bytesAfter || 0) / MB) + 'MB');
  }
  return sum;
}

function summaryMd(s, hash, shard) {
  const L = ['## 위키백과 대량 넣기 결과 (조각 ' + shard.i + '/' + shard.n + ')', '', '지문: `' + hash + '`', ''];
  if (s.aborted) L.push('**멈춤:** ' + s.aborted, '');
  if (s.stopped) L.push('**멈춤선:** ' + s.stopped, '');
  L.push('| 항목 | 값 |', '|---|---|', '| 맡은 제목 | ' + s.total + ' |', '| 이미 있어 건너뜀 | ' + s.skippedExisting + ' |', '| 본문 받음 | ' + s.fetched + ' |', '| 짧아 뺌 | ' + s.short + ' |', '| 성인 글 뺌 | ' + s.adult + ' |', '| 새로 넣음 | ' + s.added + ' |', '| 조각 | ' + s.chunks + ' |', '| DB 크기(끝) | ' + (s.bytesAfter ? Math.round(s.bytesAfter / MB) + 'MB' : '-') + ' |');
  if (s.errors.length) { L.push('', '### 오류 (' + s.errors.length + ')'); s.errors.slice(0, 10).forEach((e) => L.push('- `' + e.id + '` ' + e.reason)); }
  return L.join('\n') + '\n';
}

module.exports = { ingestTitles, summaryMd };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; }, env = process.env;
    ['ORACLE_URL', 'ORACLE_WRITE_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) throw new Error(k + ' 가 필요해요'); });
    const plan = JSON.parse(fs.readFileSync(arg('--plan', 'plan.json'), 'utf8'));
    if (arg('--approve', '') !== plan.hash) throw new Error('승인한 지문이 계획의 지문과 달라요');
    if (B.titlesHash(plan.titles) !== plan.hash) throw new Error('계획 파일이 지문과 맞지 않아요(파일이 바뀐 것 같아요)');
    const sm = /^(\d+)\/(\d+)$/.exec(arg('--shard', '0/1')), shard = { i: Number(sm[1]), n: Number(sm[2]) };
    const mine = plan.titles.filter((_, k) => k % shard.n === shard.i);
    const sb = require('../lib/oracle').client({ url: env.ORACLE_URL, token: env.ORACLE_WRITE_TOKEN });
    const { embedGemma } = require('../lib/embed');
    const limitGb = Number(arg('--limit-gb', 20));
    const existing = await sb.listIds('wikipedia');
    console.log('맡은 제목 ' + mine.length + '개, 서고에 있는 위키백과 글 ' + existing.size + '개, 한도 ' + limitGb + 'GB');
    if (a.includes('--dry-run')) { const b = await sb.dbBytes(); console.log('시험 실행: DB ' + Math.round(b / MB) + 'MB, 넣지 않아요'); return; }
    const sum = await ingestTitles(mine, {
      existing, api: W.apiClient({ gap: 250 }), log: console.log, remove: null,
      embed256: (t) => embedGemma(t, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 }),
      upsert: async (d, c) => { for (let t = 0; ; t++) { try { return await sb.upsertDoc(d, c); } catch (e) { if (t >= 3 || !/57014|timeout|HTTP 5\d\d/.test(String(e.message))) throw e; await new Promise((r) => setTimeout(r, 4000 * (t + 1))); } } },
      limitBytes: limitGb * 1024 * MB, dbBytes: () => sb.dbBytes()
    }, { maxDocs: Number(arg('--max-docs', 0)) || 0 });
    const md = summaryMd(sum, plan.hash, shard);
    console.log(md);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
    process.exit(sum.aborted || sum.errors.length >= 10 ? 1 : 0);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
}
