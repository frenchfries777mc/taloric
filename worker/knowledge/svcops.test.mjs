// 실행: node worker/knowledge/svcops.test.mjs   (Supabase 관리 API 와 Cloudflare API 는 가짜. 실제로는 아무데도 부르지 않는다)
// Supabase SQL: 문장 가르기(읽기·쓰기·막기), 영향 행 세기, 열 가리기, 읽기는 바로·쓰기는 카드와 지문, 빨강 카드의 이름 입력, 자기 DB 는 고를 수 없음.
// Cloudflare: 코드 가져오기(multipart), 줄 비교, 올릴 때 바인딩 유지 설정, 이전 코드 보관과 되돌리기, 그새 바뀐 Worker 거절, 하위 도메인 레코드.
import assert from 'node:assert';
import w from './worker.js';
import * as S from './sqlconn.js';
import * as F from './cfconn.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const uid = '11111111-2222-3333-4444-555555555555';

// ── SQL 가르기 ──
const K = (q) => S.classifySql(q);
ok(K('select * from users limit 5').kind === 'read' && K('  SELECT 1;  ').kind === 'read' && K('with a as (select 1) select * from a').kind === 'read' && K('show server_version').kind === 'read' && K('explain select 1').kind === 'read', '읽기 문장');
ok(K("select 'a; drop table x' as s").kind === 'read' && K("select 1 -- ; drop table x").kind === 'read' && K('select $$a;b$$').kind === 'read' && K("select E'it\\'s;' ").kind === 'read', '문자열·주석 안의 ; 와 DROP 은 문장이 아니다');
ok(!K('select 1; select 2').ok && !K('select 1; drop table x').ok, '문장 둘 이상은 거절');
ok(!K('').ok && !K('   ').ok && !K('x'.repeat(8001)).ok && !K("select 'abc").ok && !K('select /* x').ok, '빈 글·너무 긴 글·닫히지 않은 따옴표');
const blocked = ['drop table users', 'truncate users', 'grant all on users to anon', 'revoke all on users from anon', 'create extension pg_net', 'create role evil', 'create function f() returns int as $$ select 1 $$ language sql', 'alter table users disable row level security', 'alter role postgres with password \'x\'', 'copy users to program \'x\'', 'select pg_read_file(\'/etc/passwd\')', 'select pg_sleep(100)', 'select * from vault.secrets', 'select set_config(\'a\',\'b\',false)', 'set role postgres', 'explain analyze select 1', 'select * into newt from users', 'select * from users for update', 'with d as (delete from t returning *) select * from d', 'delete from users', 'do $$ begin end $$', 'vacuum', 'alter table t drop column c', 'create or replace function x() returns void as $$ $$ language sql', 'select * from pg_authid', 'delete from t using u where t.a=u.a'];
blocked.forEach((q) => ok(!K(q).ok, '막아야 한다: ' + q));
ok(K("insert into t(a) values ('x')").kind === 'insert' && K('insert into public.t(a) values (1) on conflict (a) do nothing').kind === 'insert' && K("insert into t(a) values (1) on conflict (a) do update set a=2").upsert === true, 'INSERT 와 ON CONFLICT DO 는 막히지 않는다');
let c = K('update users set a=1 where id=3'); ok(c.kind === 'update' && !c.red && c.table === 'users', 'WHERE 있는 UPDATE 는 빨강 아님');
c = K('update users set a=(select max(b) from z where z.k=1)'); ok(c.red && c.noWhere, '안쪽 select 의 WHERE 는 세지 않는다(바깥에 WHERE 가 없으면 빨강)');
c = K('delete from public.users where id=3'); ok(c.kind === 'delete' && c.red && c.table === 'public.users', 'DELETE 는 늘 빨강');
ok(K('create table t(a int)').kind === 'ddl' && K('create unique index i on t(a)').kind === 'ddl' && K('alter table t add column b int').kind === 'ddl' && K('create policy p on t for select using (true)').kind === 'ddl', 'DDL');
eq(S.countSql(K("delete from t where a='x;y' and id in (select id from u where z=1) returning *")), "select count(*)::int as n from t where a='x;y' and id in (select id from u where z=1)", '지울 행 세기 SQL');
eq(S.countSql(K('update t set a=1')), 'select count(*)::int as n from t', 'WHERE 없는 UPDATE 는 전체를 센다');
ok(S.countSql(K('update t set a=1 from u where u.id=t.id')) === null && S.countSql(K('insert into t values (1)')) === null, '세기 어려우면 null');
const mk = S.maskRows([{ id: 1, email: 'a@b', password_hash: 'x', api_key: 'k', token: 't', keyword: 'kw', note: 'n'.repeat(500), meta: { a: 1 }, none: null }]);
ok(mk.rows[0][mk.cols.indexOf('password_hash')] === '••••' && mk.rows[0][mk.cols.indexOf('api_key')] === '••••' && mk.rows[0][mk.cols.indexOf('token')] === '••••' && mk.rows[0][mk.cols.indexOf('keyword')] === 'kw' && mk.rows[0][mk.cols.indexOf('note')].length === 201 && mk.rows[0][mk.cols.indexOf('meta')] === '{"a":1}' && mk.rows[0][mk.cols.indexOf('none')] === null, '비밀 열은 가리고 긴 칸은 자른다');
const many = S.maskRows(Array.from({ length: 80 }, (_, i) => ({ i })));
ok(many.rows.length === 50 && many.more === 30, '행은 50개까지');

