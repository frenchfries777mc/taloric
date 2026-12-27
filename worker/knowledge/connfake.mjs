// 연결 시험용 가짜 서버(시험 파일이 함께 쓴다). 가짜 Supabase REST(연결·계획·기록 표)와 로그인을 만들고, 서비스별 가짜 API 는 시험이 넘긴 함수로 처리한다.
import w from './worker.js';
export const uid = '11111111-2222-3333-4444-555555555555';
export const db = { taloric_connections: [], taloric_plans: [], taloric_conn_log: [], notepia_notes: [], notepia_members: [], notepia_updates: [] };
export const env = { SUPABASE_URL: 'https://kebsbuvuutilitwlvxzv.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY' };
export const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json' } });
let planSeq = 0;
const matchRow = (row, q) => { for (const [k, v] of q) { if (['select', 'limit', 'order', 'on_conflict'].includes(k)) continue; if (v === 'is.null') { if (row[k] != null) return false; continue; } const inn = /^in\.\((.*)\)$/.exec(v); if (inn) { if (!inn[1].split(',').includes(String(row[k]))) return false; continue; } const m = /^(eq|gte|gt)\.(.*)$/.exec(v); if (!m) continue; const val = String(row[k]); if (m[1] === 'eq' && val !== m[2]) return false; if (m[1] === 'gte' && !(val >= m[2])) return false; if (m[1] === 'gt' && !(Number(val) > Number(m[2]))) return false; } return true; };
export function install(service) {   // service(url, init, body, headers) → Response | null
  globalThis.fetch = async (url, init) => {
    url = String(url); const method = (init && init.method) || 'GET', h = (init && init.headers) || {};
    let body = null; try { body = init && init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch (e) { body = null; }   // 글 본문(폼 등)은 body 가 null 이고 init.body 로 읽는다
    if (url.includes('/auth/v1/user')) return json({ id: uid });
    const base = env.SUPABASE_URL + '/rest/v1/';
    if (url.startsWith(base)) {
      const path = url.slice(base.length), [tbl, qs] = path.split('?'), q = [...new URLSearchParams(qs || '').entries()], rows = db[tbl];
      if (tbl.startsWith('rpc/')) { const rr = service ? await service(url, init, body, h, method) : null; return rr || json({ message: 'no rpc ' + tbl }, 404); }   // 서비스 키로 부르는 DB 함수
      if (!rows) return json({ message: 'no table ' + tbl }, 404);
      const rep = /return=representation/.test(h.prefer || '');
      if (method === 'GET') return json(rows.filter((r) => matchRow(r, q)));
      if (method === 'POST') {
        let row = { ...body };
        if (tbl === 'taloric_plans') row = { id: '00000000-0000-4000-8000-' + String(++planSeq).padStart(12, '0'), status: 'new', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 1800000).toISOString(), ...row };
        if (tbl === 'taloric_conn_log') row.created_at = new Date().toISOString();
        if (tbl === 'taloric_push_subs') row = { id: 'sub-' + (++planSeq), created_at: new Date().toISOString(), fail_count: 0, ...row };
        if (/merge-duplicates/.test(h.prefer || '') && tbl === 'taloric_connections') { const i = rows.findIndex((r) => r.user_id === row.user_id && r.service === row.service); if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push(row); } else rows.push(row);
        return rep ? json([row], 201) : new Response(null, { status: 201 });
      }
      if (method === 'PATCH') { const hit = rows.filter((r) => matchRow(r, q)); hit.forEach((r) => Object.assign(r, body)); return rep ? json(hit) : new Response(null, { status: 204 }); }
      if (method === 'DELETE') { for (let i = rows.length - 1; i >= 0; i--) if (matchRow(rows[i], q)) rows.splice(i, 1); return new Response(null, { status: 204 }); }
    }
    const r = service ? await service(url, init, body, h, method) : null;
    return r || json({}, 404);
  };
}
let ipn = 0;
export const call = async (path, body, token = 'tok-' + 'x'.repeat(30)) => {
  const r = await w.fetch(new Request('https://w.test' + path, { method: 'POST', headers: { 'cf-connecting-ip': '8.8.8.' + (ipn++ % 250), 'content-type': 'application/json', origin: 'https://taloric.frenchfries777.com', authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) }), env, { waitUntil() {} });
  return { s: r.status, j: await r.json().catch(() => null) };
};
