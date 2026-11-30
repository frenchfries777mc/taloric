// Oracle 서고 검색 서버. 읽기 전용 /match 하나와 /health 만 연다. 127.0.0.1 에서만 듣고, 밖으로는 터널·프록시가 연다.
// 실행: ORACLE_TOKEN=... PGURL=postgres://... node server.js
import http from 'node:http';
import crypto from 'node:crypto';
import pg from 'pg';

const TOKEN = process.env.ORACLE_TOKEN || '';
const PORT = Number(process.env.PORT || 8787);
if (TOKEN.length < 32) { console.error('ORACLE_TOKEN 이 32자 이상이어야 해요'); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.PGURL, max: 4, statement_timeout: 4000 });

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

export const server = http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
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