// ── Cloudflare 순수 함수 ──
const d1 = F.diffText('a\nb\nc', 'a\nb\nc'); ok(d1.add === 0 && d1.del === 0 && d1.lines.length === 0, '같으면 비교 없음');
const d2 = F.diffText(Array.from({ length: 30 }, (_, i) => 'l' + i).join('\n'), Array.from({ length: 30 }, (_, i) => (i === 15 ? 'CHANGED' : 'l' + i)).join('\n'));
ok(d2.add === 1 && d2.del === 1 && d2.lines.some((l) => l.t === 'a' && l.s === '+ CHANGED') && d2.lines.some((l) => l.t === 'd' && l.s === '- l15') && d2.lines.length <= 8, '바뀐 줄 둘레만 보인다');
const big = F.diffText(Array.from({ length: 500 }, (_, i) => 'x' + i).join('\n'), Array.from({ length: 500 }, (_, i) => 'y' + i).join('\n')); ok(big.lines.length === 80 && big.more > 0, '카드에는 80줄까지');
eq(F.parseCred('0123456789abcdef0123456789abcdef:tokenvalue_0123456789'), { account: '0123456789abcdef0123456789abcdef', token: 'tokenvalue_0123456789' }, '계정ID:토큰');
eq(F.parseCred('tokenvalue_0123456789').account, '', '계정ID 없는 토큰');
ok(F.checkDns({ zone: 'example.com', name: 'blog', type: 'cname', content: 'x.pages.dev' }).name === 'blog.example.com' && F.checkDns({ zone: 'example.com', name: 'a.b.example.com', type: 'A', content: '1.2.3.4', proxied: true }).proxied === true, '하위 도메인 이름 맞추기');
['TXT', 'MX'].forEach((t) => ok(!F.checkDns({ zone: 'example.com', name: 'a', type: t, content: 'x' }).ok, t + ' 는 안 만든다'));
ok(!F.checkDns({ zone: 'example.com', name: 'example.com', type: 'A', content: '1.2.3.4' }).ok && !F.checkDns({ zone: 'example.com', name: '@', type: 'A', content: '1.2.3.4' }).ok && !F.checkDns({ zone: 'example.com', name: 'a', type: 'A', content: '999.1.1.1' }).ok && !F.checkDns({ zone: 'example.com', name: 'a', type: 'AAAA', content: '1.2.3.4' }).ok && !F.checkDns({ zone: 'example.com', name: 'a', type: 'CNAME', content: 'a.example.com' }).ok && !F.checkDns({ zone: 'bad zone', name: 'a', type: 'A', content: '1.2.3.4' }).ok, '도메인 자체·틀린 주소·자기 자신을 가리키는 CNAME 은 거절');

