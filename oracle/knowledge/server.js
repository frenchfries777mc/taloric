// Oracle 서고 검색 서버. 읽기 전용 /match 하나와 /health 만 연다. 127.0.0.1 에서만 듣고, 밖으로는 터널·프록시가 연다.
// 실행: ORACLE_TOKEN=... PGURL=postgres://... node server.js
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';

const TOKEN = process.env.ORACLE_TOKEN || '';
const WRITE_TOKEN = process.env.ORACLE_WRITE_TOKEN || '';   // 넣기 전용 비밀 값(읽기용과 다르다). 없으면 /w/* 는 닫혀 있다.
const PORT = Number(process.env.PORT || 8791);
if (TOKEN.length < 32) { console.error('ORACLE_TOKEN 이 32자 이상이어야 해요'); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.PGURL, max: 4, statement_timeout: 4000 });
const wpool = new pg.Pool({ connectionString: process.env.PGURL, max: 4, statement_timeout: 30000 });

export const tokenOk = (header, token = TOKEN) => {
  const m = /^Bearer (.+)$/.exec(header || '');
  if (!m) return false;
  const a = crypto.createHash('sha256').update(m[1]).digest(), b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
};
export const parseVec = (s) => {
  if (typeof s !== 'string' || s.length > 8000 || !/^\[[-0-9.,eE+ ]+\]$/.test(s)) return null;
  const v = s.slice(1, -1).split(',').map(Number);
  return v.length === 256 && v.every(Number.isFinite) ? '[' + v.join(',') + ']' : null;
};

// 분당 120번(토큰이 맞아도). Worker 한 곳에서만 부르는 용도라 넉넉하다.
let win = Date.now(), cnt = 0;
const limited = () => { const t = Date.now(); if (t - win > 60000) { win = t; cnt = 0; } return ++cnt > 120; };

