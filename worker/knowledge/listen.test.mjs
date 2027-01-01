// 실행: node worker/knowledge/listen.test.mjs   (바깥에 접속하지 않는다) /listen 길: 출처, 로그인, 한도, 크기, 모델에 넘기는 값
import assert from 'node:assert';
import { listenApi } from './listen.js';
import { NOTEPIA_ORIGIN } from './clip.js';
import worker from './worker.js';
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const wav = (len = 2000) => { const b = new Uint8Array(len); b.set(new TextEncoder().encode('RIFF'), 0); b.set(new TextEncoder().encode('WAVE'), 8); return b; };
let k = 0, sent = []; const ai = (fn) => ({ run: async (model, input) => { sent.push([model, input]); return fn(); } }), env = { SUPABASE_URL: 'https://x.supabase.co', AI: ai(() => ({ text: ' 안녕하세요 ' })) };
const req = (body, o = {}) => new Request('https://w.test/listen' + (o.q ?? '?lang=ko'), { method: o.method || 'POST', headers: { origin: o.origin || NOTEPIA_ORIGIN }, body: o.method ? undefined : body });
const call = async (body, o = {}) => { const r = await listenApi(req(body, o), { ...env, ...o.env }, { authUser: async () => (o.uid === undefined ? 'u' + k++ : o.uid) }); return [r.status, await r.json()]; };
eq(await call(wav()), [200, { text: '안녕하세요' }]); eq(sent[0][0], '@cf/openai/whisper-large-v3-turbo'); eq([sent[0][1].language, sent[0][1].vad_filter, 'initial_prompt' in sent[0][1]], ['ko', true, false]); eq(Buffer.from(sent[0][1].audio, 'base64').equals(Buffer.from(wav())), true);
await call(wav(), { q: '?lang=zz' }); eq('language' in sent[1][1], false, '모르는 말이면 모델이 고른다');
eq(await call(new Uint8Array(2000)), [400, { error: 'bad' }]); eq(await call(wav(400_001)), [413, { error: 'big' }]); eq(await call(wav(), { uid: null }), [401, { error: 'login' }]);
eq(await call(wav(), { origin: 'https://evil.example.com' }), [403, { error: 'origin' }]); eq(await call(wav(), { env: { LISTEN: 'off' } }), [503, { error: 'off' }]);
eq(await call(wav(), { env: { AI: ai(() => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); }) } }), [429, { error: 'full' }]); eq(await call(wav(), { env: { AI: ai(() => { throw new Error('x'); }) } }), [502, { error: 'fail' }]);
let last; for (let i = 0; i < 121; i++) last = await call(wav(), { uid: 'same' }); eq(last, [429, { error: 'rate' }]);
let r = await worker.fetch(req(null, { method: 'OPTIONS' }), env, {}); eq([r.status, r.headers.get('access-control-allow-origin')], [204, NOTEPIA_ORIGIN]);
r = await worker.fetch(req(wav()), env, {}); eq(r.status, 401, '토큰이 없으면 로그인 필요');
console.log('listen: ' + n + ' checks ok');
