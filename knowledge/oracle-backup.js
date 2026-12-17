// Oracle 서고 백업과 복원. 백업은 Oracle 의 모든 글을 조각·벡터까지 내보내 gzip 으로 묶어 Supabase 파일 저장소(비공개 칸 oracle-backup)에 올린다.
//   node knowledge/oracle-backup.js backup                (날짜별 폴더에 올리고, 가장 최근 2벌만 남긴다)
//   node knowledge/oracle-backup.js restore --date 2026-12-20 [--dry-run]   (그 날짜 백업을 Oracle 에 다시 넣는다)
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, ORACLE_URL, ORACLE_WRITE_TOKEN
// 파일 하나는 Supabase 무료 한도(50MB) 안에 들도록 49MB 를 넘으면 반으로 나눠 올린다.
'use strict';
const zlib = require('zlib');
const crypto = require('crypto');

const BUCKET = 'oracle-backup', MAX_TOTAL = 450 * 1048576, MAX_GZ = 49 * 1048576, RAW_CAP = 64 * 1048576, KEEP = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, n = 4) { let e; for (let i = 0; i < n; i++) { try { return await fn(); } catch (x) { e = x; await sleep(500 * (i + 1) * (i + 1)); } } throw e; }

// lines(문자열 배열)를 gzip 조각들로 묶는다. 49MB 를 넘으면 반으로 나눈다.
function pack(lines) {
  const gz = zlib.gzipSync(Buffer.from(lines.join('\n') + '\n'), { level: 6 });
  if (gz.length <= MAX_GZ || lines.length < 2) return [gz];
  const h = lines.length >> 1;
  return pack(lines.slice(0, h)).concat(pack(lines.slice(h)));
}

// deps: { exportPage(after)→{docs,next}, put(name, buf), list()→[이름], remove(names), get(name)→buf, log }
async function backup(deps, date) {
  const man = { date, parts: [], docs: 0, chunks: 0 };
  let after = '', lines = [], raw = 0;
  const flush = async () => {
    if (!lines.length) return;
    for (const gz of pack(lines)) {
      const name = date + '/part-' + String(man.parts.length + 1).padStart(3, '0') + '.jsonl.gz';
      if (man.parts.reduce((a, x) => a + x.bytes, 0) + gz.length > (deps.maxTotal || MAX_TOTAL)) { await deps.remove(man.parts.map((x) => x.name)); throw new Error('백업이 한도(' + Math.round((deps.maxTotal || MAX_TOTAL) / 1048576) + 'MB)를 넘어서 올린 조각을 지우고 멈췄어요. 무료 파일 저장소(1GB)를 지키려는 안전장치예요'); }
      await retry(() => deps.put(name, gz, 'application/gzip'));
      man.parts.push({ name, bytes: gz.length, sha256: crypto.createHash('sha256').update(gz).digest('hex') });
    }
    lines = []; raw = 0;
  };
  for (;;) {
    const pg = await retry(() => deps.exportPage(after));
    for (const d of pg.docs) {
      if (!d.chunks.length) continue;
      const line = JSON.stringify(d);
      lines.push(line); raw += line.length; man.docs++; man.chunks += d.chunks.length;
    }
    if (raw >= RAW_CAP) { await flush(); deps.log('올림 ' + man.docs + '글'); }
    if (!pg.next) break;
    after = pg.next;
  }
  await flush();
  if (!man.docs) throw new Error('내보낼 글이 없어요(백업을 만들지 않았어요)');
  await retry(() => deps.put(date + '/manifest.json', Buffer.from(JSON.stringify(man, null, 1)), 'application/json'));
  // 맞춰 보기: 올린 파일을 다시 받아 지문이 같고 글 수가 맞는지
  let n = 0;
  for (const p of man.parts) {
    const buf = await retry(() => deps.get(p.name));
    if (crypto.createHash('sha256').update(buf).digest('hex') !== p.sha256) throw new Error('올린 파일이 달라요: ' + p.name);
    n += zlib.gunzipSync(buf).toString().split('\n').filter(Boolean).length;
  }
  if (n !== man.docs) throw new Error('올린 글 수가 달라요: ' + n + ' ≠ ' + man.docs);
  // 가장 최근 KEEP 벌만 남긴다(날짜 폴더 이름순)
  const dates = [...new Set((await deps.list()).map((x) => x.split('/')[0]))].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
  const old = dates.slice(0, Math.max(0, dates.length - KEEP));
  if (old.length) { const names = (await deps.list()).filter((x) => old.includes(x.split('/')[0])); await deps.remove(names); man.pruned = old; }
  return man;
}

