// 검색 평가 실행기. 질문 200개(questions.jsonl)를 두 임베딩 방식으로 검색해 표로 비교한다.
//   bge-m3 1024   : 지금 서비스와 같다(DB에 있는 벡터를 kb_match 로 검색)
//   gemma 768/512/256/128 : embeddinggemma-2 로 모든 조각을 새로 임베딩해 메모리에서 검색한다(DB는 건드리지 않는다)
// 쓰기 작업은 없다. 필요한 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN
// 사용: node knowledge/eval/run.js [--only bge|gemma|both] [--out 파일] [--max-chunks N(시험용)]
'use strict';
const fs = require('fs');
const path = require('path');
const { embedTexts } = require('../lib/embed');
const { evaluate, markdown } = require('./metrics');

const GEMMA = '@cf/google/embeddinggemma-2';
const DIMS = [768, 512, 256, 128];
const TOP = 40;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadQuestions(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

// 여러 모양의 임베딩 응답에서 벡터 목록만 꺼낸다: {data:[{embedding}|[...]]}, {result:{data}}, base64 는 쓰지 않는다.
function extractVectors(j) {
  const d = (j && j.result && j.result.data) || (j && j.data) || (j && j.result && Array.isArray(j.result) ? j.result : null);
  if (!Array.isArray(d)) return null;
  const out = d.map((x) => Array.isArray(x) ? x : (x && Array.isArray(x.embedding) ? x.embedding : null));
  return out.every(Boolean) ? out : null;
}

async function gemmaEmbed(texts, o) {
  const f = o.fetch || fetch, batch = o.batch || 16, retries = o.retries == null ? 4 : o.retries, wait = o.wait == null ? 1500 : o.wait, conc = o.concurrency || 4;
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(o.accountId) + '/ai/run/' + GEMMA;
  const parts = [];
  for (let i = 0; i < texts.length; i += batch) parts.push(texts.slice(i, i + batch));
  const out = new Array(parts.length);
  let next = 0;
  async function one(part) {
    let lastErr;
    for (let a = 0; a <= retries; a++) {
      try {
        const r = await f(url, { method: 'POST', headers: { authorization: 'Bearer ' + o.token, 'content-type': 'application/json' }, body: JSON.stringify({ input: part, dimensions: 768 }) });
        if (r.status === 429 || r.status >= 500) throw new Error('HTTP ' + r.status);
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || j.success === false) throw Object.assign(new Error('gemma 임베딩 실패 HTTP ' + r.status + ' ' + JSON.stringify((j && j.errors) || '').slice(0, 200)), { fatal: true });
        const v = extractVectors(j);
        if (!v || v.length !== part.length) throw Object.assign(new Error('gemma 응답 모양이 달라요: ' + JSON.stringify(j).slice(0, 200)), { fatal: true });
        v.forEach((x) => { if (x.length !== 768) throw Object.assign(new Error('gemma 차원이 768 이 아니에요(' + x.length + ')'), { fatal: true }); });
        return v;
      } catch (e) {
        lastErr = e;
        if (e.fatal) throw e;
        await sleep(wait * Math.pow(2, a));
      }
    }
    throw new Error('gemma 임베딩 재시도 끝: ' + (lastErr && lastErr.message));
  }
  async function worker() {
    while (true) { const i = next++; if (i >= parts.length) return; out[i] = await one(parts[i]); if (o.onProgress) o.onProgress(i + 1, parts.length); }
  }
  await Promise.all(Array.from({ length: Math.min(conc, parts.length) }, worker));
  return [].concat.apply([], out);
}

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

async function gemmaRanks(questions, chunks, o) {
  const qv = await gemmaEmbed(questions.map((q) => 'task: search result | query: ' + q.q), o);
  const cv = await gemmaEmbed(chunks.map((c) => 'title: ' + c.title + ' | text: ' + (c.heading ? c.heading + '\n' : '') + String(c.text).slice(0, 6000)), o);
  const ids = questions.map((q) => q.id), res = {};
  DIMS.forEach((d) => { res['gemma ' + d] = rankAll(ids, qv.map((v) => shrink(v, d)), chunks, cv.map((v) => shrink(v, d)), TOP); });
  return res;
}

async function main(argv, env, deps) {
  deps = deps || {};
  const log = deps.log || ((s) => console.log(s));
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const only = arg('--only', 'both'), outFile = arg('--out', 'eval-result.json'), maxChunks = Number(arg('--max-chunks', 0)) || 0;
  ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) throw new Error(k + ' 환경변수가 없어요'); });
  const o = { fetch: deps.fetch || fetch, url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY, accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, wait: deps.wait, retries: deps.retries, concurrency: deps.concurrency, batch: deps.batch };
  const questions = loadQuestions(arg('--questions', path.join(__dirname, 'questions.jsonl')));
  const results = [];
  if (only === 'bge' || only === 'both') {
    log('bge-m3: 질문 ' + questions.length + '개 검색 중…');
    results.push({ name: 'bge-m3 1024', ev: evaluate(questions, await bgeRank(questions, o)) });
  }
  if (only === 'gemma' || only === 'both') {
    log('gemma: 조각 내려받는 중…');
    const chunks = await loadChunks(o, maxChunks);
    log('gemma: 조각 ' + chunks.length + '개 임베딩 중(몇 분 걸려요)…');
    let last = 0;
    const ranks = await gemmaRanks(questions, chunks, Object.assign({}, o, { onProgress: (i, n) => { if (i - last >= 100 || i === n) { last = i; log('  ' + i + '/' + n); } } }));
    DIMS.forEach((d) => results.push({ name: 'gemma ' + d, ev: evaluate(questions, ranks['gemma ' + d]) }));
  }
  const md = markdown(results, { when: new Date().toISOString().slice(0, 10), note: 'gemma 128~512 는 768 벡터의 앞부분만 잘라 길이를 맞춘 것(Matryoshka). 정답 글은 번역본도 같은 글로 셈.' });
  fs.writeFileSync(outFile, JSON.stringify({ results, md }, null, 1));
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md + '\n');
  log(md);
  return { results, md };
}

module.exports = { extractVectors, gemmaEmbed, shrink, rankAll, loadChunks, bgeRank, gemmaRanks, loadQuestions, main, DIMS };

if (require.main === module) main(process.argv.slice(2), process.env).catch((e) => { console.error(String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
