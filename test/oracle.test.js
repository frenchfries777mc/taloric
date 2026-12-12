// 실행: node test/oracle.test.js  (가짜 fetch 로 Oracle 쓰기 클라이언트를 시험)
'use strict';
const assert = require('assert');
const { client } = require('../knowledge/lib/oracle');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const u = String(url);
    if (u.endsWith('/w/hashes')) return new Response(JSON.stringify({ a: 'h1', b: 'h2' }), { status: 200 });
    if (u.endsWith('/w/ids')) return new Response(JSON.stringify(['a', 'b']), { status: 200 });
    if (u.endsWith('/w/titles')) return new Response(JSON.stringify(['가', '나']), { status: 200 });
    if (u.endsWith('/w/size')) return new Response('123456', { status: 200 });
    if (u.endsWith('/w/delete')) return new Response(String(JSON.parse(init.body).ids.length), { status: 200 });
    if (u.endsWith('/w/fail')) return new Response('no', { status: 500 });
    return new Response('{"ok":true}', { status: 200 });
  };
  let threw = false; try { client({ url: 'http://x', token: 't' }); } catch (e) { threw = true; }
  ok(threw, 'https 가 아니면 거절');
  const c = client({ url: 'https://oracle.test/', token: 'WTOK', fetch: fake });
  const h = await c.listHashes(['wikipedia']);
  ok(h instanceof Map && h.get('a') === 'h1' && calls[0].url === 'https://oracle.test/w/hashes' && calls[0].init.headers.authorization === 'Bearer WTOK', '해시 목록과 토큰');
  ok((await c.listIds('wikipedia')).has('b'), 'id 목록');
  ok((await c.listTitles('wikipedia')).has('나') && calls[calls.length - 1].body.category === 'wikipedia', '제목 목록');
  await c.upsertDoc({ id: 'd', category: 'wikipedia', title: 't', url: 'u', lang: 'ko', license: 'L', content_hash: 'h', text: '본문 전체는 보내지 않는다' }, [{ idx: 0, heading: 'h', text: 'x', embedding: null, model: 'gemma256', embedding256: '[1]' }]);
  const up = calls[calls.length - 1].body;
  ok(up.doc.license === 'L' && !('text' in up.doc) && up.chunks[0].embedding === '[1]' && up.chunks[0].idx === 0, '글 올리기: 조각만 보내고 벡터는 embedding 으로');
  ok(await c.deleteDocs(Array.from({ length: 250 }, (_, i) => 'i' + i)) === 250 && calls.filter((x) => x.url.endsWith('/w/delete')).length === 3, '지우기는 100개씩');
  ok(await c.dbBytes() === 123456, '크기');
  console.log('oracle: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
