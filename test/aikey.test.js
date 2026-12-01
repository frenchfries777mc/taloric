'use strict';
// 실행: node test/aikey.test.js   (브라우저·네트워크 없이. 저장소와 암호 키, Anthropic·중계 호출은 가짜)
// AI 키: 모양 검사, 암호화 저장(원문이 저장소에 없음), 끝 4자리만 목록에, 해제, Claude 직접 호출·오류 코드, GPT·Gemini 는 중계로, 비용 어림.
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

const calls = []; let res = null;
global.fetch = async (url, init) => { calls.push({ url: String(url), init: init || {} }); const r = typeof res === 'function' ? res(String(url), init || {}) : res; return new Response(JSON.stringify(r.body || {}), { status: r.status || 200 }); };
const K = require('../js/aikey.js');
global.TALORIC_CONFIG = { knowledgeUrl: 'https://w.test' };
global.TaloricAuth = { token: () => Promise.resolve('tok-123') };

(async () => {
  ok(K.PROVIDERS.map((p) => p.id).join() === 'claude,openai,gemini' && K.provider('claude').direct && !K.provider('openai').direct && K.provider('x') === null, '서비스 목록');
  ok(K.list().length === 0 && !K.has('claude'), '처음엔 비어 있다');
  const KEY = 'sk-ant-api03-ABCDEFGHIJKLMNOP9f2a';
  ok((await K.save('nope', KEY)).error === 'provider' && (await K.save('claude', 'short')).error === 'key' && (await K.save('claude', 'has space ' + 'a'.repeat(20))).error === 'key' && (await K.save('claude', KEY, 'bad model!')).error === 'model' && (await K.save('openai', KEY, '')).error === 'model', '모양이 틀리면 거절(GPT 는 모델 이름이 꼭 필요)');
  ok(calls.length === 0 && K.list().length === 0, '거절하면 아무것도 부르지도 저장하지도 않는다');

  res = { status: 401 };
  ok((await K.save('claude', KEY)).error === 'key' && K.list().length === 0, 'Claude 키가 틀리면 저장 안 함');
  res = () => { throw new TypeError('offline'); };
  ok((await K.save('claude', KEY)).error === 'net' && K.list().length === 0, '인터넷이 끊기면 저장 안 함');
  res = { status: 200, body: { data: [] } }; calls.length = 0;
  ok((await K.save('claude', KEY)).ok === true, 'Claude 키 저장');
  ok(calls[0].url === 'https://api.anthropic.com/v1/models?limit=1' && calls[0].init.headers['x-api-key'] === KEY && calls[0].init.headers['anthropic-dangerous-direct-browser-access'] === 'true', '키 확인은 무료 모델 목록으로, Anthropic 에 직접');
  ok(!JSON.stringify(store).includes(KEY) && !JSON.stringify(store).includes('ABCDEFGHIJ'), '저장소에 키 원문이 없다');
  const l = K.list();
  ok(l.length === 1 && l[0].provider === 'claude' && l[0].last4 === '9f2a' && l[0].model === 'claude-sonnet-5-5' && !JSON.stringify(l).includes('ABCDEF'), '목록에는 끝 4자리와 모델뿐');
  ok((await K.get('claude')).key === KEY && (await K.get('openai')) === null, '꺼내면 원문');
  ok((await K.save('openai', 'AIzaOpenAiKey0123456789', 'gpt-x')).ok && calls.length === 1, 'GPT 는 저장할 때 부르지 않는다(첫 사용 때 확인)');
  ok(K.list().length === 2 && (await K.get('openai')).model === 'gpt-x', 'GPT 키와 모델 저장');
  store[K.META] = store[K.META].replace(/"ct":"[^"]+"/, '"ct":"AAAA"');
  ok((await K.get('claude')) === null, '저장된 글이 망가지면 null(해제하고 다시 연결하면 됨)');
  K.remove('claude'); K.remove('openai');
  ok(K.list().length === 0 && !K.has('claude') && (await K.get('claude')) === null, '해제');

  // 보내기: Claude 직접
  calls.length = 0;
  res = { status: 200, body: { content: [{ type: 'text', text: '안녕' }, { type: 'thinking', text: 'x' }, { type: 'text', text: '하세요' }], usage: { input_tokens: 11, output_tokens: 22 }, stop_reason: 'max_tokens' } };
  let r = await K.send({ provider: 'claude', key: KEY, model: 'claude-sonnet-5-5', prompt: '인사해', maxTokens: 99999 });
  ok(r.ok && r.text === '안녕하세요' && r.usage.out === 22 && r.cut === true, 'Claude 답, 잘림 표시');
  const b = JSON.parse(calls[0].init.body);
  ok(calls[0].url === 'https://api.anthropic.com/v1/messages' && b.max_tokens === 8000 && b.messages[0].content === '인사해' && calls[0].init.headers['x-api-key'] === KEY, 'Claude 호출: 고정 주소, 출력 상한 8000');
  ok(!calls.some((c) => c.url.startsWith('https://w.test')), 'Claude 키는 Taloric 서버로 가지 않는다');
  for (const [st, code] of [[401, 'key'], [403, 'key'], [404, 'model'], [400, 'model'], [429, 'limit'], [500, 'upstream'], [529, 'upstream']]) { res = { status: st }; ok((await K.send({ provider: 'claude', key: KEY, model: 'm1', prompt: 'x' })).error === code, st + ' → ' + code); }
  res = { status: 200, body: { content: [] } }; ok((await K.send({ provider: 'claude', key: KEY, model: 'm1', prompt: 'x' })).error === 'empty', '빈 답');
  res = () => { throw new TypeError('offline'); }; ok((await K.send({ provider: 'claude', key: KEY, model: 'm1', prompt: 'x' })).error === 'net', '끊김');
  ok((await K.send({ provider: 'nope' })).error === 'provider', '모르는 서비스');

  // 보내기: GPT·Gemini 는 중계
  calls.length = 0;
  res = { status: 200, body: { ok: true, text: '답', usage: { in: 1, out: 2 }, cut: false } };
  r = await K.send({ provider: 'openai', key: 'sk-openaikey0123456789', model: 'gpt-x', prompt: 'x', maxTokens: 300 });
  ok(r.ok && r.text === '답' && calls[0].url === 'https://w.test/connections/delegate' && calls[0].init.headers.authorization === 'Bearer tok-123' && JSON.parse(calls[0].init.body).provider === 'openai' && JSON.parse(calls[0].init.body).max_tokens === 300, '중계 호출');
  res = { status: 200, body: { ok: false, error: 'key' } }; ok((await K.send({ provider: 'gemini', key: 'AIzaKey0123456789abc', model: 'g', prompt: 'x' })).error === 'key', '중계가 준 오류 코드');
  res = { status: 429, body: { error: 'rate' } }; ok((await K.send({ provider: 'gemini', key: 'AIzaKey0123456789abc', model: 'g', prompt: 'x' })).error === 'rate', '중계 분당 한도');
  global.TaloricAuth = { token: () => Promise.resolve('') }; ok((await K.send({ provider: 'gemini', key: 'AIzaKey0123456789abc', model: 'g', prompt: 'x' })).error === 'login', '로그인이 없으면 중계 안 함');

  // 비용 어림
  const e = K.estimate('claude-sonnet-5-5', 3000, 4000);
  ok(e.inTok === 3000 && e.outTok === 4000 && Math.abs(e.cost - 0.046) < 1e-9 && e.text === '$0.05', '비용 어림(Sonnet): 입력 3천 출력 4천 토큰');
  ok(K.estimate('claude-haiku-5-5', 100, 100).text === '$0.01 미만' && K.estimate('unknown-model', 100, 100).cost === null && K.estimate('unknown-model', 100, 100).text === '', '싼 것은 1센트 미만, 모르는 모델은 비용 없음');
  ok(K.errText('key').includes('키') && K.errText('zzz').includes('보내지 못'), '오류 글');
  console.log('aikey.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