// ── 가짜 서버들 ──
const db = { taloric_connections: [], taloric_plans: [], taloric_conn_log: [] };
let planSeq = 0;
const matchRow = (row, q) => { for (const [k, v] of q) { if (['select', 'limit', 'order', 'on_conflict'].includes(k)) continue; const m = /^(eq|gte)\.(.*)$/.exec(v); if (!m) continue; const val = String(row[k]); if (m[1] === 'eq' && val !== m[2]) return false; if (m[1] === 'gte' && !(val >= m[2])) return false; } return true; };
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json' } });
const env = { SUPABASE_URL: 'https://kebsbuvuutilitwlvxzv.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY' };
const REF1 = 'aaaaaaaaaaaaaaaaaaaa', REF2 = 'bbbbbbbbbbbbbbbbbbbb', SELF = 'kebsbuvuutilitwlvxzv';
const sup = { calls: [], projects: [{ id: SELF, name: 'taloric' }, { id: REF1, name: 'shop' }, { id: REF2, name: 'blog' }], reads: [], counts: 3, queryFail: null, schema: [{ table_name: 'users', column_name: 'id', data_type: 'uuid' }, { table_name: 'users', column_name: 'email', data_type: 'text' }], rows: [{ id: 1, email: 'a@b.c', password_hash: 'secret' }] };
const cfk = { calls: [], uploads: [], code: 'export default {\n  fetch() { return new Response("old"); }\n};\n', settings: { compatibility_date: '2025-01-01', compatibility_flags: ['nodejs_compat'], bindings: [{ name: 'DB', type: 'kv_namespace' }, { name: 'SECRET', type: 'secret_text' }] }, afterBindings: null, multi: false, workers: [{ id: 'my-worker' }], zones: [{ id: 'cc'.repeat(16), name: 'example.com' }], records: [], created: [], noAccounts: false, accounts: [{ id: 'dd'.repeat(16), name: 'My Account' }] };
globalThis.fetch = async (url, init) => {
  url = String(url); const method = (init && init.method) || 'GET', h = (init && init.headers) || {};
  const body = init && init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
  if (url.includes('/auth/v1/user')) return json({ id: uid });
  if (url.startsWith('https://kebsbuvuutilitwlvxzv.supabase.co/rest/v1/')) {
    const path = url.slice('https://kebsbuvuutilitwlvxzv.supabase.co/rest/v1/'.length), [tbl, qs] = path.split('?'), q = [...new URLSearchParams(qs || '').entries()], rows = db[tbl];
    if (!rows) return json({ message: 'no table ' + tbl }, 404);
    const rep = /return=representation/.test(h.prefer || '');
    if (method === 'GET') return json(rows.filter((r) => matchRow(r, q)));
    if (method === 'POST') {
      let row = { ...body };
      if (tbl === 'taloric_plans') row = { id: '00000000-0000-4000-8000-' + String(++planSeq).padStart(12, '0'), status: 'new', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 1800000).toISOString(), ...row };
      if (tbl === 'taloric_conn_log') row.created_at = new Date().toISOString();
      if (/merge-duplicates/.test(h.prefer || '') && tbl === 'taloric_connections') { const i = rows.findIndex((r) => r.user_id === row.user_id && r.service === row.service); if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push(row); } else rows.push(row);
      return rep ? json([row], 201) : new Response(null, { status: 201 });
    }
    if (method === 'PATCH') { const hit = rows.filter((r) => matchRow(r, q)); hit.forEach((r) => Object.assign(r, body)); return rep ? json(hit) : new Response(null, { status: 204 }); }
    if (method === 'DELETE') { for (let i = rows.length - 1; i >= 0; i--) if (matchRow(rows[i], q)) rows.splice(i, 1); return new Response(null, { status: 204 }); }
  }
  if (url.startsWith('https://api.supabase.com')) {
    sup.calls.push({ url, method, h, body });
    if (!/^Bearer sbp_/.test(String(h.authorization || ''))) return json({ message: 'no' }, 401);
    if (url === 'https://api.supabase.com/v1/projects') return json(sup.projects);
    const m = /\/v1\/projects\/([a-z]+)\/database\/query(\/read-only)?$/.exec(url);
    if (m) {
      if (sup.queryFail) return json({ message: sup.queryFail }, 400);
      if (/information_schema/.test(body.query)) return json(sup.schema);
      if (/count\(\*\)/.test(body.query)) return json([{ n: sup.counts }]);
      if (m[2]) { sup.reads.push(body.query); return json(sup.rows); }
      return json([]);
    }
  }
  if (url.startsWith('https://api.cloudflare.com/client/v4')) {
    const p = url.slice('https://api.cloudflare.com/client/v4'.length); cfk.calls.push({ p, method, h });
    if (!/^Bearer cfk/.test(String(h.authorization || ''))) return json({ success: false, errors: [{ message: 'Invalid' }] }, 403);
    if (p === '/user/tokens/verify') return json({ success: true, result: { status: 'active' } });
    if (p.startsWith('/accounts?')) return cfk.noAccounts ? json({ success: false, errors: [{ message: 'denied' }] }, 403) : json({ success: true, result: cfk.accounts });
    if (/\/workers\/scripts$/.test(p)) return json({ success: true, result: cfk.workers });
    if (/\/workers\/scripts\/my-worker\/settings$/.test(p)) return json({ success: true, result: cfk.uploads.length && cfk.afterBindings ? { ...cfk.settings, bindings: cfk.afterBindings } : cfk.settings });
    if (/\/workers\/scripts\/my-worker$/.test(p) && method === 'GET') {
      if (cfk.multi) return new Response('--bd\r\nContent-Disposition: form-data; name="a.js"; filename="a.js"\r\n\r\nx\r\n--bd\r\nContent-Disposition: form-data; name="b.js"; filename="b.js"\r\n\r\ny\r\n--bd--', { status: 200, headers: { 'content-type': 'multipart/form-data; boundary=bd' } });
      return new Response('--bd\r\nContent-Disposition: form-data; name="worker.js"; filename="worker.js"\r\nContent-Type: application/javascript+module\r\n\r\n' + cfk.code + '\r\n--bd--', { status: 200, headers: { 'content-type': 'multipart/form-data; boundary=bd' } });
    }
    if (/\/workers\/scripts\/my-worker$/.test(p) && method === 'PUT') {
      const meta = JSON.parse(await init.body.get('metadata').text()), code = await init.body.get('worker.js').text();
      cfk.uploads.push({ meta, code }); cfk.code = code; return json({ success: true, result: {} });
    }
    if (/\/workers\/scripts\/[^/]+(\/settings)?$/.test(p)) return json({ success: false, errors: [{ message: 'not found' }] }, 404);
    if (p.startsWith('/zones?')) { const nm = new URLSearchParams(p.split('?')[1]).get('name'); return json({ success: true, result: cfk.zones.filter((z) => z.name === nm) }); }
    if (/^\/zones\/[0-9a-f]+\/dns_records\?/.test(p)) { const nm = new URLSearchParams(p.split('?')[1]).get('name'); return json({ success: true, result: cfk.records.filter((r) => r.name === nm) }); }
    if (/^\/zones\/[0-9a-f]+\/dns_records$/.test(p) && method === 'POST') { cfk.created.push(body); return json({ success: true, result: { id: 'r1' } }); }
  }
  return json({}, 404);
};
const O = 'https://taloric.frenchfries777.com', WK = 'https://w.test'; let ipn = 0;
const call = async (path, body, token = 'tok-' + 'x'.repeat(30)) => {
  const r = await w.fetch(new Request(WK + path, { method: 'POST', headers: { 'cf-connecting-ip': '8.8.8.' + (ipn++ % 250), 'content-type': 'application/json', origin: O, authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) }), env, { waitUntil() {} });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const SBP = 'sbp_' + 'a1b2c3d4e5'.repeat(4);

// ── Supabase 연결 ──
let r = await call('/connections/put', { service: 'supabase', token: 'sbp_short' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '짧은 토큰 거절');
r = await call('/connections/put', { service: 'supabase', token: 'notsbp_' + 'a'.repeat(30) }); ok(r.j.error === 'rejected', 'sbp_ 가 아니면 거절');
r = await call('/connections/put', { service: 'supabase', token: SBP }); ok(r.j.ok === false && r.j.error === 'wide' && r.j.label === '프로젝트 2개', '프로젝트가 둘 이상이면 넓다고 알린다(자기 DB 는 세지 않는다)');
r = await call('/connections/put', { service: 'supabase', token: SBP, force: true }); ok(r.j.ok && !JSON.stringify(r.j).includes(SELF) && r.j.meta.projects.length === 2, '그래도 연결하면 저장되고 자기 DB 는 목록에 없다');
ok(!JSON.stringify(db.taloric_connections).includes(SBP), '토큰은 암호문으로만 저장');
sup.projects = [{ id: SELF, name: 'taloric' }]; r = await call('/connections/put', { service: 'supabase', token: SBP + 'z', force: true }); ok(r.j.error === 'rejected', '자기 DB 만 보이는 토큰은 거절'); sup.projects = [{ id: SELF, name: 'taloric' }, { id: REF1, name: 'shop' }, { id: REF2, name: 'blog' }];

r = await call('/connections/sqlschema', { project: REF1 }); ok(r.j.schema.startsWith('users(id uuid, email text)') && r.j.project.name === 'shop', '표 모양 가져오기');
ok(sup.calls.filter((x) => /query/.test(x.url)).every((x) => /read-only$/.test(x.url)), '표 모양은 읽기 전용 길로만');
r = await call('/connections/sqlschema', { project: SELF }); ok(r.j.error === 'project', '자기 DB 는 고를 수 없다');
r = await call('/connections/sqlschema', { project: 'nope' }); ok(r.j.error === 'project', '모르는 프로젝트');
r = await call('/connections/sqlschema', {}); ok(r.j.error === 'project' && r.j.projects.length === 2, '프로젝트가 둘이면 골라야 한다');

// 읽기: 바로, 읽기 전용 길로, 열 가림
r = await call('/connections/sqlplan', { project: REF1, sql: 'select * from users' });
ok(r.j.status === 'rows' && r.j.cols.join() === 'id,email,password_hash' && r.j.rows[0][2] === '••••' && sup.reads.length === 1, '읽기는 카드 없이 읽기 전용 길로 바로, 비밀 열은 가림');
ok(!JSON.stringify(r.j).includes('secret'), '비밀값은 응답 어디에도 없다');
r = await call('/connections/sqlplan', { project: REF1, sql: 'drop table users' }); ok(r.j.status === 'blocked' && !sup.calls.some((x) => x.body && /drop/i.test(x.body.query || '')), '막은 문장은 서버에 가지도 않는다');
sup.queryFail = 'relation "x" does not exist'; r = await call('/connections/sqlplan', { project: REF1, sql: 'select * from x' }); ok(r.j.status === 'error' && /does not exist/.test(r.j.msg), '읽기 SQL 오류는 글만 돌려준다'); sup.queryFail = null;

// 쓰기: 카드(계획) → 실행
r = await call('/connections/sqlplan', { project: REF1, sql: "insert into users(email) values ('n@b.c')", undo: "delete from users where email='n@b.c'" });
ok(r.j.status === 'plan' && r.j.op === 'insert' && !r.j.red && r.j.undo.startsWith('delete') && r.j.hash.length === 64, '쓰기는 계획 카드');
const planA = r.j; const writesBefore = () => sup.calls.filter((x) => x.method === 'POST' && /database\/query$/.test(x.url) && !/count\(|information_schema/.test(x.body.query)).length;
ok(writesBefore() === 0, '카드를 누르기 전에는 아무것도 실행하지 않았다');
r = await call('/connections/sqlrun', { plan_id: planA.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && r.j.error === 'changed' && writesBefore() === 0, '카드의 지문이 다르면 거절(계획은 그대로)');
r = await call('/connections/sqlrun', { plan_id: planA.plan_id, hash: planA.hash }); ok(r.j.ok && r.j.op === 'insert' && writesBefore() === 1, '지문이 맞으면 실행');
r = await call('/connections/sqlrun', { plan_id: planA.plan_id, hash: planA.hash }); ok(r.s === 409 && r.j.error === 'used' && writesBefore() === 1, '두 번 눌러도 한 번만');
ok(db.taloric_conn_log.some((x) => x.service === 'supabase' && x.kind === 'write' && /insert users/.test(x.ref)) && !db.taloric_conn_log.some((x) => /n@b\.c/.test(x.ref)), '한 일 기록에는 표 이름만 있고 내용은 없다');
// 빨강
sup.counts = 3;
r = await call('/connections/sqlplan', { project: REF1, sql: "update users set email='x'" }); ok(r.j.status === 'plan' && r.j.red && r.j.noWhere && r.j.est === 3, 'WHERE 없는 UPDATE 는 빨강, 영향 행 수를 센다');
const planR = r.j;
r = await call('/connections/sqlrun', { plan_id: planR.plan_id, hash: planR.hash }); ok(r.s === 400 && r.j.error === 'confirm' && writesBefore() === 1, '빨강은 프로젝트 이름을 쳐야 한다');
r = await call('/connections/sqlrun', { plan_id: planR.plan_id, hash: planR.hash, confirm: 'blog' }); ok(r.j.error === 'confirm', '다른 이름은 거절(계획은 아직 쓸 수 있다)');
r = await call('/connections/sqlrun', { plan_id: planR.plan_id, hash: planR.hash, confirm: ' SHOP ' }); ok(r.j.ok && writesBefore() === 2, '이름을 맞게 치면 실행');
// DELETE
sup.counts = 500; r = await call('/connections/sqlplan', { project: REF1, sql: 'delete from users where id > 0' }); ok(r.j.status === 'blocked' && /500/.test(r.j.why), '지울 행이 많으면 막는다');
sup.counts = 2; r = await call('/connections/sqlplan', { project: REF1, sql: 'delete from users where id > 0' }); ok(r.j.status === 'plan' && r.j.red && r.j.est === 2, '적으면 빨강 카드');
const planD = r.j;
// 토큰을 바꾸면 이전 계획은 못 쓴다
await call('/connections/put', { service: 'supabase', token: SBP, force: true });
r = await call('/connections/sqlrun', { plan_id: planD.plan_id, hash: planD.hash, confirm: 'shop' }); ok(r.j.error === 'changed' && writesBefore() === 2, '그새 연결을 바꿨으면 계획은 못 쓴다');
// 지운 계획 id, 남의 계획
r = await call('/connections/sqlrun', { plan_id: 'zz', hash: 'x' }); ok(r.s === 410, '이상한 계획 id');
db.taloric_plans.push({ id: '00000000-0000-4000-8000-0000000000aa', user_id: '99999999-2222-3333-4444-555555555555', service: 'supabase', kind: 'sql', hash: 'h', payload: {}, status: 'new', expires_at: new Date(Date.now() + 1e6).toISOString() });
r = await call('/connections/sqlrun', { plan_id: '00000000-0000-4000-8000-0000000000aa', hash: 'h' }); ok(r.s === 410 && r.j.error === 'gone', '남의 계획은 못 쓴다');
// 하루 한도
db.taloric_conn_log.push(...Array.from({ length: 30 }, () => ({ user_id: uid, service: 'supabase', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/sqlplan', { project: REF1, sql: 'insert into t values (1)' }); ok(r.s === 429, '쓰기 하루 한도');
// 해제
r = await call('/connections/remove', { service: 'supabase' }); ok(r.j.ok && !db.taloric_connections.some((x) => x.service === 'supabase'), '해제');
r = await call('/connections/sqlplan', { project: REF1, sql: 'select 1' }); ok(r.j.error === 'unlinked', '연결이 없으면 알린다');

// ── Cloudflare 연결 ──
const ACC = 'dd'.repeat(16), CFT = 'cfk' + 'a'.repeat(37);
r = await call('/connections/put', { service: 'cloudflare', token: 'bad' + 'a'.repeat(37) }); ok(r.j.error === 'rejected', '틀린 토큰');
cfk.noAccounts = true; r = await call('/connections/put', { service: 'cloudflare', token: CFT }); ok(r.j.error === 'rejected', '계정을 못 알아내면 계정ID:토큰 모양이 필요');
r = await call('/connections/put', { service: 'cloudflare', token: ACC + ':' + CFT }); ok(r.j.ok && r.j.meta.account === ACC, '계정ID:토큰 모양은 된다'); cfk.noAccounts = false;
await call('/connections/remove', { service: 'cloudflare' });
r = await call('/connections/put', { service: 'cloudflare', token: CFT }); ok(r.j.ok && r.j.label === 'My Account' && r.j.meta.account === ACC, '계정을 알아내서 연결');
ok(!JSON.stringify((await call('/connections/list', {})).j).includes(CFT), '토큰은 목록에 안 나온다');
r = await call('/connections/cfworkers', {}); ok(r.j.workers.join() === 'my-worker', 'Worker 목록');
r = await call('/connections/cfplan', { kind: 'read', worker: 'my-worker' }); ok(r.j.status === 'code' && r.j.code === cfk.code, '코드 읽기');
r = await call('/connections/cfplan', { kind: 'read', worker: 'nope' }); ok(r.j.status === 'nofound', '없는 Worker 는 새로 만들지 않는다');
r = await call('/connections/cfplan', { kind: 'read', worker: 'bad name!' }); ok(r.j.status === 'blocked', 'Worker 이름 검사');
cfk.multi = true; r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', code: 'export default {}' }); ok(r.j.status === 'multi', '파일이 여러 개인 Worker 는 못 올린다'); cfk.multi = false;
const OLD = cfk.code, NEW = 'export default {\n  fetch() { return new Response("new"); }\n};\n';
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', code: OLD }); ok(r.j.status === 'same', '같은 코드는 올리지 않는다');
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', code: '   ' }); ok(r.j.status === 'blocked', '빈 코드');
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', code: 'x'.repeat(40001) }); ok(r.j.status === 'blocked', '40000자가 넘으면 안 올린다');
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', code: NEW });
ok(r.j.status === 'plan' && r.j.add === 1 && r.j.del === 1 && r.j.diff.some((l) => l.s === '+   fetch() { return new Response("new"); }') && r.j.bindings.join() === 'DB,SECRET' && r.j.bindingCount === 2 && r.j.account === 'My Account', '카드: 줄 비교, 바뀌는 줄 수, 그대로 두는 연결 이름');
const planC = r.j; ok(cfk.uploads.length === 0, '카드를 누르기 전에는 올리지 않는다');
r = await call('/connections/cfrun', { kind: 'deploy', plan_id: planC.plan_id, hash: 'e'.repeat(64) }); ok(r.j.error === 'changed' && cfk.uploads.length === 0, '지문이 다르면 거절');
cfk.afterBindings = [{ name: 'DB', type: 'kv_namespace' }];   // 올린 뒤 SECRET 이 사라진 경우를 시험
r = await call('/connections/cfrun', { kind: 'deploy', plan_id: planC.plan_id, hash: planC.hash });
ok(r.j.ok && cfk.uploads.length === 1 && cfk.code === NEW, '올렸다');
const up = cfk.uploads[0];
ok(up.meta.main_module === 'worker.js' && up.meta.compatibility_date === '2025-01-01' && up.meta.compatibility_flags[0] === 'nodejs_compat' && up.meta.keep_bindings.includes('secret_text') && up.meta.keep_bindings.includes('kv_namespace') && up.meta.keep_bindings.includes('plain_text') && !('bindings' in up.meta), '올릴 때 바인딩 유지와 호환 날짜·플래그를 그대로 보낸다');
ok(r.j.lost.join() === 'SECRET', '올린 뒤 사라진 연결 이름을 알려 준다'); cfk.afterBindings = null;
r = await call('/connections/cfrun', { kind: 'deploy', plan_id: planC.plan_id, hash: planC.hash }); ok(r.s === 409 && cfk.uploads.length === 1, '두 번 눌러도 한 번만');
ok(db.taloric_conn_log.some((x) => x.service === 'cloudflare' && x.ref === 'deploy my-worker'), '한 일 기록');
// 되돌리기
const doneId = db.taloric_plans.find((x) => x.kind === 'deploy' && x.status === 'done').id;
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', from: doneId });
ok(r.j.status === 'plan' && r.j.rollback === true && r.j.diff.some((l) => l.t === 'a' && /old/.test(l.s)), '되돌리기 카드: 이전 코드로 줄 비교');
const planB = r.j;
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', from: '00000000-0000-4000-8000-0000000000bb' }); ok(r.j.status === 'blocked', '없는 되돌리기');
// 그새 Worker 가 바뀌면 거절
cfk.code = cfk.code + '// 누가 고침\n';
r = await call('/connections/cfrun', { kind: 'deploy', plan_id: planB.plan_id, hash: planB.hash }); ok(r.j.error === 'changed' && cfk.uploads.length === 1, '카드를 띄운 뒤 Worker 가 바뀌었으면 올리지 않는다');
cfk.code = NEW;
r = await call('/connections/cfplan', { kind: 'deploy', worker: 'my-worker', from: doneId }); const planB2 = r.j;
r = await call('/connections/cfrun', { kind: 'deploy', plan_id: planB2.plan_id, hash: planB2.hash }); ok(r.j.ok && cfk.code === OLD, '되돌리기 실행');
// 하위 도메인
r = await call('/connections/cfplan', { kind: 'dns', dns: { zone: 'example.com', name: 'blog', type: 'CNAME', content: 'x.pages.dev', proxied: true } });
ok(r.j.status === 'plan' && r.j.name === 'blog.example.com' && r.j.proxied === true, '하위 도메인 카드');
const planN = r.j;
r = await call('/connections/cfrun', { kind: 'dns', plan_id: planN.plan_id, hash: planN.hash }); ok(r.j.ok && cfk.created.length === 1 && cfk.created[0].name === 'blog.example.com' && cfk.created[0].proxied === true && cfk.created[0].ttl === 1, '레코드 만들기');
cfk.records = [{ name: 'taken.example.com', type: 'A', content: '1.1.1.1' }];
r = await call('/connections/cfplan', { kind: 'dns', dns: { zone: 'example.com', name: 'taken', type: 'A', content: '2.2.2.2' } }); ok(r.j.status === 'exists' && r.j.content === '1.1.1.1', '이미 있는 이름은 안 건드린다');
r = await call('/connections/cfplan', { kind: 'dns', dns: { zone: 'other.com', name: 'a', type: 'A', content: '2.2.2.2' } }); ok(r.j.status === 'blocked', '토큰으로 찾지 못한 도메인');
r = await call('/connections/cfplan', { kind: 'dns', dns: { zone: 'example.com', name: 'a', type: 'TXT', content: 'x' } }); ok(r.j.status === 'blocked', 'TXT 는 안 만든다');
r = await call('/connections/cfrun', { kind: 'nope', plan_id: planN.plan_id }); ok(r.s === 400, '모르는 종류');
r = await call('/connections/cfrun', { kind: 'deploy', plan_id: planN.plan_id, hash: planN.hash }); ok(r.s === 410, '다른 종류의 계획으로는 실행 못 한다');
// 연결을 바꾸면 계획 무효
r = await call('/connections/cfplan', { kind: 'dns', dns: { zone: 'example.com', name: 'c2', type: 'A', content: '3.3.3.3' } }); const planX = r.j;
await call('/connections/put', { service: 'cloudflare', token: CFT });
r = await call('/connections/cfrun', { kind: 'dns', plan_id: planX.plan_id, hash: planX.hash }); ok(r.j.error === 'changed' && cfk.created.length === 1, '그새 연결을 바꿨으면 계획은 못 쓴다');
// 하루 한도
db.taloric_conn_log.push(...Array.from({ length: 30 }, () => ({ user_id: uid, service: 'cloudflare', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/cfplan', { kind: 'dns', dns: { zone: 'example.com', name: 'c3', type: 'A', content: '3.3.3.3' } }); ok(r.s === 429, 'Cloudflare 하루 한도');
// 토큰 비노출
ok(!JSON.stringify(db.taloric_plans).includes(CFT) && !JSON.stringify(db.taloric_conn_log).includes(CFT) && !JSON.stringify(db.taloric_plans).includes(SBP), '계획과 기록에 토큰이 없다');
console.log('svcops.test.mjs OK (' + n + ')');
