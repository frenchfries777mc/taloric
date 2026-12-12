#!/usr/bin/env node
// 승인한 코딩 문서 계획(plan.json)대로 문서를 256차원으로만 DB에 넣는다.
//   node knowledge/codedocs/ingest.js --plan plan.json --approve <지문> [--dry-run] [--over-cap] [--max-docs N]
// 지문이 계획과 다르면 시작하지 않는다. DB 500MB 의 85% 에 닿으면 멈추고, 넣은 뒤 70% 를 넘을 것 같으면 --over-cap 이 있어야 한다. 이어 돌려도 안전하다(이미 넣은 문서는 건너뜀).
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const L0 = require('./lib');
const { chunkDoc, embedInputG } = require('../lib/chunk');
const { scanSecrets } = require('../lib/validate');

const docHash = (id, title, text) => crypto.createHash('sha256').update(JSON.stringify([id, title, text])).digest('hex');
const scopeOf0 = (id) => String(id).split('/').slice(0, 2).join('/') + '/';   // 예: gamesrc/stickseum/
const MB = 1048576, LIMIT = 500 * MB, PLAN_CAP = 0.70, STOP = 0.85;

async function ingest(plan, deps, opt) {
  const L = deps.lib || L0;   // 같은 흐름을 다른 출처(lib)에도 쓴다
  const scopeOf = L.scopeOf || scopeOf0;   // 새로 고침 때 "사라진 글"을 가리는 단위(기본: id 앞 두 칸 = 한 게임)
  const sum = { total: plan.items.length, skippedExisting: 0, updated: 0, removed: 0, refresh: !!opt.refresh, added: 0, secret: 0, chunks: 0, errors: [], aborted: null, stopped: null, dryRun: !!opt.dryRun, bytesBefore: 0, bytesAfter: 0, projectedMb: null };
  const chunk = (plan.params && plan.params.chunk) || 500;
  if (!opt.approve || opt.approve !== plan.hash) { sum.aborted = '승인한 지문이 계획의 지문과 달라요'; return sum; }
  if (L.planHash(plan.items, chunk) !== plan.hash) { sum.aborted = '계획 파일이 지문과 맞지 않아요(파일이 바뀐 것 같아요)'; return sum; }
  const LIM = deps.limitBytes || LIMIT;   // Oracle 서고는 디스크가 넉넉해서 따로 정한다(Supabase 는 500MB)
  sum.bytesBefore = await deps.dbBytes();
  // 새로 고침 모드(opt.refresh): deps.hashes(id→content_hash)와 비교해 바뀐 글만 다시 넣고, 계획에 없는 옛 글은 같은 게임(앞 두 칸이 같은 id) 안에서만 지운다
  const have = opt.refresh ? deps.hashes : null;
  const todo = plan.items.filter((x) => {
    if (have) { if (have.get(x.id) === docHash(x.id, x.title, x.text)) { sum.skippedExisting++; return false; } return true; }
    if (deps.existing.has(x.id)) { sum.skippedExisting++; return false; } return true;
  });
  let stale = [];
  if (have) {
    const keep = new Set(plan.items.map((x) => x.id)), scopes = new Set(plan.items.map((x) => scopeOf(x.id)));
    stale = [...have.keys()].filter((id) => !keep.has(id) && scopes.has(scopeOf(id)));
    scopes.forEach((sc) => {
      const inScope = [...have.keys()].filter((id) => id.startsWith(sc)).length, gone = stale.filter((id) => id.startsWith(sc)).length;
      if (inScope >= 4 && gone > inScope / 2) {
        const msg = sc + ' 안의 글 ' + inScope + '개 중 ' + gone + '개를 지우게 돼요. 너무 많아서 멈췄어요(자료가 잘못 올라온 것 같아요)';
        // 매일 공략 반영(keepMassGone): 오늘 파일에 없는 같은 게임의 다른 출처 옛 글이 많을 수 있어서, 멈추지 않고 이 게임의 지우기만 건너뛴다(넣기는 계속, 아무것도 지우지 않는다)
        if (opt.allowMassGone && opt.allowMassGone === sc) { /* 사장님이 승인한 한 게임만: 지우기를 허용한다 */ } else if (opt.keepMassGone) { stale = stale.filter((id) => !id.startsWith(sc)); sum.keptScopes = (sum.keptScopes || []).concat(sc + ' ' + inScope + '개 중 ' + gone + '개'); } else sum.aborted = msg;
      }
    });
    if (sum.aborted) return sum;
    sum.removed = stale.length;
  }
  const est = plan.estimate && plan.estimate.totalMb;
  sum.projectedMb = est ? Math.round(sum.bytesBefore / MB + est * (todo.length / Math.max(1, plan.items.length))) : null;
  if (sum.bytesBefore >= LIM * STOP) { sum.aborted = 'DB 가 이미 한도의 85% 를 넘었어요'; return sum; }
  // 새로 고침(매일 공략 반영)은 같은 글을 덮어쓰는 일이라 크기가 거의 안 는다. 70% 선 대신 "이번에 늘어나는 양"이 5MB 를 넘는지 본다(85% 멈춤선은 그대로)
  if (opt.refresh && !opt.overCap) {
    const grow = est ? est * (todo.length / Math.max(1, plan.items.length)) : 0;
    if (grow > 5) { sum.aborted = '이번에 늘어날 크기가 약 ' + Math.round(grow) + 'MB 라 새로 고침 상한(5MB)을 넘어요. 확인하고 over_cap 을 켜고 다시 실행하세요'; return sum; }
  } else if (sum.projectedMb != null && sum.projectedMb * MB > LIM * PLAN_CAP && !opt.overCap) { sum.aborted = '넣은 뒤 예상 크기 ' + sum.projectedMb + 'MB 가 계획 상한(350MB, 70%)을 넘어요. 크기를 보고 승인하셨다면 over_cap 을 켜고 다시 실행하세요'; return sum; }
  if (opt.dryRun) return sum;

  const limit = opt.maxDocs || Infinity;
  const BATCH = 40;
  for (let i = 0; i < todo.length && sum.added < limit && !sum.aborted; i += BATCH) {
    const jobs = [];
    todo.slice(i, i + BATCH).forEach((x) => {
      if (scanSecrets(x.title + '\n' + x.text).length) { sum.secret++; return; }
      const doc = { id: x.id, category: L.CATEGORY, title: x.title, url: x.url, lang: 'ko', visibility: 'public', topic: x.source, text: x.text, updated: null, license: x.license, revision: null };
      doc.content_hash = crypto.createHash('sha256').update(JSON.stringify([doc.id, x.title, x.text])).digest('hex');
      const chunks = chunkDoc(doc, chunk);
      if (chunks.length) jobs.push({ x, doc, chunks });
    });
    if (!jobs.length) continue;
    let vecs;
    try {
      const inputs = []; jobs.forEach((j) => j.chunks.forEach((c) => inputs.push(embedInputG(j.doc, c))));
      vecs = await deps.embed256(inputs);
      if (vecs.length !== inputs.length) throw new Error('임베딩 개수가 달라요');
    } catch (e) { sum.errors.push({ id: jobs[0].doc.id, reason: String(e.message).slice(0, 200) }); if (sum.errors.length >= 10) sum.aborted = '오류가 10번 나서 멈췄어요'; continue; }
    let off = 0; jobs.forEach((j) => { j.vecs = vecs.slice(off, off + j.chunks.length); off += j.chunks.length; });
    let next = 0;
    const work = async () => {
      while (next < jobs.length && !sum.aborted && sum.added < limit) {
        const j = jobs[next++];
        try {
          await deps.upsert(j.doc, j.chunks.map((c, k) => ({ idx: c.idx, heading: c.heading, text: c.text, embedding: null, model: 'gemma256', embedding256: '[' + j.vecs[k].join(',') + ']' })));
          if (have && have.has(j.x.id)) sum.updated++;
          sum.added++; sum.chunks += j.chunks.length; if (deps.existing) deps.existing.add(j.x.id);
          if (deps.tables) { try { await deps.tables(j.doc); } catch (e) { sum.tableWarn = (sum.tableWarn || 0) + 1; if (deps.log && sum.tableWarn <= 3) deps.log('  표 저장은 건너뜀: ' + String(e.message).slice(0, 120)); } }   // 표 저장소(0012)가 아직 없어도 글 넣기는 멈추지 않는다
        } catch (e) { if (sum.errors.length < 10) sum.errors.push({ id: j.doc.id, reason: String(e.message).slice(0, 200) }); if (sum.errors.length >= 10) sum.aborted = '오류가 10번 나서 멈췄어요'; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, work));
    if (((i / BATCH) + 1) % 25 === 0) {   // 1,000개마다 크기 확인
      const b = await deps.dbBytes();
      if (b >= LIM * STOP) { sum.stopped = 'DB 가 한도의 85%(' + Math.round(b / MB) + 'MB)에 닿아서 멈췄어요'; break; }
      if (deps.log) deps.log('  ' + sum.added + '개 넣음, DB ' + Math.round(b / MB) + 'MB');
    }
  }
  if (have && stale.length && !opt.dryRun && !sum.aborted && !sum.stopped && !sum.errors.length && sum.added >= todo.length - sum.secret) await deps.remove(stale);
  else if (have && stale.length) sum.removed = 0;
  sum.bytesAfter = await deps.dbBytes();
  return sum;
}

function summaryMd(s, hash, label) {
  const L2 = ['## ' + (label || '코딩 문서') + ' 넣기 결과' + (s.dryRun ? ' (시험 실행, DB는 안 바꿨어요)' : ''), '', '지문: `' + hash + '`', ''];
  if (s.aborted) L2.push('**멈춤:** ' + s.aborted, '');
  if (s.stopped) L2.push('**멈춤선:** ' + s.stopped, '');
  if (s.keptScopes && s.keptScopes.length) L2.push('**지우기 건너뜀(옛 글은 그대로 둠):** ' + s.keptScopes.join(', '), '');
  L2.push('| 항목 | 값 |', '|---|---|', '| 계획의 문서 | ' + s.total + ' |', '| 새로 넣음' + (s.refresh ? '(그중 바뀐 글 ' + s.updated + ')' : '') + ' | ' + s.added + ' |', ...(s.refresh ? ['| 사라진 옛 글 지움 | ' + s.removed + ' |'] : []), '| 이미 있어서 건너뜀(바뀐 게 없음) | ' + s.skippedExisting + ' |', '| 만든 조각 | ' + s.chunks + ' |', '| 비밀처럼 보여 뺌 | ' + s.secret + ' |',
    '| DB 크기 전 → 후 | ' + Math.round(s.bytesBefore / MB) + 'MB → ' + (s.bytesAfter ? Math.round(s.bytesAfter / MB) + 'MB' : '-') + ' |', '| 넣은 뒤 예상 | ' + (s.projectedMb == null ? '-' : s.projectedMb + 'MB') + ' |');
  if (s.errors.length) { L2.push('', '### 오류 (' + s.errors.length + ')'); s.errors.slice(0, 20).forEach((e) => L2.push('- `' + e.id + '` ' + e.reason)); }
  return L2.join('\n') + '\n';
}

module.exports = { ingest, summaryMd, cli, docHash };

function cli(L, label) {
  return (async () => {
    const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; }, env = process.env;
    const toOracle = a.includes('--oracle');   // 큰 자료는 Oracle 서고에 넣는다(ORACLE_URL, ORACLE_WRITE_TOKEN)
    (toOracle ? ['ORACLE_URL', 'ORACLE_WRITE_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] : ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']).forEach((k) => { if (!env[k]) throw new Error(k + ' 가 필요해요'); });
    const plan = JSON.parse(fs.readFileSync(arg('--plan', 'plan.json'), 'utf8'));
    const { client } = require('../lib/supabase'), { embedGemma } = require('../lib/embed');
    const sb = toOracle ? require('../lib/oracle').client({ url: env.ORACLE_URL, token: env.ORACLE_WRITE_TOKEN }) : client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
    const refresh = a.includes('--refresh');
    const existing = refresh ? new Set() : await sb.listIds(L.CATEGORY);
    const hashes = refresh ? await sb.listHashes([L.CATEGORY]) : null;
    const sum = await ingest(plan, {
      existing, hashes, lib: L, remove: (ids) => sb.deleteDocs(ids),
      embed256: (t) => embedGemma(t, { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 }),
      upsert: async (d, c) => { for (let a = 0; ; a++) { try { return await sb.upsertDoc(d, c); } catch (e) { if (a >= 3 || !/57014|timeout|HTTP 5\d\d/.test(String(e.message))) throw e; await new Promise((r) => setTimeout(r, 4000 * (a + 1))); } } },
      tables: L.CATEGORY === 'gamesrc' ? async (d) => sb.setTables(d.id, require('../tables/parse').extractTables(d)) : null,   // 게임 자료는 넣을 때 표도 구조화한다(계산 답변)
      limitBytes: toOracle ? 20 * 1024 * MB : 0,
      dbBytes: () => sb.dbBytes(), log: console.log
    }, { dryRun: a.includes('--dry-run'), approve: arg('--approve', ''), overCap: a.includes('--over-cap'), refresh, keepMassGone: a.includes('--keep-mass-gone'), allowMassGone: arg('--allow-mass-gone', ''), maxDocs: Number(arg('--max-docs', 0)) || 0 });
    const md = summaryMd(sum, plan.hash, label);
    console.log(md);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
    process.exit(sum.aborted || sum.errors.length ? 1 : 0);
  })().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
}

if (require.main === module) cli(L0, '코딩 문서');
