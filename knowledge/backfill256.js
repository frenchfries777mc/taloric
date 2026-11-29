#!/usr/bin/env node
// 256차원 벡터가 없는 조각을 embeddinggemma-2(256차원)로 채운다. 이어서 돌려도 안전하다(빈 것만 채운다).
//   node knowledge/backfill256.js [--dry-run] [--limit N]
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN
'use strict';
const fs = require('fs');
const { embedGemma } = require('./lib/embed');
const { embedInputG } = require('./lib/chunk');
const { client } = require('./lib/supabase');

// deps: { pending(limit)→rows, titles(ids)→Map, embed(texts)→vectors, save(rows), count()→n }
async function backfill(deps, opt) {
  opt = opt || {};
  const sum = { before: await deps.count(), filled: 0, rounds: 0, dryRun: !!opt.dryRun, errors: [] };
  if (opt.dryRun) return sum;
  const limit = opt.limit || Infinity, page = opt.page || 400;
  while (sum.filled < limit) {
    const rows = await deps.pending(Math.min(page, limit - sum.filled));
    if (!rows.length) break;
    const titles = await deps.titles(Array.from(new Set(rows.map((r) => r.doc_id))));
    const vecs = await deps.embed(rows.map((r) => embedInputG({ title: titles.get(r.doc_id) || r.doc_id }, { heading: r.heading, text: r.text })));
    if (vecs.length !== rows.length) throw new Error('임베딩 개수가 달라요');
    for (let i = 0; i < rows.length; i += 50) {
      const part = rows.slice(i, i + 50).map((r, k) => ({ id: r.id, embedding: '[' + vecs[i + k].join(',') + ']' }));
      let n;
      for (let a = 0; ; a++) {   // 시간 제한(statement timeout)이나 일시 오류는 늦춰서 3번까지 다시
        try { n = await deps.save(part); break; } catch (e) {
          if (a >= 3 || !/HTTP (5\d\d|429)/.test(String(e && e.message))) throw e;
          await new Promise((r) => setTimeout(r, (opt.wait == null ? 3000 : opt.wait) * Math.pow(2, a)));
        }
      }
      if (Number(n) !== part.length) { sum.errors.push('저장된 줄 수가 달라요: ' + n + '/' + part.length); throw new Error(sum.errors[sum.errors.length - 1]); }
    }
    sum.filled += rows.length; sum.rounds++;
    if (deps.log) deps.log('  ' + sum.filled + '개 채움');
  }
  sum.after = await deps.count();
  return sum;
}

async function main() {
  const args = process.argv.slice(2), env = process.env;
  const li = args.indexOf('--limit');
  ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) { console.error('::error::' + k + ' 가 필요해요'); process.exit(1); } });
  const sb = client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
  const sum = await backfill({
    count: () => sb.countChunks256(), pending: (n) => sb.pendingChunks256(n), titles: (ids) => sb.docTitles(ids),
    embed: (t) => embedGemma(t, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 }),
    save: (rows) => sb.setEmbeddings256(rows), log: console.log
  }, { dryRun: args.indexOf('--dry-run') >= 0, limit: li >= 0 ? Number(args[li + 1]) || undefined : undefined });
  const md = '## 256차원 채우기' + (sum.dryRun ? ' (시험 실행, DB는 안 바꿨어요)' : '') + '\n\n| 항목 | 개수 |\n|---|---|\n| 시작 전 비어 있던 조각 | ' + sum.before + ' |\n| 이번에 채움 | ' + sum.filled + ' |\n| 끝난 뒤 비어 있는 조각 | ' + (sum.after == null ? '-' : sum.after) + ' |\n';
  console.log(md);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
}

module.exports = { backfill };
if (require.main === module) main().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
