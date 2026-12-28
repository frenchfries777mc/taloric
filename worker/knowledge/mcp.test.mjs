// 실행: node worker/knowledge/mcp.test.mjs   (Workers AI 와 Supabase 는 가짜)
// 서고 MCP 커넥터: 인증(API 키·허브 로그인 OAuth+PKCE), JSON-RPC, 도구 둘, 한도, 공개 범위(비공개 글이 새지 않는지).
import assert from 'node:assert';
import crypto from 'node:crypto';
import w, { sha256Hex } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const vec = Array.from({ length: 1024 }, (_, i) => (i % 7) / 10);
const uid = '11111111-2222-3333-4444-555555555555', other = '99999999-2222-3333-4444-555555555555';
const KEY = 'tlrc_' + 'a'.repeat(32);
let calls, hit, rows, docs, keyRow, admin, fail, quota;
const FISH = { id: 1, doc_id: 'gamesrc/boxtown/x', idx: 0, game: 'boxtown', heading: '낚시 확률표 (fish.js:12)', caption: '', notes: '', cols: ['물고기', '값(원)', '가중치(%)'], rows: [['은빛멸치', '20', '50'], ['푸른도미', '60', '30'], ['붉은잉어', '150', '15'], ['달무리장어', '400', '5']], total_hint: 100, kb_docs: { title: '별빛 낚시터(Test) 자료: 3. 핵심', url: 'https://frenchfries777.com/games/test/', synced_at: '2026-11-29T16:30:00+00:00' } };
const PLAN = '{"op":"chance","table":"T1","rows":["달무리장어"],"col":"가중치(%)","ask":["avg","atleast"],"n":10}';
const row = (id, text, extra) => ({ chunk_id: 1, doc_id: id, idx: 0, heading: '요금', text, title: '문서 ' + id, url: 'https://frenchfries777.com/wiki/#' + id, category: '게임', lang: 'ko', license: 'CC0', score: 0.9, ...(extra || {}) });
const reset = async () => {
  calls = []; admin = false; fail = null;
  hit = (b) => ({ ok: true, user_n: b.p_count ? 1 : 0, limit: 130, free: 0.5, total_n: 10 });
  quota = () => ({ s: 200, j: { ok: true, left: 0.8 } });
  rows = [row('wiki/a', '입장권은 4,000원이에요.')];
  docs = { 'wiki/a': 'public', 'wiki/secret': 'private' };
  keyRow = { id: 'aaaaaaaa-0000-0000-0000-000000000001', user_id: uid, key_hash: await sha256Hex(KEY), expires_at: null, revoked_at: null, last_used_at: new Date().toISOString() };
};
const env = {
  AI: { async run(model, input) { if (/embedding|bge/.test(model)) return { data: [vec] }; if (/gemma/.test(model) && /표 목록/.test(JSON.stringify(input))) return { response: PLAN }; return { response: 'x' }; } },
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', MIN_SCORE: '0.45', FF_AI_SVC_SECRET: 'svc-secret-0123456789'
};
globalThis.fetch = async (url, init) => {
  url = String(url); const method = (init && init.method) || 'GET', body = init && init.body ? JSON.parse(init.body) : null;
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
  if (url.includes('ff-ai.')) { const q = quota(body); calls.push({ quota: body, svc: init.headers['x-ff-svc'] }); return json(q.j, q.s); }
  if (url.includes('/auth/v1/admin/users/')) return json({ id: uid, created_at: '2026-01-01T00:00:00Z' });
  if (url.includes('/auth/v1/user')) return /tok-other/.test(init.headers.authorization) ? json({ id: other }) : /tok-bad/.test(init.headers.authorization) ? json({}, 401) : json({ id: uid });
  if (url.includes('rpc/taloric_api_calc_hit')) { calls.push({ calchit: body }); return json(hit(body)); }
  if (url.includes('/rest/v1/kb_tables')) return json([FISH]);
  if (url.includes('taloric_admins')) return json(admin ? [{ user_id: uid }] : []);
  if (url.includes('/rest/v1/kb_docs')) { if (fail === 'docs') return json({}, 500); const ids = decodeURIComponent(url).match(/"[^"]+"/g).map((x) => x.slice(1, -1)); return json(ids.filter((i) => i in docs).map((i) => ({ id: i, visibility: docs[i] }))); }
  if (url.includes('rpc/kb_match')) { calls.push({ match: body }); return json(rows); }
  if (url.includes('/rest/v1/taloric_api_keys')) { if (method === 'PATCH') return new Response(null, { status: 204 }); const h = /key_hash=eq\.([^&]+)/.exec(url); return json(h && keyRow && keyRow.key_hash === h[1] ? [keyRow] : []); }
  return json([]);
};
let ipn = 0;
const call = async (method, path, { body, token, headers, form } = {}) => {
  const h = { 'cf-connecting-ip': '5.5.5.' + (ipn++ % 250), ...(headers || {}) };
  if (token) h.authorization = 'Bearer ' + token;
  let b;
  if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; b = new URLSearchParams(form).toString(); } else if (body !== undefined) { h['content-type'] = 'application/json'; b = typeof body === 'string' ? body : JSON.stringify(body); }
  const r = await w.fetch(new Request('https://x.test' + path, { method, headers: h, body: b }), env, { waitUntil() {} });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* 본문 없음 */ }
  return { s: r.status, j, h: r.headers, t };
};
const rpc = (method, params, token, id) => call('POST', '/mcp', { body: { jsonrpc: '2.0', id: id === undefined ? 1 : id, method, params }, token: token === undefined ? KEY : token });
const tool = (name, args, token) => rpc('tools/call', { name, arguments: args }, token);
const b64u = (b) => Buffer.from(b).toString('base64url');
const O = 'https://taloric.frenchfries777.com';

