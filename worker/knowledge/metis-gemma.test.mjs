// 실행: node worker/knowledge/metis-gemma.test.mjs   (Metis = Gemma 4: 기본은 생각 끔, 계산·추론만 켬, 오류면 라마로. Workers AI 는 가짜)
import assert from 'node:assert';
import w, { metisModel, METIS_MODEL, metisInput, metisVisionInput, needsThink, chatPrompt, resetLoraDown } from './worker.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
let calls = [], impl;
const enc = new TextEncoder();
const sse = (parts) => new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close(); } });
const env = (extra) => ({ AI: { async run(model, input) { calls.push({ model, input }); return impl(model, input); } }, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', ...(extra || {}) });
const O = 'https://frenchfries777.com';
let ipn = 0;
const post = (path, body, e) => w.fetch(new Request('https://k.test/' + path, { method: 'POST', headers: { origin: O, 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.' + (++ipn) }, body: JSON.stringify(body) }), e || env(), {});
const frames = async (res) => (await res.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));
const R = [{ title: '요금', heading: '입장권', url: 'https://frenchfries777.com/wiki/#a', category: '게임', text: '입장권은 4,000원이에요.' }];
const delta = (t) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: t } }] }) + '\n\n';
const isThinkCall = (i) => i.max_tokens === 3 && i.temperature === 0;

