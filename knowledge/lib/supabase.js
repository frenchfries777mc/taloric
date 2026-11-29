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
    // 256차원 벡터가 아직 없는 조각 (한 번에 limit 개, id 순)
    pendingChunks256(limit) {
      return call('kb_chunks?select=id,doc_id,heading,text&embedding256=is.null&order=id&limit=' + (limit || 500), { method: 'GET' });
    },
    async docTitles(ids) {
      const m = new Map();
      for (let i = 0; i < ids.length; i += 50) {
        const q = ids.slice(i, i + 50).map((x) => '"' + String(x).replace(/"/g, '\\"') + '"').join(',');
        (await call('kb_docs?select=id,title&id=in.(' + encodeURIComponent(q) + ')', { method: 'GET' })).forEach((r) => m.set(r.id, r.title));
      }
      return m;
    },
    async countChunks256() {
      const r = await f(base + '/rest/v1/kb_chunks?select=id&embedding256=is.null', { method: 'HEAD', headers: { ...headers, prefer: 'count=exact' } });
      const m = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
      if (!r.ok || !m) throw new Error('조각 수를 못 셌어요 HTTP ' + r.status);
      return Number(m[1]);
    },
    setEmbeddings256(rows) {
      return call('rpc/kb_set_embeddings256', { method: 'POST', body: JSON.stringify({ p: rows }) });
    },
    recordRun(source, summary) {
      return call('kb_sync_runs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ source, summary }) });
    }
  };
}

module.exports = { client };
