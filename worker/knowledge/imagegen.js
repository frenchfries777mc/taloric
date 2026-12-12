// 그림 만들기 (POST /image). 글로 설명한 그림을 Workers AI 의 flux-1-schnell 로 한 장 만들어 base64 JPEG 로 돌려준다.
// 영어 그림 설명(프롬프트)을 쓰는 일과 "이 부탁을 그려도 되나"의 판단은 화면의 하이쿠가 하고(js/imagegen.js), 이 파일은 그림 한 장의 일만 한다.
// 안전장치:
// - 로그인한 사람만. 한 사람 하루 IMAGE_USER_DAY(5)장, 서비스 전체 하루 IMAGE_DAY_MAX(40)장(SQL 0049 taloric_image_hit). 관리자는 사람 한도에서 빠진다. IMAGE=off 로 끈다.
//   한 장은 약 58 뉴런($0.0006)이라 전체 40장이면 하루 약 2,300 뉴런이다. Workers AI 무료 몫(하루 10,000 뉴런, 채팅과 같이 씀) 안이고, 넘어도 하루 3센트 아래다.
// - 그림 모델이 실패하면 센 한 장을 돌려준다(taloric_image_refund). 실패해도 사람 한도가 줄지 않는다.
// - 설명 글과 만든 그림은 서버에 저장하지 않는다(표에는 날짜·사용자·장수뿐). 그림은 화면이 이 브라우저에만 둔다.
// - 서버에서도 한 번 더 거른다: 성적·아동·잔인한 것으로 보이는 영어 낱말이 설명에 있으면 만들지 않는다(화면 하이쿠가 먼저 거절하지만 직접 부르는 길을 막는다).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL = '@cf/black-forest-labs/flux-1-schnell';
const num = (v, d) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : d; };
const hits = new Map();
const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const BAD = /\b(nude|naked|nsfw|porn\w*|erotic|sex(?:ual|y)?|genital\w*|breasts?|nipples?|lingerie|fetish|rape|loli\w*|shota|underage|child(?:ren)?|kids?|toddlers?|minors?|boys?|girls?|schoolgirls?|schoolboys?|gore|gory|beheading|dismember\w*|mutilat\w*|corpse|suicide|self[- ]harm|nazi|swastika)\b/i;

export function cleanPrompt(p) {
  return String(p == null ? '' : p).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1000);
}
export function blocked(p) { return BAD.test(String(p || '')); }

// 모델이 돌려준 값 → base64 글. 글, 바이트, 바이트 조각 모두 받는다. 못 읽으면 ''.
export function toBase64(out) {
  let v = out && typeof out === 'object' && !(out instanceof Uint8Array) && !(out instanceof ArrayBuffer) ? out.image : out;
  if (typeof v === 'string') return v.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (v instanceof ArrayBuffer) v = new Uint8Array(v);
  if (v instanceof Uint8Array) {
    let s = ''; for (let i = 0; i < v.length; i += 0x8000) s += String.fromCharCode.apply(null, v.subarray(i, i + 0x8000));
    return btoa(s);
  }
  return '';
}
const mimeOf = (b64) => (b64.startsWith('iVBOR') ? 'image/png' : b64.startsWith('UklGR') ? 'image/webp' : 'image/jpeg');

export async function imageApi(req, env, parts, deps) {
  const { reply, authUser, rest, isAdmin } = deps;
  if (String(env.IMAGE || '').toLowerCase() === 'off' || !env.AI) return reply(req, { error: 'off' }, 503);
  if (parts.length !== 1 || req.method !== 'POST') return reply(req, { error: 'method' }, 405);
  const now = Date.now(), ip = req.headers.get('cf-connecting-ip') || 'x';
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= num(env.IMAGE_PER_MIN, 10)) return reply(req, { error: 'rate' }, 429);
  recent.push(now); hits.set(ip, recent); if (hits.size > 2000) hits.clear();
  if (parseInt(req.headers.get('content-length') || '0', 10) > 4000) return reply(req, { error: 'big' }, 413);
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  const prompt = cleanPrompt(b && b.prompt);
  if (prompt.length < 3) return reply(req, { error: 'bad' }, 400);
  let uid; try { uid = await authUser(req, env); } catch (e) { return reply(req, { error: 'auth' }, 502); }
  if (!uid || !UUID.test(uid)) return reply(req, { error: 'login' }, 401);
  if (blocked(prompt)) return reply(req, { ok: false, err: 'blocked' });

  let hit;
  try {
    const admin = await isAdmin(env, uid);
    hit = await rest(env, 'rpc/taloric_image_hit', { method: 'POST', body: { p_user: uid, p_user_max: admin ? 100000 : Math.floor(num(env.IMAGE_USER_DAY, 5)), p_total_max: Math.floor(num(env.IMAGE_DAY_MAX, 40)) } });
  } catch (e) { return reply(req, { error: 'setup' }, 503); }
  if (!hit || hit.ok !== true) return reply(req, { error: 'limit', reason: hit && hit.reason === 'total' ? 'total' : 'user' }, 429);

  const T0 = Date.now();
  let b64 = '';
  try {
    const out = await within(Promise.resolve(env.AI.run(MODEL, { prompt, steps: 4 })), num(env.IMAGE_MS, 45000));
    b64 = toBase64(out);
  } catch (e) { console.log(JSON.stringify({ image: 'fail', msg: String((e && e.message) || e).slice(0, 160) })); }
  if (!b64 || b64.length < 200 || b64.length > 4000000) {
    rest(env, 'rpc/taloric_image_refund', { method: 'POST', body: { p_user: uid } }).catch(() => {});
    return reply(req, { ok: false, err: 'fail' }, 502);
  }
  console.log(JSON.stringify({ image: 'ok', ms: Date.now() - T0, kb: Math.round(b64.length * 0.75 / 1024), day: hit.user_n }));
  return reply(req, { ok: true, image: b64, mime: mimeOf(b64), left: Math.max(0, Math.floor(num(env.IMAGE_USER_DAY, 5)) - (hit.user_n || 0)) });
}
