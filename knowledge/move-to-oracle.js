// 위키백과·위키미디어 조각을 Supabase 에서 Oracle 서고로 복사하고, 옮겨진 것이 같은지 맞춰 본다. Supabase 쪽은 건드리지 않는다(지우지 않는다).
//   node knowledge/move-to-oracle.js copy   [--categories wikipedia,wikimedia] [--dry-run] [--max-docs N] [--minutes M]
//   node knowledge/move-to-oracle.js verify [--categories ...] [--samples N]
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, ORACLE_URL, ORACLE_WRITE_TOKEN
// copy 는 이어 돌려도 안전하다(Oracle 에 같은 지문으로 이미 있는 글은 건너뛴다).
'use strict';
const sbClient = require('./lib/supabase').client;
const orClient = require('./lib/oracle').client;

const DEFAULT_CATS = ['wikipedia', 'wikimedia'];
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, n = 4) { let e; for (let i = 0; i < n; i++) { try { return await fn(); } catch (x) { e = x; await sleep(500 * (i + 1) * (i + 1)); } } throw e; }

function rest(o) {
  const f = o.fetch || fetch, base = String(o.url).replace(/\/+$/, '');
  const headers = { apikey: o.key, authorization: 'Bearer ' + o.key };
  return async (path) => {
    const r = await f(base + '/rest/v1/' + path, { headers });
    const t = await r.text();
    if (!r.ok) throw new Error('Supabase GET ' + path.split('?')[0] + ' → HTTP ' + r.status + ' ' + t.slice(0, 200));
    return t ? JSON.parse(t) : [];
  };
}
async function listDocs(get, cats) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await retry(() => get('kb_docs?select=id,category,title,url,lang,license,content_hash&category=in.(' + cats.map(enc).join(',') + ')&order=id&limit=1000&offset=' + from));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
const chunksOf = (get, id) => retry(() => get('kb_chunks?select=idx,heading,text,embedding256&doc_id=eq.' + enc(id) + '&order=idx&limit=1000'));

// deps: { get, oracle:{listHashes, upsertDoc, dbBytes}, log }
async function copy(deps, cats, opt) {
  const s = { docs: 0, already: 0, copied: 0, chunks: 0, noVector: 0, errors: [], stopped: null, dryRun: !!opt.dryRun };
  const docs = await listDocs(deps.get, cats);
  s.docs = docs.length;
  const have = await deps.oracle.listHashes(cats);
  const todo = docs.filter((d) => have.get(d.id) !== d.content_hash);
  s.already = docs.length - todo.length;
  s.bytesBefore = await deps.oracle.dbBytes();
  if (opt.dryRun) { s.wouldCopy = todo.length; return s; }
  const queue = todo.slice(0, opt.maxDocs || Infinity), deadline = Date.now() + (opt.minutes || 330) * 60000;
  let i = 0;
  async function worker() {
    for (;;) {
      if (Date.now() > deadline) { s.stopped = '시간이 다 돼서 멈췄어요(이어 돌리면 됩니다)'; return; }
      const d = queue[i++]; if (!d) return;
      try {
        const ch = await chunksOf(deps.get, d.id);
        if (!ch.length || ch.some((c) => typeof c.embedding256 !== 'string')) { s.noVector++; s.errors.push(d.id + ': 조각/벡터 없음'); continue; }
        await retry(() => deps.oracle.upsertDoc(d, ch));
        s.copied++; s.chunks += ch.length;
        if (s.copied % 500 === 0) deps.log('복사 ' + s.copied + '/' + queue.length + ' 글');
      } catch (e) { s.errors.push(d.id + ': ' + String(e.message).slice(0, 150)); if (s.errors.length > 50) { s.stopped = '오류가 50개를 넘어서 멈췄어요'; return; } }
    }
  }
  await Promise.all(Array.from({ length: opt.concurrency || 6 }, worker));
  s.bytesAfter = await deps.oracle.dbBytes();
  return s;
}

