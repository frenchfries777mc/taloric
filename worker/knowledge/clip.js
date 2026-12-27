// 웹페이지 원문 가져오기 (/clip): Notepia 의 「웹페이지 담기」가 쓴다. 브라우저는 다른 사이트를 직접 못 읽어서 여기서 대신 받아 그대로 넘기고, 본문 고르기는 Notepia 화면이 한다.
// - 로그인한 사람만, Notepia 주소(NOTEPIA_ORIGIN)와 로컬 시험에서만. 사람당 분당 CLIP_PER_MIN(10)번. AI 도 검색 키도 쓰지 않고, 글은 저장하지 않는다. 변수 CLIP=off 로 끈다.
// - 주소 검사·이동마다 다시 검사·robots.txt 는 webread.js 와 같은 규칙. 크기는 3MB 까지(넘으면 앞부분만).
// - 답은 글자 모양을 풀지 않은 바이트 그대로 준다. 이 주소에서 남의 HTML 이 화면으로 열리지 않게 형식은 늘 octet-stream 이다.
// POST /clip { url } → 200 본문 바이트 + x-page-url(이동한 뒤의 주소), x-page-type(원래 content-type) | { error: 까닭 }
import { urlOk } from './webrun.js';
import { fetchOnce, robotsOk } from './webread.js';

export const NOTEPIA_ORIGIN = 'https://notepia.frenchfries777.com';
const MAX_BYTES = 3_000_000, PAGE = /^\s*(text\/(html|plain)|application\/xhtml\+xml)\b/i;
const hits = new Map();

export const clipOriginOk = (o) => o === NOTEPIA_ORIGIN || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '');

export async function clipApi(req, env, deps) {
  const origin = req.headers.get('origin') || '', base = { vary: 'origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (!clipOriginOk(origin)) return new Response(JSON.stringify({ error: 'origin' }), { status: 403, headers: { ...base, 'content-type': 'application/json' } });
  const cors = { ...base, 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization', 'access-control-expose-headers': 'x-page-url,x-page-type' };
  const no = (error, status) => new Response(JSON.stringify({ error }), { status, headers: { ...cors, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return no('method', 405);
  if (String(env.CLIP || '').toLowerCase() === 'off' || !env.SUPABASE_URL) return no('off', 503);
  if (parseInt(req.headers.get('content-length') || '0', 10) > 4000) return no('bad', 413);
  const uid = await deps.authUser(req, env).catch(() => null);
  if (!uid) return no('login', 401);
  const now = Date.now(), recent = (hits.get(uid) || []).filter((t) => now - t < 60000);
  if (recent.length >= (Number(env.CLIP_PER_MIN) || 10)) return no('rate', 429);
  recent.push(now); if (hits.size > 2000) hits.clear(); hits.set(uid, recent);
  const b = await req.json().catch(() => null), url = urlOk(String((b && b.url) || '').trim().replace(/^http:\/\//i, 'https://').replace(/#.*$/, ''));
  if (!url) return no('blocked', 422);
  const robots = new Map();
  const r = await fetchOnce(url, deps, { max: MAX_BYTES, check: (u) => robotsOk(u, deps, robots).catch(() => false) });
  console.log(JSON.stringify({ clip: r.ok ? 'ok' : r.reason }));   // 주소는 남기지 않는다
  if (!r.ok) return no(r.reason, 422);
  if (r.ctype && !PAGE.test(r.ctype)) return no('type', 422);
  return new Response(r.bytes, { headers: { ...cors, 'content-type': 'application/octet-stream', 'x-page-url': r.finalUrl, 'x-page-type': (r.ctype || 'text/html').replace(/[^\x20-\x7e]/g, '').slice(0, 200) } });
}
