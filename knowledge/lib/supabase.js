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
    // categories 를 주면 그 분류만(허브 동기화는 허브 분류만 봐야 위키백과 글을 "사라진 글"로 착각해 지우지 않는다)
    async listHashes(categories) {
      const m = new Map();
      const filter = categories && categories.length ? '&category=in.(' + categories.map(encodeURIComponent).join(',') + ')' : '';
      for (let from = 0; ; from += 1000) {
        const rows = await call('kb_docs?select=id,content_hash&order=id&limit=1000&offset=' + from + filter, { method: 'GET' });
        rows.forEach((r) => m.set(r.id, r.content_hash));
        if (rows.length < 1000) break;
      }
      return m;
    },
    upsertDoc(doc, chunks) {
      const d = { id: doc.id, category: doc.category, title: doc.title, url: doc.url, lang: doc.lang, visibility: doc.visibility, topic: doc.topic, content_hash: doc.content_hash, updated: doc.updated, license: doc.license || null, revision: doc.revision || null };
      return call('rpc/kb_upsert_doc', { method: 'POST', body: JSON.stringify({ p_doc: d, p_chunks: chunks }) });
    },
    // 글 안의 표를 kb_tables 에 맞춰 넣는다(계산 답변용). 함수는 덮어쓰기만 하므로, 글에서 표가 줄어 남은 뒤쪽 idx 는 여기서 REST 로 정리한다.
    async setTables(docId, tables) {
      const n = tables.length ? await call('rpc/kb_tables_set', { method: 'POST', body: JSON.stringify({ p_doc: docId, p_tables: tables }) }) : 0;
      await call('kb_tables?doc_id=eq.' + encodeURIComponent(docId) + '&idx=gte.' + tables.length, { method: 'DELETE' });
      return n;
    },
    // 이미 들어간 글의 조각(표 다시 만들기용), prefix 로 시작하는 글만
    // kb_chunks 는 크기가 커서 doc_id 앞부분(like)으로 찾으면 시간이 초과된다. 글 목록(kb_docs, 작음)을 먼저 받고 글마다 doc_id 일치로 읽는다.
    docIdsByPrefix(prefix, offset) {
      return call('kb_docs?select=id&id=like.' + encodeURIComponent(prefix + '*') + '&order=id&limit=1000&offset=' + (offset || 0), { method: 'GET' });
    },
    chunksOfDoc(docId) {
      return call('kb_chunks?select=doc_id,idx,heading,text&doc_id=eq.' + encodeURIComponent(docId) + '&order=idx&limit=1000', { method: 'GET' });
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
    // 한 분류에 들어 있는 글의 제목 집합
    async listTitles(category) {
      const set = new Set();
      for (let from = 0; ; from += 1000) {
        const rows = await call('kb_docs?select=title&category=eq.' + encodeURIComponent(category) + '&order=id&limit=1000&offset=' + from, { method: 'GET' });
        rows.forEach((r) => set.add(r.title));
        if (rows.length < 1000) break;
      }
      return set;
    },
    // 한 분류에 들어 있는 글의 id 집합(제목이 겹칠 수 있는 분류용)
    async listIds(category) {
      const set = new Set();
      for (let from = 0; ; from += 1000) {
        const rows = await call('kb_docs?select=id&category=eq.' + encodeURIComponent(category) + '&order=id&limit=1000&offset=' + from, { method: 'GET' });
        rows.forEach((r) => set.add(r.id));
        if (rows.length < 1000) break;
      }
      return set;
    },
    async dbBytes() {
      const n = Number(await call('rpc/kb_db_size', { method: 'POST', body: '{}' }));
      if (!Number.isFinite(n) || n <= 0) throw new Error('DB 크기를 못 읽었어요');
      return n;
    },
    // 사장님이 위키백과 추가로 승인한 서고 후보(0010 kb_gap_review). 승인한 순서대로.
    approvedGaps() {
      return call('kb_gap_review?select=key,topic,question&status=eq.wikipedia&order=decided_at,key&limit=200', { method: 'GET' });
    },
    markGapsAdded(keys) {
      return call('rpc/kb_gap_mark_added', { method: 'POST', body: JSON.stringify({ p_keys: keys }) });
    },
    recordRun(source, summary) {
      return call('kb_sync_runs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ source, summary }) });
    }
  };
}

module.exports = { client };
