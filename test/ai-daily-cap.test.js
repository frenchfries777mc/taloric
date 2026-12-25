'use strict';
// 실행: node test/ai-daily-cap.test.js   (하루 무료 뉴런 한도 4006: Fledge 에서 막히면 Metis 로 이어 가지 않고 짧은 코드로 끝낸다)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const W = await import('../worker/knowledge/worker.js');
  const cap = new Error('4006: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare\'s Workers Paid plan if you would like to continue usage.');
  ok(W.isDailyCap(cap) && !W.isDailyCap(new Error('3040: capacity temporarily exceeded')) && !W.isDailyCap(new Error('timeout')), '4006 만 하루 한도로 본다');
  const calls = [];
  const env = { AI: { run: (m) => { calls.push(m); return Promise.reject(cap); } }, CHAT_MODEL: 'base', SUPABASE_URL: 'https://s.test', SUPABASE_SERVICE_KEY: 'k' };
  for (const model of ['fledge', undefined]) {
    calls.length = 0;
    const body = { q: '입장권 얼마예요?', results: [{ title: 'a', heading: 'b', url: 'https://x.test', text: '입장권은 4,000원이에요.' }] };
    if (model) body.model = model;
    const res = await W.default.fetch(new Request('https://k.test/answer', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://taloric.frenchfries777.com' }, body: JSON.stringify(body) }), env, { waitUntil() {} });
    const j = await res.json().catch(() => ({}));
    ok(res.status === 502 && j.error === 'aidaily', (model || 'metis') + ': 한도면 aidaily 로 끝낸다: ' + res.status + ' ' + JSON.stringify(j));
    ok(calls.length === 1, (model || 'metis') + ': 같은 한도에 다시 부르지 않는다: ' + calls.join());
  }
  // localhost 에서 온 AI 요청은 AI 를 부르지 않고 막는다(시험이 실서비스 한도를 먹지 않게)
  for (const path of ['answer', 'pick']) {
    calls.length = 0;
    const res = await W.default.fetch(new Request('https://k.test/' + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:4321' }, body: JSON.stringify({ q: '입장권', prompt: 'x', results: [] }) }), env, { waitUntil() {} });
    ok(res.status === 403 && calls.length === 0, 'localhost 의 /' + path + ' 는 AI 를 안 부르고 403: ' + res.status + ' ' + calls.length);
  }
  console.log('ai-daily-cap ok:', n);
})().catch((e) => { console.error(e); process.exit(1); });
