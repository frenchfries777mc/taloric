// 지우기로 한 게임 저장 기록(beaconfall_saves_hist)의 행을 Supabase 파일 저장소(비공개 칸 save-backup)에 먼저 백업한다. DB 는 바꾸지 않는다.
//   node knowledge/hist-backup.js backup  --ids 38,28,10      (행을 통째로 gzip JSON 으로 올리고, 다시 받아 지문·행 수·크기를 확인)
//   node knowledge/hist-backup.js restore --file <이름> [--dry-run]   (백업의 행을 같은 id 로 다시 넣는다. 이미 있는 id 는 건너뛴다)
// 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY
'use strict';
const zlib = require('zlib');
const crypto = require('crypto');
const { storage } = require('./oracle-backup');

const BUCKET = 'save-backup';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function rest(env, f) {
  f = f || fetch; const base = String(env.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/', h = { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY };
  return async (path, init) => {
    const r = await f(base + path, { ...(init || {}), headers: { ...h, ...((init && init.headers) || {}) } });
    const t = await r.text();
    if (!r.ok) throw new Error('Supabase ' + path.split('?')[0] + ' → HTTP ' + r.status + ' ' + t.slice(0, 200));
    return t ? JSON.parse(t) : null;
  };
}

// deps: { fetchRows(ids), put(name, buf), get(name), now() }
async function backup(deps, ids) {
  const rows = await deps.fetchRows(ids);
  if (rows.length !== ids.length) throw new Error('찾은 행 ' + rows.length + '개가 요청한 ' + ids.length + '개와 달라요');
  const body = Buffer.from(JSON.stringify({ table: 'beaconfall_saves_hist', ids, rows }));
  const gz = zlib.gzipSync(body, { level: 9 });
  const name = 'beaconfall_saves_hist-' + deps.now() + '.json.gz';
  await deps.put(name, gz, 'application/gzip');
  const back = await deps.get(name);
  if (sha(back) !== sha(gz)) throw new Error('올린 파일이 달라요');
  const j = JSON.parse(zlib.gunzipSync(back).toString());
  const sum = (rs) => rs.reduce((a, r) => a + (r.bytes || 0), 0);
  if (j.rows.length !== rows.length || sum(j.rows) !== sum(rows) || JSON.stringify(j.rows) !== JSON.stringify(rows)) throw new Error('받아 온 내용이 원본과 달라요');
  return { name, rows: rows.length, bytesField: sum(rows), jsonBytes: body.length, gzBytes: gz.length, sha256: sha(gz) };
}

async function restore(deps, name, opt) {
  const j = JSON.parse(zlib.gunzipSync(await deps.get(name)).toString());
  const have = new Set((await deps.existingIds(j.rows.map((r) => r.id))).map((r) => r.id));
  const todo = j.rows.filter((r) => !have.has(r.id));
  if (!opt.dryRun) for (const r of todo) await deps.insertRow(r);
  return { name, inFile: j.rows.length, alreadyThere: have.size, restored: opt.dryRun ? 0 : todo.length, wouldRestore: todo.length, dryRun: !!opt.dryRun };
}

async function main(argv, env) {
  for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY']) if (!env[k]) throw new Error(k + ' 가 없어요');
  const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const get = rest(env);
  const st = storage(env, undefined, BUCKET); await st.ensureBucket();
  const idList = (v) => String(v || '').split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0);
  const deps = {
    put: st.put, get: st.get, now: () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19),
    fetchRows: (ids) => get('beaconfall_saves_hist?select=*&id=in.(' + ids.join(',') + ')&order=id'),
    existingIds: (ids) => get('beaconfall_saves_hist?select=id&id=in.(' + ids.join(',') + ')'),
    insertRow: (r) => get('beaconfall_saves_hist', { method: 'POST', headers: { 'content-type': 'application/json', prefer: 'return=minimal' }, body: JSON.stringify(r) })
  };
  if (argv[0] === 'backup') { const ids = idList(arg('--ids', '')); if (!ids.length) throw new Error('--ids 가 필요해요'); console.log(JSON.stringify(await backup(deps, ids), null, 1)); return 0; }
  if (argv[0] === 'restore') { console.log(JSON.stringify(await restore(deps, arg('--file', ''), { dryRun: argv.includes('--dry-run') }), null, 1)); return 0; }
  throw new Error('backup 또는 restore 를 쓰세요');
}
module.exports = { backup, restore, main };
if (require.main === module) main(process.argv.slice(2), process.env).then((c) => process.exit(c)).catch((e) => { console.error('::error::' + String(e.message).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
