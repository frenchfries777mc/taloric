// Notepia 메모 API 길(/notepia/*) 시험: node worker/knowledge/notepia.test.mjs
// notepia.js 는 notepia 저장소가 만든 파일이다. 메모를 읽고 고치는 시험은 그 저장소(server/note.test.mjs, test/api.mjs)에 있고, 여기서는 Worker 에 제대로 이어졌는지만 본다.
import assert from 'node:assert/strict';
import worker from './worker.js';
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'service' }, calls = [];
globalThis.fetch = async (url, init) => { calls.push([String(url), init]); return new Response(JSON.stringify(String(url).endsWith('_list') ? [{ id: '1', title: '메모', role: 'owner', shared: false, updated_at: 'x' }] : { error: 'invalid_client' })); };
const go = (path, init) => worker.fetch(new Request('https://w.test/notepia' + path, init), env, { waitUntil() {} });
const token = 'nta_' + 'a'.repeat(64);

let r = await go('/notes', { headers: { origin: 'https://other-app.example' } });   // 다른 사이트에서 불러도 origin 으로 막지 않고 토큰으로 막는다
assert.equal(r.status, 401); assert.equal(r.headers.get('access-control-allow-origin'), '*'); assert.equal(calls.length, 0);
r = await go('/notes', { method: 'OPTIONS', headers: { origin: 'https://other-app.example' } }); assert.equal(r.status, 204);
r = await go('/notes', { headers: { authorization: 'Bearer ' + token } }); assert.deepEqual((await r.json()).notes, [{ id: '1', title: '메모', updated_at: 'x', can_edit: true, shared: false }]);
assert.equal(calls[0][0], 'https://db.test/rest/v1/rpc/notepia_api_list'); assert.deepEqual(JSON.parse(calls[0][1].body), { p_token: token });   // 앱의 토큰은 DB 가 확인한다
r = await go('/token', { method: 'POST', body: new URLSearchParams({ client_id: 'x' }) }); assert.equal(r.status, 401); assert.equal((await r.json()).error, 'invalid_client');
assert.equal((await go('/nope')).status, 404);
// MCP: 토큰이 없으면 Notepia 의 로그인 길을 알려 주고, 서고 MCP(/mcp)의 길은 그대로다
const root = async (path) => (await worker.fetch(new Request('https://w.test' + path), env, { waitUntil() {} })).json();
r = await go('/mcp', { method: 'POST', body: '{}' }); assert.equal(r.status, 401); assert.match(r.headers.get('www-authenticate'), /resource_metadata="https:\/\/w\.test\/\.well-known\/oauth-protected-resource\/notepia\/mcp"/);
assert.equal((await root('/.well-known/oauth-protected-resource/notepia/mcp')).resource, 'https://w.test/notepia/mcp'); assert.equal((await root('/.well-known/oauth-authorization-server/notepia')).issuer, 'https://w.test/notepia');
assert.equal((await root('/.well-known/oauth-protected-resource/mcp')).resource, 'https://w.test/mcp'); assert.equal((await root('/.well-known/oauth-authorization-server')).issuer, 'https://w.test');
r = await go('/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_notes', arguments: {} } }) }); assert.match((await r.json()).result.content[0].text, /메모/);
// 짧은 주소 https://notepia.frenchfries777.com/mcp: 자기 주소를 알리고, 로그인은 API 주소로 보낸다
const site = (path, init) => worker.fetch(new Request('https://notepia.frenchfries777.com' + path, init), env, { waitUntil() {} });
r = await site('/mcp', { method: 'POST', body: '{}' }); assert.equal(r.status, 401); assert.match(r.headers.get('www-authenticate'), /resource_metadata="https:\/\/notepia\.frenchfries777\.com\/\.well-known\/oauth-protected-resource\/mcp"/);
for (const p of ['/mcp', '']) { const m = await (await site('/.well-known/oauth-protected-resource' + p)).json(); assert.equal(m.resource, 'https://notepia.frenchfries777.com/mcp'); assert.deepEqual(m.authorization_servers, ['https://taloric-knowledge.frenchfries777mc.workers.dev/notepia']); }
assert.equal((await worker.fetch(new Request('https://w.test/notepia/notes'), {}, { waitUntil() {} })).status, 503);
console.log('notepia ok');
