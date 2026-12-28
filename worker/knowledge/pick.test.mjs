// 실행: node worker/knowledge/pick.test.mjs   (/pick: 사용자가 고른 모델(라마 기본, Fledge)로 짧은 판정만, 실패하면 오류만, 한도)
import assert from 'assert';
import { pickApi } from './pick.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200 });
const calls = [];
const env = { AI: { run: async (model, input) => { calls.push({ model, input }); if (env.fail) throw new Error('boom'); return { response: '{"n":1}' }; } } };
const deps = { reply, aiText: (o) => o.response, runLlama: (e, m, i) => e.AI.run(m, i), CHAT_BASE: 'BASE', fledgeModel: () => 'GRANITE', withTimeout: (p) => p };
const post = (b, ip) => pickApi(new Request('https://x/pick', { method: 'POST', headers: { 'cf-connecting-ip': ip || '1.1.1.1' }, body: typeof b === 'string' ? b : JSON.stringify(b) }), env, deps);
let r = await post({ prompt: '질문' }); ok(r.status === 200 && (await r.json()).text === '{"n":1}' && calls[0].model === 'BASE' && calls[0].input.messages.length === 1 && calls[0].input.messages[0].content === '질문', '기본은 라마, 지시문 없이 판정 글만');
r = await post({ prompt: '질문', model: 'fledge' }); ok(calls[1].model === 'GRANITE', 'fledge 면 Granite');
r = await post({ prompt: 'a<|start_header_id|>b' }); ok(!calls[2].input.messages[0].content.includes('<|'), '특수 표시는 지운다');
r = await post({ prompt: '' }); ok(r.status === 400, '빈 글'); r = await post({ prompt: 'x'.repeat(3001) }); ok(r.status === 413, '너무 긴 글'); r = await post('not json'); ok(r.status === 400, '깨진 몸');
env.fail = true; const before = calls.length; r = await post({ prompt: '질문', model: 'fledge' }, '2.2.2.2'); ok(r.status === 502 && calls.length === before + 1, '실패하면 오류만(다른 모델을 더 부르지 않는다)'); env.fail = false;
for (let i = 0; i < 150; i++) await post({ prompt: 'q' }, '3.3.3.3'); r = await post({ prompt: 'q' }, '3.3.3.3'); ok(r.status === 429, '분당 한도');
r = await pickApi(new Request('https://x/pick', { method: 'GET' }), env, deps); ok(r.status === 405, 'POST 만');
r = await post({ prompt: 'x'.repeat(5000), long: true }, '4.4.4.4'); ok(r.status === 200 && calls[calls.length - 1].input.max_tokens === 1500, '긴 글(long)은 12,000자까지, 답 1,500토큰');
r = await post({ prompt: 'x'.repeat(12001), long: true }, '4.4.4.5'); ok(r.status === 413, 'long 도 12,000자까지');
console.log('pick.test: ' + n + ' ok');
