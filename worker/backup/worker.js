// taloric-backup: 폴더 편집에서 덮어쓰기 직전의 옛 파일을 사람별로 30일 동안 맡아 두는 Worker (Cloudflare R2).
// 바인딩: BUCKET (R2). 변수(선택): ALLOW_ORIGINS (허용할 주소, 쉼표로 구분. Taloric 이 올라가는 주소를 넣는다), KEEP_DAYS(30), MAX_ITEMS(300), MAX_TOTAL_MB(100)
// 로그인한 사람(Supabase 토큰)만 쓸 수 있고, 자기 것만 보고 지울 수 있다. 키는 u/<사용자 id>/<번호> 로 서버가 만든다.
const SB_URL = 'https://kebsbuvuutilitwlvxzv.supabase.co';
const SB_KEY = 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf';   // 공개 키라서 코드에 있어도 된다 (사이트 코드에도 있다)
const MAX_BYTES = 1048576, ID_RE = /^[0-9a-z]{6,12}-[0-9a-z]{6,12}$/, UID_RE = /^[0-9a-fA-F-]{20,40}$/;
const DEFAULT_ORIGINS = ['https://frenchfries777.com', 'https://www.frenchfries777.com', 'https://taloric.frenchfries777.com', 'https://tlrc.frenchfries777.com', 'https://frenchfries777mc.github.io'];

const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : d; };
const tokens = new Map();   // 토큰 → {uid, exp} (5분)
const hits = new Map();     // uid → 최근 올린 시각들

export function originOk(origin, env) {
  if (!origin) return false;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  const list = (env && env.ALLOW_ORIGINS ? String(env.ALLOW_ORIGINS).split(',').map((s) => s.trim()) : []).concat(DEFAULT_ORIGINS);
  return list.indexOf(origin) >= 0;
}
const cors = (req) => ({ 'access-control-allow-origin': req.headers.get('origin') || '', vary: 'origin', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type,authorization', 'cache-control': 'no-store' });
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { ...cors(req), 'content-type': 'application/json' } });

async function whoIs(req) {
  const h = req.headers.get('authorization') || '', m = /^Bearer\s+(\S+)$/.exec(h);
  if (!m) return null;
  const t = m[1], c = tokens.get(t);
  if (c && c.exp > Date.now()) return c.uid;
  const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, authorization: 'Bearer ' + t } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  if (!u || typeof u.id !== 'string' || !UID_RE.test(u.id)) return null;
  if (tokens.size > 500) tokens.clear();
  tokens.set(t, { uid: u.id, exp: Date.now() + 5 * 60 * 1000 });
  return u.id;
}