// 맞춰 보기: (1) 분류별 글·조각 수 (2) Supabase 에 있는 조각 몇 개를 질문 벡터로 삼아 양쪽 검색 결과가 같은지
async function verify(deps, cats, opt) {
  // Oracle 에는 위키백과 추가분(wikiextra) 같은 다른 글도 들어 있어서, 분류 전체 수 대신 "Supabase 에 있는 글"만 골라 맞춰 본다.
  const r = { docs: 0, missing: 0, hashDiff: 0, chunks: { supabase: 0, oracle: 0 }, countsOk: false, overlap: null, top1Same: null, oracleMs: null, samples: 0, oracleOnlyDocs: 0 };
  const sbDocs = await deps.sbDocs(cats), hashes = await deps.oracleHashes(cats), cc = await deps.oracleChunkCounts(cats);
  const ids = new Set(sbDocs.map((d) => d.id));
  r.docs = sbDocs.length;
  sbDocs.forEach((d) => { if (!hashes.has(d.id)) r.missing++; else if (hashes.get(d.id) !== d.content_hash) r.hashDiff++; r.chunks.oracle += cc[d.id] || 0; });
  r.oracleOnlyDocs = [...hashes.keys()].filter((k) => !ids.has(k)).length;
  r.chunks.supabase = await deps.sbChunkTotal(cats);
  r.countsOk = r.missing === 0 && r.hashDiff === 0 && r.chunks.supabase === r.chunks.oracle;
  const qs = await deps.sampleVectors(opt.samples || 150);
  let hit = 0, tot = 0, top1 = 0, ms = [];
  for (const q of qs) {
    const a = await deps.sbMatch(q, cats);
    const t0 = Date.now(); const b = await deps.oracleMatch(q); ms.push(Date.now() - t0);
    const bs = b.filter((x) => ids.has(x.doc_id));     // 같은 글 집합 안에서만 비교
    const ob = new Set(bs.slice(0, a.length).map((x) => x.doc_id + '#' + x.idx));
    a.forEach((x) => { tot++; if (ob.has(x.doc_id + '#' + x.idx)) hit++; });
    if (a[0] && bs[0] && a[0].doc_id === bs[0].doc_id && a[0].idx === bs[0].idx) top1++;
  }
  r.samples = qs.length;
  r.overlap = tot ? hit / tot : null; r.top1Same = qs.length ? top1 / qs.length : null;
  ms.sort((x, y) => x - y); r.oracleMs = ms.length ? { median: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)] } : null;
  return r;
}

async function main(argv, env) {
  const mode = argv[0], arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const cats = String(arg('--categories', DEFAULT_CATS.join(','))).split(',').map((x) => x.trim()).filter(Boolean);
  for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'ORACLE_URL', 'ORACLE_WRITE_TOKEN']) if (!env[k]) throw new Error(k + ' 가 없어요');
  const get = rest({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
  const oracle = orClient({ url: env.ORACLE_URL, token: env.ORACLE_WRITE_TOKEN });
  if (mode === 'copy') {
    const s = await copy({ get, oracle, log: console.log }, cats, { dryRun: argv.includes('--dry-run'), maxDocs: Number(arg('--max-docs', 0)) || 0, minutes: Number(arg('--minutes', 330)) });
    console.log(JSON.stringify(s, null, 1));
    return s.errors.length || s.stopped ? 1 : 0;
  }
  if (mode === 'verify') {
    const post = (path, body) => retry(async () => {
      const r = await fetch(String(env.ORACLE_URL).replace(/\/+$/, '') + path, { method: 'POST', headers: { authorization: 'Bearer ' + env.ORACLE_WRITE_TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error('Oracle ' + path + ' → HTTP ' + r.status); return r.json();
    });
    const sbRpc = async (name, body) => { const r = await fetch(env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error('rpc ' + name + ' ' + r.status); return r.json(); };
    const deps = {
      sbDocs: (cs) => listDocs(get, cs),
      sbChunkTotal: async (cs) => { let n = 0; for (const c of cs) n += await sbCount(env, 'kb_chunks?select=id,kb_docs!inner(category)&kb_docs.category=eq.' + enc(c)); return n; },
      oracleHashes: async (cs) => new Map(Object.entries(await post('/w/hashes', { categories: cs }))),
      oracleChunkCounts: (cs) => post('/w/chunkcounts', { categories: cs }),
      sampleVectors: async (n) => {
        const docs = await listDocs(get, cats), out = [];
        for (let i = 0; i < n && docs.length; i++) { const d = docs[Math.floor(Math.random() * docs.length)]; const rows = await chunksOf(get, d.id); if (rows.length) out.push(rows[Math.floor(Math.random() * rows.length)].embedding256); }
        return out;
      },
      sbMatch: (q, cs) => sbRpc('kb_match256s', { query_embedding: q, match_count: 8, p_categories: cs }),
      oracleMatch: (q) => post('/w/match', { query_embedding: q, match_count: 50 })
    };
    const r = await verify(deps, cats, { samples: Number(arg('--samples', 150)) });
    console.log(JSON.stringify(r, null, 1));
    return r.countsOk && r.overlap != null && r.overlap >= 0.9 ? 0 : 1;
  }
  throw new Error('copy 또는 verify 를 쓰세요');
}
async function sbCount(env, path) {
  const full = /select=/.test(path) ? path : path.replace('?', '?select=id&');
  const r = await fetch(env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/' + full + '&limit=1', { headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, prefer: 'count=exact' } });
  const m = /\/(\d+)$/.exec(r.headers.get('content-range') || ''); if (!r.ok || !m) throw new Error('count ' + path.split('?')[0] + ' ' + r.status); return Number(m[1]);
}

module.exports = { copy, verify, listDocs, main };
if (require.main === module) main(process.argv.slice(2), process.env).then((c) => process.exit(c)).catch((e) => { console.error('::error::' + e.message); process.exit(1); });
