// Oracle 서고 쓰기 클라이언트. supabase.js 의 client 와 같은 이름의 함수(listIds, listHashes, upsertDoc, deleteDocs, dbBytes)만 갖는다.
// 쓰기 비밀 값(ORACLE_WRITE_TOKEN)은 환경변수로만 받는다. 읽기용 ORACLE_TOKEN 과 다르다.
'use strict';

function client(o) {
  const f = o.fetch || fetch, base = String(o.url).replace(/\/+$/, '');
  if (!/^https:\/\//.test(base)) throw new Error('ORACLE_URL 은 https:// 로 시작해야 해요');
  async function call(path, body) {
    const r = await f(base + path, { method: 'POST', headers: { authorization: 'Bearer ' + o.token, 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const t = await r.text();
    if (!r.ok) throw new Error('Oracle ' + path + ' → HTTP ' + r.status + ' ' + t.slice(0, 200));
    return t ? JSON.parse(t) : null;
  }
  return {
    async listHashes(categories) { return new Map(Object.entries(await call('/w/hashes', { categories: categories || null }))); },
    async listIds(category) { return new Set(await call('/w/ids', { category })); },
    async listTitles(category) { return new Set(await call('/w/titles', { category })); },
    upsertDoc(doc, chunks) {
      const d = { id: doc.id, category: doc.category, title: doc.title, url: doc.url, lang: doc.lang, license: doc.license, content_hash: doc.content_hash };
      return call('/w/upsert', { doc: d, chunks: chunks.map((c) => ({ idx: c.idx, heading: c.heading, text: c.text, embedding: c.embedding256 })) });
    },
    async deleteDocs(ids) { let n = 0; for (let i = 0; i < ids.length; i += 100) n += Number(await call('/w/delete', { ids: ids.slice(i, i + 100) })) || 0; return n; },
    async listTitles(category) { return new Set(await call('/w/titles', { category })); },
    async disk() { return call('/w/disk'); },
    async dbBytes() { const n = Number(await call('/w/size')); if (!Number.isFinite(n) || n <= 0) throw new Error('Oracle DB 크기를 못 읽었어요'); return n; }
  };
}

module.exports = { client };