// 만료된 것과 한도를 넘는 가장 오래된 것을 지운다
async function prune(env, uid, now) {
  const keep = num(env.KEEP_DAYS, 30) * 864e5, maxItems = num(env.MAX_ITEMS, 300), maxTotal = num(env.MAX_TOTAL_MB, 100) * 1048576;
  const prefix = 'u/' + uid + '/';
  let items = [], cursor;
  do {
    const r = await env.BUCKET.list({ prefix, cursor, limit: 1000, include: ['customMetadata'] });
    items = items.concat(r.objects.map((o) => ({ key: o.key, t: Number((o.customMetadata || {}).t) || o.uploaded.getTime(), size: o.size })));
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  items.sort((a, b) => b.t - a.t);
  const drop = [];
  let total = 0, n = 0;
  for (const it of items) {
    n++; total += it.size;
    if (now - it.t > keep || n > maxItems || total > maxTotal) drop.push(it.key);
  }
  for (let i = 0; i < drop.length; i += 100) await env.BUCKET.delete(drop.slice(i, i + 100));
  return items.filter((it) => drop.indexOf(it.key) < 0);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: originOk(origin, env) ? 204 : 403, headers: cors(req) });
    if (!originOk(origin, env)) return new Response(JSON.stringify({ error: 'origin' }), { status: 403, headers: { 'content-type': 'application/json' } });
    if (!env.BUCKET) return reply(req, { error: 'bucket' }, 503);
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '');
    const m = /^\/v1\/backups(?:\/([^/]+))?$/.exec(path);
    if (!m) return reply(req, { error: 'not found' }, 404);
    const id = m[1] ? decodeURIComponent(m[1]) : '';
    let uid;
    try { uid = await whoIs(req); } catch (e) { return reply(req, { error: 'auth' }, 502); }
    if (!uid) return reply(req, { error: 'login' }, 401);
    const now = Date.now();

    if (req.method === 'POST' && !id) {
      const recent = (hits.get(uid) || []).filter((t) => now - t < 60000);
      if (recent.length >= 60) return reply(req, { error: 'rate' }, 429);
      recent.push(now); hits.set(uid, recent); if (hits.size > 500) hits.clear();
      if (parseInt(req.headers.get('content-length') || '0', 10) > MAX_BYTES * 2 + 2000) return reply(req, { error: 'big' }, 413);
      let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
      if (!b || typeof b.content !== 'string' || typeof b.folder !== 'string' || typeof b.path !== 'string' || b.folder.length > 100 || b.path.length > 200 || /[\u0000-\u001f]/.test(b.folder + b.path)) return reply(req, { error: 'bad' }, 400);
      const bytes = new TextEncoder().encode(b.content).length;
      if (bytes > MAX_BYTES) return reply(req, { error: 'big' }, 413);
      const nid = now.toString(36) + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
      await env.BUCKET.put('u/' + uid + '/' + nid, JSON.stringify({ folder: b.folder, path: b.path, content: b.content, bom: !!b.bom, t: now }),
        { customMetadata: { folder: b.folder, path: b.path, t: String(now) }, httpMetadata: { contentType: 'application/json' } });
      try { await prune(env, uid, now); } catch (e) { /* 정리는 다음에 */ }
      return reply(req, { id: nid });
    }

    if (req.method === 'GET' && !id) {
      const rows = [];
      let cursor;
      do {
        const r = await env.BUCKET.list({ prefix: 'u/' + uid + '/', cursor, limit: 1000, include: ['customMetadata'] });
        r.objects.forEach((o) => { const md = o.customMetadata || {}, t = Number(md.t) || o.uploaded.getTime(); if (now - t <= num(env.KEEP_DAYS, 30) * 864e5) rows.push({ id: o.key.slice(('u/' + uid + '/').length), folder: md.folder || '', path: md.path || '', t, size: o.size }); });
        cursor = r.truncated ? r.cursor : undefined;
      } while (cursor);
      rows.sort((a, b) => b.t - a.t);
      return reply(req, { items: rows.slice(0, 100) });
    }

    if (req.method === 'GET' && id) {
      if (!ID_RE.test(id)) return reply(req, { error: 'bad' }, 400);
      const o = await env.BUCKET.get('u/' + uid + '/' + id);
      if (!o) return reply(req, { error: 'gone' }, 404);
      let j; try { j = JSON.parse(await o.text()); } catch (e) { return reply(req, { error: 'bad' }, 500); }
      if (now - j.t > num(env.KEEP_DAYS, 30) * 864e5) return reply(req, { error: 'gone' }, 404);
      return reply(req, { content: j.content, bom: !!j.bom, folder: j.folder, path: j.path, t: j.t });
    }

    if (req.method === 'DELETE' && id) {
      if (!ID_RE.test(id)) return reply(req, { error: 'bad' }, 400);
      await env.BUCKET.delete('u/' + uid + '/' + id);
      return reply(req, { ok: 1 });
    }

    if (req.method === 'DELETE' && !id) {
      let n = 0, cursor;
      do {
        const r = await env.BUCKET.list({ prefix: 'u/' + uid + '/', cursor, limit: 1000 });
        const keys = r.objects.map((o) => o.key);
        for (let i = 0; i < keys.length; i += 100) await env.BUCKET.delete(keys.slice(i, i + 100));
        n += keys.length; cursor = r.truncated ? r.cursor : undefined;
      } while (cursor);
      return reply(req, { ok: 1, n });
    }
    return reply(req, { error: 'method' }, 405);
  }
};