(async () => {
  ok(metisModel({}) === METIS_MODEL && /gemma-4/.test(METIS_MODEL), '기본 Metis 는 Gemma 4');
  ok(metisModel({ METIS_MODEL: 'llama' }) === null && metisModel({ METIS_MODEL: 'OFF' }) === null, 'llama/off 는 예전 길');
  ok(metisModel({ METIS_MODEL: '@cf/x/y' }) === '@cf/x/y' && metisModel({ METIS_MODEL: 'a b' }) === METIS_MODEL, '변수로 모델 바꿈, 이상한 값은 기본');

  // 입력 모양
  const built = chatPrompt('입장권 얼마예요?', R, [{ role: 'user', text: '안녕' }, { role: 'assistant', text: '안녕하세요' }]);
  let inp = metisInput('입장권 얼마예요?', built, [{ role: 'user', text: '안녕' }, { role: 'assistant', text: '안녕하세요' }], false, false);
  ok(inp.messages[0].role === 'system' && !inp.messages[0].content.includes('줄로 적어') && inp.messages.length === 4 && inp.messages[3].content.includes('[자료]') && inp.messages[3].content.includes('입장권은 4,000원이에요.'), '시스템 + 앞 대화 + 자료 붙인 질문');
  ok(inp.stream === true && inp.chat_template_kwargs.enable_thinking === false && inp.max_tokens === 500, '기본: 스트림, 생각 끔');
  inp = metisInput('q', built, [], false, true);
  ok(inp.chat_template_kwargs.enable_thinking === true && inp.max_tokens >= 3000, '생각 켬: 토큰 넉넉히');
  ok(metisInput('q', built, [], true, false).max_tokens === 4000, '파일 모드 토큰');
  const vi = metisVisionInput([{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }], 'data:image/jpeg;base64,AAAA', 99);
  ok(vi.messages[0].content === 'S' && vi.messages[1].content[0].text === 'U' && vi.messages[1].content[1].image_url.url === 'data:image/jpeg;base64,AAAA' && vi.chat_template_kwargs.enable_thinking === false, '사진 입력 모양');

  // 생각 판정: 1 이면 켬, 0 이면 끔, 오류·느림이면 끔, 한도면 던짐
  calls = []; impl = async () => ({ choices: [{ message: { content: '1' } }] });
  ok(await needsThink(env(), '17 곱하기 23은?') === true, '1 → 켬');
  ok(calls.length === 1 && calls[0].input.chat_template_kwargs.enable_thinking === false, '판정 자체는 생각 없이');
  calls = []; ok(await needsThink(env(), '17 곱하기 23은?') === true && calls.length === 0, '같은 질문은 다시 안 묻는다');
  impl = async () => ({ choices: [{ message: { content: '0' } }] });
  ok(await needsThink(env(), '안녕') === false, '0 → 끔');
  impl = async () => { throw new Error('boom'); };
  ok(await needsThink(env(), '오류 질문') === false, '오류 → 끔');
  impl = async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); };
  let threw = false; try { await needsThink(env(), '한도 질문'); } catch (e) { threw = true; }
  ok(threw, '한도 오류는 올려 보냄');

  // /answer 기본 길: Gemma, 생각 끔
  calls = []; impl = async (m, i) => (isThinkCall(i) ? { choices: [{ message: { content: '0' } }] } : sse([delta('입장권은 '), delta('4,000원이에요.'), 'data: [DONE]\n\n']));
  let res = await post('answer', { q: '입장권 얼마예요?', results: R });
  let fr = await frames(res);
  ok(res.status === 200 && fr.filter((f) => f.t).map((f) => f.t).join('') === '입장권은 4,000원이에요.' && fr[fr.length - 1].done === true, 'Gemma 스트림 답: ' + JSON.stringify(fr));
  const ans = calls.filter((c) => !isThinkCall(c.input));
  ok(ans.length === 1 && ans[0].model === METIS_MODEL && ans[0].input.messages && !ans[0].input.raw && !ans[0].input.lora && ans[0].input.chat_template_kwargs.enable_thinking === false, '답 호출: messages, LoRA 없음, 생각 끔');

  // 계산·추론이면 생각 켬, 생각 글은 th 로 따로
  calls = []; impl = async (m, i) => (isThinkCall(i) ? { choices: [{ message: { content: '1' } }] } : sse(['data: ' + JSON.stringify({ choices: [{ delta: { reasoning: '3 곱하기 1200…' } }] }) + '\n\n', delta('1,400원이에요.')]));
  fr = await frames(await post('answer', { q: '사과 3개 개당 1,200원, 5,000원 내면 거스름돈은?', results: [] }));
  ok(calls.filter((c) => !isThinkCall(c.input)).pop().input.chat_template_kwargs.enable_thinking === true, '마지막 답 호출은 생각 켬(빠른 호출은 버림)');
  ok(fr.some((f) => f.th) && fr.filter((f) => f.t).map((f) => f.t).join('') === '1,400원이에요.', '생각 글은 th, 답은 t: ' + JSON.stringify(fr));

  // 파일 모드는 판정 없이 생각 끔
  calls = []; impl = async () => sse([delta('ok')]);
  await post('answer', { q: '계산기 만들어 줘', results: [], file: 1 });
  ok(!calls.some((c) => isThinkCall(c.input)) && calls[0].input.chat_template_kwargs.enable_thinking === false && calls[0].input.max_tokens === 4000, '파일 모드');

  // Gemma 오류(한도 아님) → 라마 길로
  calls = []; resetLoraDown();
  impl = async (m, i) => { if (m === METIS_MODEL) { if (isThinkCall(i)) return { choices: [{ message: { content: '0' } }] }; throw new Error('5xx boom'); } return sse(['data: {"response":"라마 답"}\n\n']); };
  fr = await frames(await post('answer', { q: '입장권 얼마예요?', results: R }));
  ok(fr.filter((f) => f.t).map((f) => f.t).join('') === '라마 답' && calls.some((c) => c.model !== METIS_MODEL && c.input.raw), 'Gemma 오류면 라마로 이어감');

  // 한도면 다시 부르지 않는다
  calls = []; impl = async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); };
  res = await post('answer', { q: '입장권 얼마예요?', results: R });
  ok(res.status === 502 && calls.length === 1, '한도: 한 번만 부르고 aidaily: ' + calls.length);

  // METIS_MODEL=llama 면 예전 길
  calls = []; impl = async () => sse(['data: {"response":"예전"}\n\n']);
  fr = await frames(await post('answer', { q: '질문', results: [] }, env({ METIS_MODEL: 'llama' })));
  ok(calls.length === 1 && calls[0].input.raw === true && fr.some((f) => f.t === '예전'), 'llama 로 두면 예전 길');

  // /pick: Gemma(생각 끔), 실패하면 라마
  calls = []; impl = async () => ({ choices: [{ message: { content: 'YES' } }] });
  let pj = await (await post('pick', { prompt: '맞으면 YES' })).json();
  ok(pj.text === 'YES' && calls.length === 1 && calls[0].model === METIS_MODEL && calls[0].input.chat_template_kwargs.enable_thinking === false, 'pick 은 Gemma');
  calls = []; impl = async (m) => { if (m === METIS_MODEL) throw new Error('boom'); return { response: 'NO' }; };
  pj = await (await post('pick', { prompt: '맞으면 YES' })).json();
  ok(pj.text === 'NO' && calls.length === 2, 'pick Gemma 실패 → 라마');
  calls = []; impl = async () => ({ response: 'F' });
  pj = await (await post('pick', { prompt: 'x', model: 'fledge' })).json();
  ok(pj.text === 'F' && calls.length === 1 && calls[0].model !== METIS_MODEL, 'Fledge 고르면 Gemma 안 부름');

  console.log('metis-gemma.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
