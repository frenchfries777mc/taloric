// 말을 글자로 (/listen): Notepia 의 「발표」가 쓴다. 설치한 앱과 아이폰에서는 브라우저의 음성 인식을 믿을 수 없어서 몇 초짜리 소리를 여기로 보낸다.
// - 로그인한 사람만, Notepia 주소와 로컬 시험에서만(clip.js 와 같은 규칙). 사람당 분당 LISTEN_PER_MIN(120)번. 변수 LISTEN=off 로 끈다.
// - 소리와 글자는 저장하지도 기록하지도 않는다. Workers AI whisper-large-v3-turbo, 소리 1분에 약 47뉴런($0.0005).
// - vad_filter 를 꼭 켠다: 끄면 조용한 소리에서 "다음 영상에서 만나요" 같은 말을 지어낸다. 같은 까닭으로 메모 글을 힌트(initial_prompt)로 주지 않는다(읽지 않은 글을 읽었다고 답한다).
// POST /listen?lang=ko, 본문 = WAV 바이트 → 200 { text } | { error: 까닭 }
import { clipOriginOk } from './clip.js';

const MODEL = '@cf/openai/whisper-large-v3-turbo', MAX_BYTES = 400_000, WAIT = 15000;
const LANGS = new Set(['ko', 'en', 'ja', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'nl', 'pl', 'sv']);
const hits = new Map();
const base64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

export async function listenApi(req, env, deps) {
  const origin = req.headers.get('origin') || '', base = { vary: 'origin', 'cache-control': 'no-store', 'content-type': 'application/json' };
  if (!clipOriginOk(origin)) return new Response(JSON.stringify({ error: 'origin' }), { status: 403, headers: base });
  const cors = { ...base, 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization', 'access-control-max-age': '7200' };
  const say = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: cors }), no = (error, status) => say({ error }, status);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return no('method', 405);
  if (String(env.LISTEN || '').toLowerCase() === 'off' || !env.AI || !env.SUPABASE_URL) return no('off', 503);
  if (parseInt(req.headers.get('content-length') || '0', 10) > MAX_BYTES) return no('big', 413);
  const uid = await deps.authUser(req, env).catch(() => null);
  if (!uid) return no('login', 401);
  const now = Date.now(), recent = (hits.get(uid) || []).filter((t) => now - t < 60000);
  if (recent.length >= (Number(env.LISTEN_PER_MIN) || 120)) return no('rate', 429);
  recent.push(now); if (hits.size > 2000) hits.clear(); hits.set(uid, recent);
  const wav = new Uint8Array(await req.arrayBuffer());
  if (wav.length > MAX_BYTES) return no('big', 413);
  if (wav.length < 100 || String.fromCharCode(...wav.subarray(0, 4), ...wav.subarray(8, 12)) !== 'RIFFWAVE') return no('bad', 400);
  const lang = new URL(req.url).searchParams.get('lang');
  let timer;
  try {
    const out = await Promise.race([env.AI.run(MODEL, { audio: base64(wav), vad_filter: true, ...(LANGS.has(lang) ? { language: lang } : {}) }), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), WAIT); })]);
    return say({ text: String((out && out.text) || '').trim() });
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 160); console.log(JSON.stringify({ listen: 'fail', msg }));
    return no(/4006|neurons|daily free/i.test(msg) ? 'full' : 'fail', /4006|neurons|daily free/i.test(msg) ? 429 : 502);   // full: Workers AI 의 오늘 무료 몫이 찼다
  } finally { clearTimeout(timer); }
}
