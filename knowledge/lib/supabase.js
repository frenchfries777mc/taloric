// Supabase REST(PostgREST) 호출. 서비스 키는 환경변수로만 받고 로그에 남기지 않는다.
'use strict';

function client(o) {
  const f = o.fetch || fetch, base = String(o.url).replace(/\/+$/, '');
  const headers = { apikey: o.key, authorization: 'Bearer ' + o.key, 'content-type': 'application/json' };
  async function call(path, init) {
    const r = await f(base + '/rest/v1/' + path, { ...init, headers: { ...headers, ...((init && init.headers) || {}) } });
    const body = await r.text();
    if (!r.ok) throw new Error('Supabase ' + (init && init.method || 'GET') + ' ' + path.split('?')[0] + ' → HTTP ' + r.status + ' ' + body.slice(0, 300));
    return body ? JSON.parse(body) : null;
  }
  return {
    // { id → content_hash }
    async listHashes() {
      const m = new Map();
      for (let from = 0; ; from += 1000) {
        const rows = await call('kb_docs?select=id,content_hash&order=id&limit=1000&offset=' + from, { method: 'GET' });
        rows.forEach((r) => m.set(r.id, r.content_hash));
        if (rows.length < 1000) break;
      }
      return m;
    },
    upsertDoc(doc, chunks) {
      const d = { id: doc.id, category: doc.category, title: doc.title, url: doc.url, lang: doc.lang, visibility: doc.visibility, topic: doc.topic, content_hash: doc.content_hash, updated: doc.updated };
      return call('rpc/kb_upsert_doc', { method: 'POST', body: JSON.stringify({ p_doc: d, p_chunks: chunks }) });
    },
    async deleteDocs(ids) {
      let n = 0;
      for (let i = 0; i < ids.length; i += 100) n += Number(await call('rpc/kb_delete_docs', { method: 'POST', body: JSON.stringify({ p_ids: ids.slice(i, i + 100) }) })) || 0;
      return n;
    },
    recordRun(source, summary) {
      return call('kb_sync_runs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ source, summary }) });
    }
  };
}

module.exports = { client };
