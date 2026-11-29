#!/usr/bin/env node
// 허브 글 목록(hub-content.json)을 받아 Supabase 지식 라이브러리에 맞춘다.
//   node knowledge/sync.js [--source URL|파일] [--dry-run] [--force]
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN (시험 실행에는 필요 없다)
//          HUB_CONTENT_URL(기본 주소), MAX_EMBED_CHARS(한 번에 임베딩할 글자 수 상한)
'use strict';
const fs = require('fs');
const { runSync, summaryMarkdown, exitCode } = require('./lib/sync');
const { embedTexts, embedGemma, MODEL } = require('./lib/embed');
const { client } = require('./lib/supabase');

const HUB_CATEGORIES = ['wiki', 'site', 'game'];
const DEFAULT_SOURCE = 'https://frenchfries777.com/ai/hub-content.json';
const ALLOWED_HOSTS = ['frenchfries777.com', 'www.frenchfries777.com', 'frenchfries777mc.github.io'];
const MAX_BYTES = 40 * 1024 * 1024;

async function load(source) {
  if (/^https?:\/\//.test(source)) {
    const u = new URL(source);
    if (u.protocol !== 'https:' || ALLOWED_HOSTS.indexOf(u.hostname) < 0) throw new Error('허용되지 않은 주소예요: ' + u.hostname);
    const r = await fetch(source, { signal: AbortSignal.timeout(60000), headers: { 'user-agent': 'taloric-knowledge-sync' } });
    if (!r.ok) throw new Error('파일을 못 받았어요: HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('파일이 너무 커요');
    return JSON.parse(buf.toString('utf8'));
  }
  return JSON.parse(fs.readFileSync(source, 'utf8'));
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n) => args.indexOf(n) >= 0;
  const si = args.indexOf('--source');
  const source = (si >= 0 && args[si + 1]) || process.env.HUB_CONTENT_URL || DEFAULT_SOURCE;
  const dryRun = flag('--dry-run'), force = flag('--force');
  const env = process.env;

  let docs;
  try { docs = await load(source); } catch (e) { console.error('::error::' + e.message); process.exit(1); }

  let sb = null;
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) sb = client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
  else if (!dryRun) { console.error('::error::SUPABASE_URL 과 SUPABASE_SERVICE_KEY 가 필요해요'); process.exit(1); }
  if (!dryRun && !(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN)) { console.error('::error::CLOUDFLARE_ACCOUNT_ID 와 CLOUDFLARE_API_TOKEN 이 필요해요'); process.exit(1); }

  const existing = sb ? await sb.listHashes(HUB_CATEGORIES) : new Map();   // 허브 분류만: 위키백과 글은 이 동기화가 건드리지 않는다
  const deps = {
    existing, model: MODEL,
    embed: (texts) => embedTexts(texts, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN }),
    embed256: (texts) => embedGemma(texts, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 }),
    upsert: (d, chunks) => sb.upsertDoc(d, chunks),
    remove: (ids) => sb.deleteDocs(ids)
  };
  const opts = { dryRun, force };
  if (env.MAX_EMBED_CHARS) opts.maxEmbedChars = Number(env.MAX_EMBED_CHARS) || undefined;
  const sum = await runSync(docs, deps, opts);

  const md = summaryMarkdown(sum, source);
  console.log(md);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  if (sb && !dryRun) { try { await sb.recordRun(source, sum); } catch (e) { console.error('실행 기록은 못 남겼어요: ' + e.message); } }
  process.exit(exitCode(sum));
}

main().catch((e) => { console.error('::error::' + (e && e.message || e)); process.exit(1); });