await reset();
// 로그인 없이는 401 과 안내 주소(앱이 로그인 길을 찾는다)
let r = await rpc('initialize', {}, null);
eq(r.s, 401); ok(/resource_metadata="https:\/\/x\.test\/\.well-known\/oauth-protected-resource\/mcp"/.test(r.h.get('www-authenticate')), '401 에 안내 주소');
r = await rpc('initialize', {}, 'tlrc_' + 'b'.repeat(32)); eq(r.s, 401, '모르는 키'); ok(/invalid_token/.test(r.h.get('www-authenticate')));
r = await rpc('initialize', {}, 'not-a-token'); eq(r.s, 401);
keyRow.revoked_at = new Date().toISOString(); r = await rpc('initialize', {}, KEY); eq(r.s, 401, '폐기된 키'); keyRow.revoked_at = null;
keyRow.expires_at = new Date(Date.now() - 1000).toISOString(); r = await rpc('initialize', {}, KEY); eq(r.s, 401, '만료된 키'); keyRow.expires_at = null;

// 알려 주는 글
r = await call('GET', '/.well-known/oauth-protected-resource/mcp'); eq(r.j.resource, 'https://x.test/mcp'); eq(r.j.authorization_servers, ['https://x.test']);
r = await call('GET', '/.well-known/oauth-authorization-server'); eq(r.j.code_challenge_methods_supported, ['S256']); ok(/\/mcp\/oauth\/token$/.test(r.j.token_endpoint) && /\/mcp\/oauth\/register$/.test(r.j.registration_endpoint));

// 시작·도구 목록
r = await rpc('initialize', { protocolVersion: '2025-03-26' }); eq(r.s, 200); eq(r.j.result.protocolVersion, '2025-03-26'); ok(r.j.result.capabilities.tools && r.j.result.serverInfo.name);
r = await rpc('initialize', { protocolVersion: '1999-01-01' }); eq(r.j.result.protocolVersion, '2025-06-18', '모르는 버전은 최신으로');
r = await call('POST', '/mcp', { body: { jsonrpc: '2.0', method: 'notifications/initialized' }, token: KEY }); eq(r.s, 202, '알림은 답 없음');
r = await rpc('ping'); eq(r.j.result, {});
r = await rpc('tools/list'); eq(r.j.result.tools.map((t) => t.name), ['search_library', 'calculate']); ok(r.j.result.tools.every((t) => t.annotations.readOnlyHint === true && t.inputSchema.type === 'object'), '읽기 전용 표시');
r = await rpc('nope'); eq(r.j.error.code, -32601);
r = await rpc('tools/call', { name: 'delete_everything', arguments: {} }); eq(r.j.error.code, -32602, '없는 도구');
r = await call('POST', '/mcp', { body: '{oops', token: KEY }); eq(r.s, 400); eq(r.j.error.code, -32700);
r = await call('POST', '/mcp', { body: { jsonrpc: '1.0', id: 1, method: 'ping' }, token: KEY }); eq(r.j.error.code, -32600);
r = await call('GET', '/mcp', { token: KEY }); eq(r.s, 405);
r = await call('POST', '/mcp', { body: [{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }], token: KEY }); eq(r.j.length, 2, '묶음 요청');
r = await call('OPTIONS', '/mcp'); eq(r.s, 204);