// 넣기용 길(GitHub Actions 가 쓴다). WRITE_TOKEN 이 설정돼 있고 맞아야 열린다.
async function write(req, res, send) {
  if (WRITE_TOKEN.length < 32 || !tokenOk(req.headers.authorization, WRITE_TOKEN)) return send(401, { error: 'auth' });
  let body = '';
  for await (const c of req) { body += c; if (body.length > 6e6) return send(413, { error: 'big' }); }
  let j; try { j = JSON.parse(body || '{}'); } catch (e) { return send(400, { error: 'json' }); }
  const strs = (a) => Array.isArray(a) && a.length <= 500 && a.every((x) => typeof x === 'string' && x.length < 400);
  try {
    if (req.url === '/w/size') return send(200, Number((await wpool.query('select pg_database_size(current_database()) n')).rows[0].n));
    // 디스크 여유(데이터 폴더가 있는 곳)와 DB 크기. 대량 넣기 한도를 정할 때 쓴다.
    if (req.url === '/w/disk') {
      let st; for (const p of [process.env.PGDATA_PATH, '/var/lib/postgresql', '/']) { if (!p) continue; try { st = fs.statfsSync(p); break; } catch (e) { /* 다음 경로 */ } }
      if (!st) return send(500, { error: 'disk' });
      return send(200, { total: Number(st.blocks) * Number(st.bsize), free: Number(st.bavail) * Number(st.bsize), db: Number((await wpool.query('select pg_database_size(current_database()) n')).rows[0].n) });
    }
    // 한 분류의 제목 목록(대량 수집에서 이미 있는 글을 거를 때)
    // 백업용: 글을 id 순으로 조각까지 묶어 내보낸다(after 보다 큰 id 부터, 한 번에 최대 200글)
    if (req.url === '/w/export') {
      const after = typeof j.after === 'string' ? j.after.slice(0, 400) : '', lim = Math.min(Math.max(parseInt(j.limit, 10) || 100, 1), 200);
      const d = (await wpool.query('select id, title, url, category, lang, license, content_hash from kb_docs where id > $1 order by id limit $2', [after, lim])).rows;
      const ch = d.length ? (await wpool.query('select doc_id, idx, heading, text, embedding256::text as embedding from kb_chunks where doc_id = any($1) order by doc_id, idx', [d.map((x) => x.id)])).rows : [];
      const by = new Map(); ch.forEach((c) => { if (!by.has(c.doc_id)) by.set(c.doc_id, []); by.get(c.doc_id).push({ idx: c.idx, heading: c.heading, text: c.text, embedding: c.embedding }); });
      return send(200, { docs: d.map((x) => ({ ...x, chunks: by.get(x.id) || [] })), next: d.length === lim ? d[d.length - 1].id : null });
    }
    if (req.url === '/w/titles') {
      if (typeof j.category !== 'string') return send(400, { error: 'category' });
      return send(200, (await wpool.query('select title from kb_docs where category = $1', [j.category])).rows.map((r) => r.title));
    }
    if (req.url === '/w/ids') {
      if (typeof j.category !== 'string') return send(400, { error: 'category' });
      return send(200, (await wpool.query('select id from kb_docs where category = $1', [j.category])).rows.map((r) => r.id));
    }
    if (req.url === '/w/hashes') {
      if (j.categories != null && !strs(j.categories)) return send(400, { error: 'categories' });
      const r = await wpool.query('select id, content_hash from kb_docs where $1::text[] is null or category = any($1)', [j.categories]);
      return send(200, Object.fromEntries(r.rows.map((x) => [x.id, x.content_hash])));
    }
    if (req.url === '/w/delete') {
      if (!strs(j.ids)) return send(400, { error: 'ids' });
      return send(200, (await wpool.query('delete from kb_docs where id = any($1)', [j.ids])).rowCount);
    }
    if (req.url === '/w/upsert') {
      const d = j.doc, ch = j.chunks;
      if (!d || typeof d.id !== 'string' || typeof d.title !== 'string' || typeof d.category !== 'string' || typeof d.content_hash !== 'string' || !Array.isArray(ch) || !ch.length || ch.length > 400) return send(400, { error: 'doc' });
      if (!ch.every((c) => c && typeof c.text === 'string' && Number.isInteger(c.idx) && parseVec(c.embedding))) return send(400, { error: 'chunk' });
      await wpool.query('select kb_upsert_doc($1::jsonb, $2::jsonb)', [JSON.stringify(d), JSON.stringify(ch)]);
      return send(200, { ok: true });
    }
    // 옮긴 뒤 맞춰 보는 길: 분류별 글·조각 수, 그리고 /match 와 같은 검색(분당 한도 없이, 넣기 비밀 값으로만)
    if (req.url === '/w/count') {
      if (j.categories != null && !strs(j.categories)) return send(400, { error: 'categories' });
      const r = await wpool.query('select d.category, count(distinct d.id)::int docs, count(c.id)::int chunks from kb_docs d left join kb_chunks c on c.doc_id = d.id where $1::text[] is null or d.category = any($1) group by 1', [j.categories]);
      return send(200, Object.fromEntries(r.rows.map((x) => [x.category, { docs: x.docs, chunks: x.chunks }])));
    }
    if (req.url === '/w/titles') {
      if (typeof j.category !== 'string') return send(400, { error: 'category' });
      return send(200, (await wpool.query('select title from kb_docs where category = $1', [j.category])).rows.map((r) => r.title));
    }
    if (req.url === '/w/chunkcounts') {
      if (j.categories != null && !strs(j.categories)) return send(400, { error: 'categories' });
      const r = await wpool.query('select d.id, count(c.id)::int n from kb_docs d left join kb_chunks c on c.doc_id = d.id where $1::text[] is null or d.category = any($1) group by d.id', [j.categories]);
      return send(200, Object.fromEntries(r.rows.map((x) => [x.id, x.n])));
    }
    if (req.url === '/w/match') {
      const vec = parseVec(j.query_embedding);
      if (!vec) return send(400, { error: 'vec' });
      const n = Math.min(Math.max(parseInt(j.match_count, 10) || 8, 1), 50);
      const r = await wpool.query('select * from kb_match256($1::vector, $2)', [vec, n]);
      return send(200, r.rows.map((x) => ({ ...x, chunk_id: Number(x.chunk_id) })));
    }
    return send(404, { error: 'no' });
  } catch (e) { return send(500, { error: 'db' }); }
}

export const server = http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
  if (req.method === 'POST' && req.url.startsWith('/w/')) return write(req, res, send);
  if (req.method !== 'POST' || req.url !== '/match') return send(404, { error: 'no' });
  if (!tokenOk(req.headers.authorization)) return send(401, { error: 'auth' });
  if (limited()) return send(429, { error: 'rate' });
  let body = '';
  for await (const c of req) { body += c; if (body.length > 12000) return send(413, { error: 'big' }); }
  let j; try { j = JSON.parse(body); } catch (e) { return send(400, { error: 'json' }); }
  const vec = parseVec(j && j.query_embedding);
  if (!vec) return send(400, { error: 'vec' });
  const n = Math.min(Math.max(parseInt(j.match_count, 10) || 8, 1), 50);
  try {
    const r = await pool.query('select * from kb_match256($1::vector, $2)', [vec, n]);
    send(200, r.rows.map((x) => ({ ...x, chunk_id: Number(x.chunk_id) })));
  } catch (e) { send(500, { error: 'db' }); }
});

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) server.listen(PORT, '127.0.0.1', () => console.log('oracle kb on 127.0.0.1:' + PORT));
