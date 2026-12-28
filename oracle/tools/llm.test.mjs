// 실행: node oracle/tools/llm.test.mjs   — llm 도구가 가짜 모델 서버의 스트림을 그대로 흘리고, 나쁜 요청을 거르고, 서버가 꺼져 있으면 503 을 주고, 손님이 끊으면 모델 쪽도 끊는지
import assert from 'node:assert';
import http from 'node:http';
import { createHub, deriveToken } from './server.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = deriveToken('k'.repeat(40)), U = 'a'.repeat(32);
let seen = null, aborted = false;
const fake = http.createServer((req, res) => {
  let d = ''; req.on('data', (c) => d += c);
  req.on('end', () => {
    seen = JSON.parse(d);
    if (seen.messages[0].content === 'hang') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'); req.on('close', () => { aborted = true; }); res.on('close', () => { aborted = true; }); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"안"}}]}\n\n'); res.write('data: {"choices":[{"delta":{"content":"녕"}}]}\n\n'); res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const chatSeen = []; const fakeChat = http.createServer((req, res) => { let d = ''; req.on('data', (c) => d += c); req.on('end', () => { chatSeen.push(JSON.parse(d)); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: {"choices":[{"delta":{"content":"대화"}}]}\n\ndata: [DONE]\n\n'); }); });
await new Promise((r) => fakeChat.listen(0, '127.0.0.1', r));
process.env.LLM_PORT = String(fake.address().port); process.env.LLM_CHAT_PORT = String(fakeChat.address().port);
const { default: mk } = await import('./tools/llm.js?x=' + Date.now());
const { cleanBody } = await import('./tools/llm.js');
const hub = createHub({ token: TOKEN, tools: [mk()] });
await new Promise((r) => hub.server.listen(0, '127.0.0.1', r));
const HP = hub.server.address().port;
const post = (body, abortAfter) => new Promise((res, rej) => {
  const q = http.request({ host: '127.0.0.1', port: HP, method: 'POST', path: '/t/llm/', headers: { authorization: 'Bearer ' + TOKEN, 'x-tool-user': U, 'content-type': 'application/json' } }, (r) => {
    let d = ''; r.on('data', (c) => { d += c; if (abortAfter && d.includes('"a"')) { q.destroy(); res({ status: r.statusCode, body: d }); } }); r.on('end', () => res({ status: r.statusCode, body: d }));
  });
  q.on('error', () => {}); q.end(JSON.stringify(body));
});
eq(cleanBody({ messages: [{ role: 'user', content: 'x' }], max_tokens: 99999 }).max_tokens, 4000, '답 길이 상한');
eq(cleanBody({ messages: [{ role: 'tool', content: 'x' }] }), null, '이상한 역할은 거절');
eq(cleanBody({ messages: [{ role: 'user', content: 'x'.repeat(30001) }] }), null, '너무 긴 글은 거절');
eq(cleanBody({}), null, '메시지 없음');
{ const r = await post({ messages: [{ role: 'system', content: 'S' }, { role: 'user', content: '안녕' }], max_tokens: 100 });
  eq(r.status, 200); ok(r.body.includes('"안"') && r.body.includes('"녕"') && r.body.includes('[DONE]'), '스트림을 그대로 흘린다');
  eq(seen.stream, true, '모델에는 스트림으로 부른다'); eq(seen.cache_prompt, true, '지시문 앞부분 캐시를 켠다'); eq(seen.max_tokens, 100); }
eq((await post({ messages: [] })).status, 400, '빈 요청은 400');
{ await post({ messages: [{ role: 'user', content: 'hang' }] }, true); await sleep(300); ok(aborted, '손님이 끊으면 모델 쪽 요청도 끊는다'); }
{ const r = await post({ messages: [{ role: 'user', content: '안녕' }], kind: 'chat' }); ok(r.body.includes('"대화"') && chatSeen.length === 1 && !('kind' in chatSeen[0]), '대화 요청은 대화용 모델로 가고 kind 는 모델에 안 보낸다'); }
fakeChat.close(); fakeChat.closeAllConnections();
{ const r = await post({ messages: [{ role: 'user', content: '안녕' }], kind: 'chat' }); ok(r.status === 200 && r.body.includes('"안"'), '대화용 모델이 꺼져 있으면 코드용 모델이 대신 답한다'); }
fake.close(); fake.closeAllConnections();
eq((await post({ messages: [{ role: 'user', content: 'x' }] })).status, 503, '모델 서버가 꺼져 있으면 503');
hub.server.close(); hub.server.closeAllConnections();
console.log('llm 도구 시험 통과 ' + n + '개');
