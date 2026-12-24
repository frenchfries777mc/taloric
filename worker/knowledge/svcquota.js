// 키로 부른 일을 키 주인의 오늘 몫에서 깎는다. 몫은 채팅과 같은 ff-ai 의 사람별 하루 몫이다(로그인 토큰으로 부를 때와 같은 줄).
// Worker 가 주인의 로그인 토큰을 갖고 있지 않아서, ff-ai 의 quota.use 작업을 비밀값(FF_AI_SVC_SECRET, ff-ai 쪽 SVC_SECRET 과 같은 값)으로 부른다.
// 비밀값이 없거나 ff-ai 가 못 받으면 던진다(부른 쪽이 503 으로 닫는다). 키 주인이 아닌 사람의 몫은 건드릴 수 없다: 번호는 키에서 서버가 찾은 것만 쓴다.
const FF_AI_DEFAULT = 'https://ff-ai.frenchfries777mc.workers.dev';
const madeCache = new Map();   // 계정 번호 → { t: 만든 시각(ms), exp }
async function accountMade(env, uid) {
  const hit = madeCache.get(uid);
  if (hit && hit.exp > Date.now()) return hit.t;
  let t = 0;
  try {
    const r = await fetch(String(env.SUPABASE_URL).replace(/\/+$/, '') + '/auth/v1/admin/users/' + encodeURIComponent(uid), { headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY } });
    if (r.ok) { const j = await r.json(); t = Date.parse(j && j.created_at) || 0; }
  } catch (e) { /* 모르면 0: 새 계정 규칙을 적용하지 않는다 */ }
  if (madeCache.size > 2000) madeCache.clear();
  madeCache.set(uid, { t, exp: Date.now() + 10 * 60e3 });
  return t;
}
// mode 'check': 남았는지만 본다. 'charge': 한 번 쓴 값을 깎는다. 돌려주는 값: { ok:true, left } 또는 { ok:false, reason:'day'|'budget' }
export async function ownerQuota(env, uid, mode) {
  const secret = String((env && env.FF_AI_SVC_SECRET) || '');
  if (secret.length < 16) throw new Error('svc');
  const base = String(env.FF_AI_URL || FF_AI_DEFAULT).replace(/\/+$/, '');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(base, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', origin: 'https://taloric.frenchfries777.com', 'x-ff-svc': secret }, body: JSON.stringify({ task: 'quota.use', uid, mode, made: await accountMade(env, uid) }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j && j.ok === true) return { ok: true, left: Number(j.left) };
    if (res.status === 429 && (j.error === 'day' || j.error === 'budget')) return { ok: false, reason: j.error };
    throw new Error('svc ' + res.status);
  } finally { clearTimeout(timer); }
}
