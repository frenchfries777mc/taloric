// 실행: node worker/backup/worker.test.mjs
import assert from 'node:assert';
import w, { originOk } from './worker.js';

const store = new Map();
const BUCKET = {
  async put(k, v, o) { store.set(k, { v, md: (o && o.customMetadata) || {}, up: new Date() }); },
  async get(k) { const x = store.get(k); return x ? { text: async () => x.v } : null; },
  async delete(k) { (Array.isArray(k) ? k : [k]).forEach((x) => store.delete(x)); },
  async list({ prefix }) { return { truncated: false, objects: [...store].filter(([k]) => k.startsWith(prefix)).map(([k, x]) => ({ key: k, size: x.v.length, uploaded: x.up, customMetadata: x.md })) }; }
};
const users = { tokA: 'aaaaaaaa-0000-0000-0000-000000000001', tokB: 'bbbbbbbb-0000-0000-0000-000000000002' };
globalThis.fetch = async (url, init) => {
  assert.ok(String(url).startsWith('https://kebsbuvuutilitwlvxzv.supabase.co/auth/v1/user'));
  const t = (init.headers.authorization || '').replace('Bearer ', '');
  return users[t] ? new Response(JSON.stringify({ id: users[t] }), { status: 200 }) : new Response('{}', { status: 401 });
};
const env = { BUCKET };
const O = 'https://frenchfries777.com';
const call = async (method, path, { tok, body, origin = O, e = env } = {}) => {
  const h = { origin };
  if (tok) h.authorization = 'Bearer ' + tok;
  if (body) h['content-type'] = 'application/json';
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), e);
  let j = null; try { j = await r.json(); } catch (x) { /* 본문 없음 */ }
  return { s: r.status, j };
};
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(originOk('https://taloric.frenchfries777.com', {}) && originOk('https://tlrc.frenchfries777.com', {}) && !originOk('https://x.frenchfries777.com', {}), '서브도메인 taloric, tlrc');
ok(originOk('http://localhost:8000', {}), 'localhost');
ok(!originOk('https://evil.example', {}), 'evil');
ok(originOk('https://t.example', { ALLOW_ORIGINS: 'https://a.example, https://t.example' }), 'env origin');

ok((await call('POST', '/v1/backups', { tok: 'tokA', body: { folder: 'f', path: 'a.txt', content: 'x' }, origin: 'https://evil.example' })).s === 403, '나쁜 출처');
ok((await call('POST', '/v1/backups', { body: { folder: 'f', path: 'a.txt', content: 'x' } })).s === 401, '로그인 없음');
ok((await call('POST', '/v1/backups', { tok: 'nope', body: { folder: 'f', path: 'a.txt', content: 'x' } })).s === 401, '틀린 토큰');
ok((await call('POST', '/v1/backups', { tok: 'tokA', body: { folder: 'f', path: 'a.txt' } })).s === 400, '내용 없음');
ok((await call('POST', '/v1/backups', { tok: 'tokA', body: { folder: 'f', path: 'a.txt', content: 'x'.repeat(1048577) } })).s === 413, '1MB 초과');

const put = await call('POST', '/v1/backups', { tok: 'tokA', body: { folder: '메모', path: '오늘/a.txt', content: '옛 내용\r\n', bom: true } });
ok(put.s === 200 && /^[0-9a-z]+-[0-9a-z]{8}$/.test(put.j.id), '저장');
const id = put.j.id;
const got = await call('GET', '/v1/backups/' + id, { tok: 'tokA' });
ok(got.s === 200 && got.j.content === '옛 내용\r\n' && got.j.bom === true && got.j.path === '오늘/a.txt', '되찾기');
ok((await call('GET', '/v1/backups/' + id, { tok: 'tokB' })).s === 404, '남의 것은 못 봄');
ok((await call('GET', '/v1/backups/..%2F..%2Fx', { tok: 'tokA' })).s === 400, '이상한 id');
ok((await call('DELETE', '/v1/backups/' + id, { tok: 'tokB' })).s === 200 && (await call('GET', '/v1/backups/' + id, { tok: 'tokA' })).s === 200, '남의 것은 못 지움');
const list = await call('GET', '/v1/backups', { tok: 'tokA' });
ok(list.j.items.length === 1 && list.j.items[0].folder === '메모', '목록');
ok((await call('GET', '/v1/backups', { tok: 'tokB' })).j.items.length === 0, '남의 목록은 비어 있음');

// 30일 지난 것은 안 보이고 지워진다
store.set('u/' + users.tokA + '/old000-abcdefgh', { v: JSON.stringify({ folder: 'f', path: 'o.txt', content: 'o', t: Date.now() - 31 * 864e5 }), md: { t: String(Date.now() - 31 * 864e5), folder: 'f', path: 'o.txt' }, up: new Date() });
ok((await call('GET', '/v1/backups/old000-abcdefgh', { tok: 'tokA' })).s === 404, '만료는 못 가져옴');
ok((await call('GET', '/v1/backups', { tok: 'tokA' })).j.items.length === 1, '만료는 목록에 없음');
await call('POST', '/v1/backups', { tok: 'tokA', body: { folder: 'f', path: 'b.txt', content: 'b' } });
ok(![...store.keys()].some((k) => k.includes('old000')), '올릴 때 만료분 정리');

// 개수 한도
const small = { BUCKET, MAX_ITEMS: '3' };
for (let i = 0; i < 5; i++) await call('POST', '/v1/backups', { tok: 'tokB', e: small, body: { folder: 'f', path: 'c' + i + '.txt', content: 'c' + i } });
ok([...store.keys()].filter((k) => k.startsWith('u/' + users.tokB)).length === 3, '개수 한도');

ok((await call('DELETE', '/v1/backups', { tok: 'tokA' })).j.n >= 1, '전체 삭제');
ok((await call('GET', '/v1/backups', { tok: 'tokA' })).j.items.length === 0, '비었음');
ok((await call('GET', '/v1/backups', { tok: 'tokB' })).j.items.length === 3, '남의 것은 그대로');
ok((await call('GET', '/v2/x', { tok: 'tokA' })).s === 404, '없는 길');
console.log('backup worker: ' + n + ' ok');