// 검색
r = await tool('search_library', { query: '입장권 얼마' });
eq(r.s, 200); ok(!r.j.result.isError, '검색 성공'); ok(/입장권은 4,000원/.test(r.j.result.content[0].text) && /wiki\/#wiki\/a/.test(r.j.result.content[0].text), '글과 출처 주소');
eq(r.j.result.structuredContent.results[0].url, 'https://frenchfries777.com/wiki/#wiki/a');
ok(calls.some((c) => c.match) && calls.filter((c) => c.match).every((c) => !('p_include_private' in c.match)), '검색은 비공개 포함 옵션을 켜지 않는다');
ok(!calls.some((c) => c.calchit), 'API 키로 온 일은 MCP 전용 한도(SQL)를 쓰지 않는다');
ok(calls.filter((c) => c.quota).map((c) => c.quota.mode).join() === 'check,charge' && calls.every((c) => !c.quota || (c.quota.uid === uid && c.quota.task === 'quota.use' && c.svc === 'svc-secret-0123456789')), '키 주인의 몫: 확인 한 번 + 깎은 한 번');
r = await tool('search_library', { query: '' }); ok(r.j.result.isError, '빈 질문');
r = await tool('search_library', { query: 'x'.repeat(301) }); ok(r.j.result.isError, '긴 질문');
rows = []; r = await tool('search_library', { query: '없는 내용 질문' }); ok(!r.j.result.isError && /No matching/.test(r.j.result.content[0].text), '결과 없음');
rows = [row('wiki/a', 'a1'), row('wiki/b', 'b1', { idx: 0 })]; docs['wiki/b'] = 'public';
r = await tool('search_library', { query: '입장권', limit: 1 }); eq(r.j.result.structuredContent.results.length, 1, 'limit');

// 공개 범위: 비공개 글이 섞여 와도(서버 SQL 이 실수해도) 버린다
rows = [row('wiki/secret', '비공개 메모: 내 비밀번호 힌트', { score: 0.99 }), row('wiki/a', '입장권은 4,000원이에요.')];
r = await tool('search_library', { query: '입장권 비밀' });
ok(!/비공개 메모|비밀번호 힌트/.test(JSON.stringify(r.j)), '비공개 글 본문이 답에 없다'); ok(!/wiki\/secret/.test(JSON.stringify(r.j)), '비공개 글 주소도 없다');
ok(/입장권은 4,000원/.test(r.j.result.content[0].text), '공개 글은 그대로');
rows = [row('wiki/secret', '비공개 메모', { score: 0.99 })]; r = await tool('search_library', { query: '입장권 비밀' }); ok(/No matching/.test(r.j.result.content[0].text), '비공개만 있으면 빈 결과');
rows = [row('wiki/secret', '비공개 메모', { score: 0.99 })]; fail = 'docs'; r = await tool('search_library', { query: '입장권 비밀' });
ok(r.j.result.isError && !/비공개 메모/.test(JSON.stringify(r.j)), '공개 확인이 안 되면 아무것도 주지 않는다'); fail = null;
rows = [row('wiki/oracle-only', 'Oracle 에만 있는 위키 글')]; r = await tool('search_library', { query: '위키' }); ok(/Oracle 에만/.test(r.j.result.content[0].text), 'Oracle 로 옮긴 글(kb_docs 에 없음)은 그대로');
rows = [row('wiki/a', '입장권은 4,000원이에요.')];

// 계산
r = await tool('calculate', { question: '달무리장어 10번 안에 나올 확률' });
ok(!r.j.result.isError && r.j.result.structuredContent.status === 'ok', '계산 성공: ' + JSON.stringify(r.j).slice(0, 200)); ok(/Source:/.test(r.j.result.content[0].text) && /별빛 낚시터/.test(r.j.result.content[0].text), '계산 출처'); eq(r.j.result.structuredContent.source, 'Taloric');
r = await tool('calculate', { question: '오늘 날씨 어때' }); eq(r.j.result.structuredContent.status, 'none');

// 한도: API 키에는 키 전용 한도가 없고 키 주인의 몫(ff-ai)에서 깎인다
quota = () => ({ s: 429, j: { error: 'day' } });
r = await tool('search_library', { query: '입장권' }); ok(r.j.result.isError && /Daily limit/.test(r.j.result.content[0].text), '몫이 다 차면 막힌다');
quota = () => ({ s: 429, j: { error: 'budget' } }); r = await tool('search_library', { query: '입장권' }); ok(r.j.result.isError && /busy/.test(r.j.result.content[0].text), '서비스 전체가 가득 차면 busy');
quota = () => ({ s: 500, j: {} }); r = await tool('search_library', { query: '입장권' }); ok(r.j.result.isError, '몫을 못 확인하면 닫는다(몫을 못 깎는 채로 열어 두지 않는다)');
quota = () => ({ s: 200, j: { ok: true, left: 0.8 } });
admin = true; calls = []; r = await tool('search_library', { query: '입장권' }); ok(!r.j.result.isError && !calls.some((c) => c.quota), '관리자는 제한 없음(몫을 안 쓴다)'); admin = false;
calls = []; let last; for (let i = 0; i < 40; i++) last = await tool('search_library', { query: '입장권' }); ok(!last.j.result.isError, '키로는 분당 제한이 없다 (40번 연속)');
env.FF_AI_SVC_SECRET = ''; r = await tool('search_library', { query: '입장권' }); ok(r.j.result.isError, '비밀값이 없으면 닫는다'); env.FF_AI_SVC_SECRET = 'svc-secret-0123456789';
await reset();

// 끄기
env.MCP = 'off'; r = await rpc('ping'); eq(r.s, 503); delete env.MCP;

// 허브 로그인(OAuth + PKCE)
const verifier = b64u(crypto.randomBytes(32)), challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
const REDIR = 'https://claude.ai/api/mcp/auth_callback';
r = await call('POST', '/mcp/oauth/register', { body: { redirect_uris: ['javascript:alert(1)'], client_name: 'x' } }); eq(r.s, 400, '위험한 돌아올 주소');
r = await call('POST', '/mcp/oauth/register', { body: { redirect_uris: ['http://evil.example/cb'] } }); eq(r.s, 400, '내 컴퓨터가 아닌 http');
r = await call('POST', '/mcp/oauth/register', { body: { redirect_uris: [REDIR], client_name: '<b>Claude</b>' } }); eq(r.s, 201);
const clientId = r.j.client_id; ok(!/[<>]/.test(r.j.client_name), '이름 정리'); eq(r.j.token_endpoint_auth_method, 'none');
const q = { client_id: clientId, redirect_uri: REDIR, response_type: 'code', state: 'st1', code_challenge: challenge, code_challenge_method: 'S256' };
const qs = (o) => '?' + new URLSearchParams(o).toString();
r = await call('GET', '/mcp/oauth/authorize' + qs(q)); eq(r.s, 302); ok(r.h.get('location').startsWith(O + '/mcp-connect.html?') && /client_id=/.test(r.h.get('location')), '허용 화면으로');
r = await call('GET', '/mcp/oauth/authorize' + qs({ ...q, redirect_uri: 'https://evil.example/cb' })); eq(r.s, 400, '등록 안 된 주소로는 돌려보내지 않는다'); ok(!r.h.get('location'));
r = await call('GET', '/mcp/oauth/authorize' + qs({ ...q, code_challenge_method: 'plain' })); eq(r.s, 302); ok(/error=invalid_request/.test(r.h.get('location')) && r.h.get('location').startsWith(REDIR), 'S256 아니면 거절');
r = await call('GET', '/mcp/oauth/authorize' + qs({ ...q, client_id: clientId.slice(0, -2) + 'xx' })); eq(r.s, 400, '위조된 클라이언트');

const approve = (body, token, origin) => call('POST', '/mcp/oauth/approve', { body, token, headers: { origin: origin === undefined ? O : origin } });
r = await approve(q, null); eq(r.s, 401, '로그인 없이 허용 불가');
r = await approve(q, 'tok-' + 'x'.repeat(30), 'https://evil.example'); eq(r.s, 403, '다른 사이트에서는 허용 불가');
r = await approve(q, 'tok-bad-' + 'x'.repeat(30)); eq(r.s, 401);
r = await approve(q, 'tok-' + 'x'.repeat(30)); eq(r.s, 200); eq(r.j.client, 'Claude'); ok(!r.j.redirect, '확인만 할 때는 코드를 주지 않는다');
r = await approve({ ...q, confirm: true }, 'tok-' + 'x'.repeat(30)); eq(r.s, 200);
const back = new URL(r.j.redirect); eq(back.origin + back.pathname, REDIR); eq(back.searchParams.get('state'), 'st1'); const code = back.searchParams.get('code');
const tokenReq = (extra) => call('POST', '/mcp/oauth/token', { form: { grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: REDIR, code_verifier: verifier, ...extra } });
r = await tokenReq({ code_verifier: b64u(crypto.randomBytes(32)) }); eq(r.s, 400); eq(r.j.error, 'invalid_grant', 'PKCE 가 안 맞음');
r = await tokenReq({ redirect_uri: 'https://claude.ai/other' }); eq(r.j.error, 'invalid_grant', '돌아올 주소가 다름');
r = await tokenReq({ client_id: 'x' }); eq(r.j.error, 'invalid_grant');
r = await tokenReq(); eq(r.s, 200); ok(r.j.access_token && r.j.refresh_token && r.j.token_type === 'Bearer');
const acc = r.j.access_token, ref = r.j.refresh_token;
r = await tokenReq(); eq(r.j.error, 'invalid_grant', '코드는 한 번만');
// 접근 토큰으로 서고를 부른다(같은 사람 번호)
r = await rpc('tools/list', undefined, acc); eq(r.s, 200); ok(r.j.result.tools.length === 2);
calls = []; r = await tool('search_library', { query: '입장권' }, acc); ok(!r.j.result.isError && calls.some((c) => c.calchit && c.calchit.p_user === uid) && !calls.some((c) => c.quota), '허브 로그인으로 온 일은 MCP 전용 한도로 센다');
ok(calls.filter((c) => c.calchit).length === 2 && calls.filter((c) => c.calchit)[1].calchit.p_count === true && calls.find((c) => c.calchit).calchit.p_min === 100, 'MCP 전용 한도: 확인 한 번 + 센 한 번');
hit = (b) => ({ ok: false, reason: 'user', user_n: 300, limit: 300, free: 0.5, total_n: 10 });
r = await tool('search_library', { query: '입장권' }, acc); ok(r.j.result.isError && /Daily limit/.test(r.j.result.content[0].text), '로그인 연결: 하루 한도');
hit = () => ({ ok: false, reason: 'total', free: 0 }); r = await tool('search_library', { query: '입장권' }, acc); ok(r.j.result.isError && /busy/.test(r.j.result.content[0].text), '로그인 연결: 전체 한도');
hit = (b) => ({ ok: true, user_n: 1, limit: 130, free: 0, total_n: 10 });
let last2; for (let i = 0; i < 22; i++) last2 = await tool('search_library', { query: '입장권' }, acc); ok(last2.j.result.isError && /Rate limit/.test(last2.j.result.content[0].text), '로그인 연결: 분당 한도(여유 0 이면 20)');
hit = (b) => ({ ok: true, user_n: b.p_count ? 1 : 0, limit: 130, free: 0.5, total_n: 10 });
r = await rpc('tools/list', undefined, acc.slice(0, -3) + 'AAA'); eq(r.s, 401, '위조된 토큰');
r = await rpc('tools/list', undefined, ref); eq(r.s, 401, '갱신 토큰으로는 서고를 못 부른다');
r = await call('POST', '/mcp/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: acc } }); eq(r.j.error, 'invalid_grant', '접근 토큰으로 갱신 불가');
r = await call('POST', '/mcp/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: ref, client_id: clientId } }); eq(r.s, 200); ok(r.j.access_token);
// 다른 서명 열쇠(MCP_SECRET 을 바꾸면 모든 토큰이 무효)
env.MCP_SECRET = 'new-secret'; r = await rpc('tools/list', undefined, acc); eq(r.s, 401, '열쇠를 바꾸면 이전 토큰 무효'); delete env.MCP_SECRET;
// 만료
const realNow = Date.now; Date.now = () => realNow() + 2 * 3600 * 1000; r = await rpc('tools/list', undefined, acc); eq(r.s, 401, '접근 토큰은 1시간'); Date.now = realNow;
console.log('mcp.test.mjs: ' + n + ' checks passed');