async function restore(deps, date, opt) {
  const man = JSON.parse((await deps.get(date + '/manifest.json')).toString());
  const s = { date, docs: 0, chunks: 0, dryRun: !!opt.dryRun, parts: man.parts.length, errors: [] };
  for (const p of man.parts) {
    const buf = await retry(() => deps.get(p.name));
    if (crypto.createHash('sha256').update(buf).digest('hex') !== p.sha256) throw new Error('받은 파일 지문이 달라요: ' + p.name);
    for (const line of zlib.gunzipSync(buf).toString().split('\n')) {
      if (!line) continue;
      const d = JSON.parse(line); s.docs++; s.chunks += d.chunks.length;
      if (opt.dryRun) continue;
      const { chunks, ...doc } = d;
      try { await retry(() => deps.upsertDoc(doc, chunks.map((c) => ({ idx: c.idx, heading: c.heading, text: c.text, embedding256: c.embedding })))); }
      catch (e) { s.errors.push(d.id + ': ' + String(e.message).slice(0, 120)); if (s.errors.length > 50) throw new Error('오류가 50개를 넘었어요'); }
    }
    deps.log('처리 ' + s.docs + '글');
  }
  if (s.docs !== man.docs || s.chunks !== man.chunks) throw new Error('글/조각 수가 manifest 와 달라요');
  return s;
}

function storage(env, f, bucket) {
  f = f || fetch; const BK = bucket || BUCKET; const base = String(env.SUPABASE_URL).replace(/\/+$/, '') + '/storage/v1', h = { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY };
  const must = async (r, what) => { if (!r.ok) throw new Error('Storage ' + what + ' → HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200)); return r; };
  return {
    async ensureBucket() {
      const r = await f(base + '/bucket', { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ id: BK, name: BK, public: false }) });
      if (!r.ok && !/already exists|Duplicate/i.test(await r.text())) throw new Error('Storage 칸 만들기 → HTTP ' + r.status);
    },
    async put(name, buf, type) { await must(await f(base + '/object/' + BK + '/' + name, { method: 'POST', headers: { ...h, 'content-type': type, 'x-upsert': 'true' }, body: buf }), 'put ' + name); },
    async get(name) { return Buffer.from(await (await must(await f(base + '/object/' + BK + '/' + name, { headers: h }), 'get ' + name)).arrayBuffer()); },
    async list() {
      const out = [];
      const top = await (await must(await f(base + '/object/list/' + BK, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 100 }) }), 'list')).json();
      for (const t of top) { if (t.id) { out.push(t.name); continue; } const sub = await (await must(await f(base + '/object/list/' + BK, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: t.name, limit: 1000 }) }), 'list')).json(); sub.forEach((x) => out.push(t.name + '/' + x.name)); }
      return out;
    },
    async remove(names) { for (let i = 0; i < names.length; i += 50) await must(await f(base + '/object/' + BK, { method: 'DELETE', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: names.slice(i, i + 50) }) }), 'delete'); }
  };
}

async function main(argv, env) {
  for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'ORACLE_URL', 'ORACLE_WRITE_TOKEN']) if (!env[k]) throw new Error(k + ' 가 없어요');
  const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const st = storage(env); await st.ensureBucket();
  const oracle = require('./lib/oracle').client({ url: env.ORACLE_URL, token: env.ORACLE_WRITE_TOKEN });
  const post = (path, body) => retry(async () => { const r = await fetch(String(env.ORACLE_URL).replace(/\/+$/, '') + path, { method: 'POST', headers: { authorization: 'Bearer ' + env.ORACLE_WRITE_TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error('Oracle ' + path + ' → HTTP ' + r.status); return r.json(); });
  const deps = { ...st, log: console.log, upsertDoc: (d, c) => oracle.upsertDoc(d, c), exportPage: (after) => post('/w/export', { after, limit: 100 }) };
  if (argv[0] === 'backup') {
    const date = new Date().toISOString().slice(0, 10);
    const m = await backup(deps, date);
    const counts = await post('/w/count', {}), tot = Object.values(counts).reduce((a, x) => ({ docs: a.docs + x.docs, chunks: a.chunks + x.chunks }), { docs: 0, chunks: 0 });
    console.log(JSON.stringify({ ...m, oracleNow: tot }, null, 1));
    return tot.docs - m.docs > 50 ? 1 : 0;   // 백업하는 사이 늘어난 글은 허용(50 이하)
  }
  if (argv[0] === 'restore') {
    const date = arg('--date', ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date YYYY-MM-DD 가 필요해요');
    const s = await restore(deps, date, { dryRun: argv.includes('--dry-run') });
    console.log(JSON.stringify(s, null, 1)); return s.errors.length ? 1 : 0;
  }
  if (argv[0] === 'purge') {   // 그 날짜 폴더의 백업 파일만 지운다(oracle-backup 칸 안에서만)
    const date = arg('--date', ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date YYYY-MM-DD 가 필요해요');
    const names = (await st.list()).filter((x) => x.startsWith(date + '/'));
    await st.remove(names);
    const left = (await st.list()).filter((x) => x.startsWith(date + '/')).length;
    console.log(JSON.stringify({ removed: names.length, left }, null, 1)); return left ? 1 : 0;
  }
  throw new Error('backup, restore, purge 중 하나를 쓰세요');
}
module.exports = { pack, backup, restore, storage, main };
if (require.main === module) main(process.argv.slice(2), process.env).then((c) => process.exit(c)).catch((e) => { console.error('::error::' + String(e.message).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
