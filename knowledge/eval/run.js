// 검색 평가 실행기. 질문 200개(questions.jsonl)와 게임 질문 12개(questions-game.jsonl)를 두 임베딩 방식으로 검색해 표로 비교한다.
//   bge-m3 1024   : 지금 서비스와 같다(DB에 있는 벡터를 kb_match 로 검색)
//   gemma 768/512/256/128 : embeddinggemma-2 로 모든 조각을 새로 임베딩해 메모리에서 검색한다(DB는 건드리지 않는다)
// 쓰기 작업은 없다. 필요한 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN
// 사용: node knowledge/eval/run.js [--only bge|gemma|both|db256] [--out 파일] [--max-chunks N(시험용)]
'use strict';
const fs = require('fs');
const path = require('path');
const { embedTexts, embedGemma, extractVectors } = require('../lib/embed');
const { evaluate, markdown } = require('./metrics');

const GEMMA = '@cf/google/embeddinggemma-2';
const DIMS = [768, 512, 256, 128];
const TOP = 40;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadQuestions(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

const gemmaEmbed = (texts, o) => embedGemma(texts, Object.assign({}, o, { dimensions: 768 }));

// 앞 d개만 남기고 길이를 1로 맞춘다(Matryoshka)
function shrink(v, d) {
  let s = 0; const o = new Float32Array(d);
  for (let i = 0; i < d; i++) { o[i] = v[i]; s += v[i] * v[i]; }
  const n = Math.sqrt(s) || 1;
  for (let i = 0; i < d; i++) o[i] /= n;
  return o;
}

// 질문 벡터들과 조각 벡터들로 질문마다 상위 TOP 조각을 점수순으로 돌려준다
function rankAll(qIds, qVecs, chunks, cVecs, top) {
  const out = {};
  qVecs.forEach((qv, qi) => {
    const sc = new Float64Array(cVecs.length);
    for (let c = 0; c < cVecs.length; c++) { let s = 0; const cv = cVecs[c]; for (let i = 0; i < qv.length; i++) s += qv[i] * cv[i]; sc[c] = s; }
    const idx = Array.from(sc.keys()).sort((a, b) => sc[b] - sc[a]).slice(0, top || TOP);
    out[qIds[qi]] = idx.map((c) => ({ doc_id: chunks[c].doc_id, text: chunks[c].text, score: sc[c] }));
  });
  return out;
}

async function sbGet(o, p) {
  const r = await o.fetch(String(o.url).replace(/\/+$/, '') + '/rest/v1/' + p, { headers: { apikey: o.key, authorization: 'Bearer ' + o.key } });
  const t = await r.text();
  if (!r.ok) throw new Error('Supabase GET ' + p.split('?')[0] + ' → HTTP ' + r.status + ' ' + t.slice(0, 200));
  return JSON.parse(t);
}
async function sbPages(o, p) {
  const all = [];
  for (let from = 0; ; from += 1000) { const rows = await sbGet(o, p + '&limit=1000&offset=' + from); all.push.apply(all, rows); if (rows.length < 1000) break; }
  return all;
}

async function loadChunks(o, max) {
  const docs = await sbPages(o, 'kb_docs?select=id,title&order=id');
  const title = new Map(docs.map((d) => [d.id, d.title]));
  let rows = await sbPages(o, 'kb_chunks?select=id,doc_id,idx,heading,text&order=id');
  if (max) rows = rows.slice(0, max);
  return rows.map((r) => ({ doc_id: r.doc_id, text: r.text, heading: r.heading || '', title: title.get(r.doc_id) || r.doc_id }));
}

async function bgeRank(questions, o) {
  const vecs = await embedTexts(questions.map((q) => q.q), { fetch: o.fetch, accountId: o.accountId, token: o.token, batch: 16, wait: o.wait });
  const out = {};
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++; if (i >= questions.length) return;
      const r = await o.fetch(String(o.url).replace(/\/+$/, '') + '/rest/v1/rpc/kb_match', { method: 'POST', headers: { apikey: o.key, authorization: 'Bearer ' + o.key, 'content-type': 'application/json' }, body: JSON.stringify({ query_embedding: '[' + vecs[i].join(',') + ']', match_count: TOP }) });
      const t = await r.text();
      if (!r.ok) throw new Error('kb_match → HTTP ' + r.status + ' ' + t.slice(0, 200));
      out[questions[i].id] = JSON.parse(t).map((x) => ({ doc_id: x.doc_id, text: x.text, score: x.score }));
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}

// 새 256 열을 DB 에서 직접 검색한다(Worker 와 같은 길: 질문은 gemma 로 256 으로 만들고 kb_match256)
async function db256Rank(questions, o) {
  const vecs = await embedGemma(questions.map((q) => 'task: search result | query: ' + q.q), Object.assign({}, o, { dimensions: 256 }));
  const out = {};
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++; if (i >= questions.length) return;
      const r = await o.fetch(String(o.url).replace(/\/+$/, '') + '/rest/v1/rpc/kb_match256', { method: 'POST', headers: { apikey: o.key, authorization: 'Bearer ' + o.key, 'content-type': 'application/json' }, body: JSON.stringify({ query_embedding: '[' + vecs[i].join(',') + ']', match_count: TOP }) });
      const t = await r.text();
      if (!r.ok) throw new Error('kb_match256 → HTTP ' + r.status + ' ' + t.slice(0, 200));
      out[questions[i].id] = JSON.parse(t).map((x) => ({ doc_id: x.doc_id, text: x.text, score: x.score }));
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}

// 게임 도우미(worker/knowledge/worker.js 의 gameRerank)를 같은 순위표에 얹어 본다. 점수 값은 그대로, 순서만 바뀐다.
async function gameModeRank(questions, rankings) {
  const { gameRerank } = await import('../../worker/knowledge/worker.js');
  const out = {};
  questions.forEach((q) => { out[q.id] = gameRerank(rankings[q.id] || [], q.q); });
  return out;
}

// 게임 도우미가 1등 글을 바꾼 질문(앞쪽 몇 개)을 표 아래에 붙일 글로 만든다.
function top1Changes(questions, before, after) {
  const L = [];
  questions.forEach((q) => {
    const a = (before[q.id] || [])[0], b = (after[q.id] || [])[0];
    if (!a || !b || a.doc_id === b.doc_id) return;
    L.push('- `' + q.id + '` (' + q.type + ') ' + q.q.replace(/\n/g, ' ').slice(0, 60) + ' : `' + a.doc_id + '` → `' + b.doc_id + '`' + (q.gold ? ' (정답 `' + q.gold + '`)' : ' (자료 없어야 함)'));
  });
  return L;
}

async function gemmaRanks(questions, chunks, o) {
  const qv = await gemmaEmbed(questions.map((q) => 'task: search result | query: ' + q.q), o);
  const cv = await gemmaEmbed(chunks.map((c) => 'title: ' + c.title + ' | text: ' + (c.heading ? c.heading + '\n' : '') + String(c.text).slice(0, 6000)), o);
  const ids = questions.map((q) => q.id), res = {};
  DIMS.forEach((d) => { res['gemma ' + d] = rankAll(ids, qv.map((v) => shrink(v, d)), chunks, cv.map((v) => shrink(v, d)), TOP); });
  return res;
}

// 관리자 대시보드에 보여 줄 짧은 요약(방식별 전체 1등·5등·MRR·AUC). 질문 내용이나 긴 표는 담지 않는다.
function compactRun(results, only) {
  return { only, when: new Date().toISOString(), results: results.map((r) => { const g = (r.ev.groups && r.ev.groups['전체']) || {}; return { name: r.name, n: g.n || 0, hit1: g.hit1 == null ? null : g.hit1, hit5: g.hit5 == null ? null : g.hit5, mrr: g.mrr == null ? null : g.mrr, auc: r.ev.auc == null ? null : r.ev.auc }; }) };
}

async function main(argv, env, deps) {
  deps = deps || {};
  const log = deps.log || ((s) => console.log(s));
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const only = arg('--only', 'both'), outFile = arg('--out', 'eval-result.json'), maxChunks = Number(arg('--max-chunks', 0)) || 0;
  ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) throw new Error(k + ' 환경변수가 없어요'); });
  const o = { fetch: deps.fetch || fetch, url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY, accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, wait: deps.wait, retries: deps.retries, concurrency: deps.concurrency, batch: deps.batch };
  // 기본 질문 200개 + 게임 도우미 확인용 질문(questions-game.jsonl). make-questions.js 가 questions.jsonl 을 다시 만들어도 남도록 따로 둔다.
  const qFile = arg('--questions', null);
  const questions = qFile ? loadQuestions(qFile) : loadQuestions(path.join(__dirname, 'questions.jsonl')).concat(loadQuestions(path.join(__dirname, 'questions-game.jsonl')));
  const results = [];
  let gameNotes = [];
  if (only === 'bge' || only === 'both') {
    log('bge-m3: 질문 ' + questions.length + '개 검색 중…');
    results.push({ name: 'bge-m3 1024', ev: evaluate(questions, await bgeRank(questions, o)) });
  }
  if (only === 'db256') {
    log('DB 256 열: 질문 ' + questions.length + '개 검색 중…');
    const base256 = await db256Rank(questions, o);
    results.push({ name: 'DB gemma 256 (실제 열)', ev: evaluate(questions, base256) });
    const game256 = await gameModeRank(questions, base256);
    results.push({ name: 'DB gemma 256 + 게임 도우미', ev: evaluate(questions, game256) });
    gameNotes = top1Changes(questions, base256, game256);
    if (!arg('--no-bge')) results.push({ name: 'bge-m3 1024 (실제 열)', ev: evaluate(questions, await bgeRank(questions, o)) });
  }
  if (only === 'gemma' || only === 'both') {
    log('gemma: 조각 내려받는 중…');
    const chunks = await loadChunks(o, maxChunks);
    log('gemma: 조각 ' + chunks.length + '개 임베딩 중(몇 분 걸려요)…');
    let last = 0;
    const ranks = await gemmaRanks(questions, chunks, Object.assign({}, o, { onProgress: (i, n) => { if (i - last >= 100 || i === n) { last = i; log('  ' + i + '/' + n); } } }));
    DIMS.forEach((d) => results.push({ name: 'gemma ' + d, ev: evaluate(questions, ranks['gemma ' + d]) }));
  }
  let md = markdown(results, { when: new Date().toISOString().slice(0, 10), note: 'gemma 128~512 는 768 벡터의 앞부분만 잘라 길이를 맞춘 것(Matryoshka). 정답 글은 번역본도 같은 글로 셈.' });
  if (only === 'db256') md += '\n\n### 게임 도우미가 1등 글을 바꾼 질문 (' + gameNotes.length + '개)\n\n' + (gameNotes.slice(0, 40).join('\n') || '없음');
  fs.writeFileSync(outFile, JSON.stringify({ results, md }, null, 1));
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md + '\n');
  log(md);
  // --record: 요약을 kb_sync_runs(source = 'eval')에 남겨 관리자 대시보드가 최근 점수를 보여 주게 한다. 실패해도 평가 결과는 그대로다.
  if (argv.includes('--record')) {
    try { await require('../lib/supabase').client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY, fetch: o.fetch }).recordRun('eval', compactRun(results, only)); log('평가 요약을 남겼어요(관리자 대시보드용).'); }
    catch (e) { log('평가 요약은 못 남겼어요: ' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); }
  }
  return { results, md };
}

module.exports = { compactRun, gameModeRank, top1Changes, extractVectors, gemmaEmbed, shrink, rankAll, loadChunks, bgeRank, db256Rank, gemmaRanks, loadQuestions, main, DIMS };

if (require.main === module) main(process.argv.slice(2), process.env).catch((e) => { console.error(String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
