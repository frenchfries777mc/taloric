// 저장된 전용 계정이 사이트 로그인에서 통하는지 브라우저 없이 확인한다(Supabase 로그인 사이트용). 비밀번호는 이 서버 안에서 로그인 요청에만 쓰고 돌려주지 않는다.
// 돌려주는 값은 고정된 낱말뿐: 'ok'(로그인됨) | 'bad_pw'(그 아이디는 있는데 비밀번호가 안 맞음) | 'no_user'(그런 아이디가 없음) | 'unknown'(확인 못 함: 접속 실패·횟수 제한·2단계 인증 등)
// recipe.check = { url:'https://….supabase.co', key:'공개 키', domains:['아이디 뒤에 붙는 이름', …] } — 사이트 로그인 창(games/ff-auth.js)이 하는 방식 그대로: 아이디는 소문자·숫자·밑줄만 남겨 아이디@이름 으로 바꾼다.
export const localPart = (u) => String(u == null ? '' : u).toLowerCase().replace(/[^a-z0-9_]/g, '');

export async function checkLogin(recipe, creds, fetchFn = fetch) {
  const C = recipe && recipe.check;
  if (!C || !creds) return 'unknown';
  const local = localPart(creds.user);
  if (!local) return 'no_user';
  const H = { apikey: C.key, 'content-type': 'application/json' };
  let sawBad = false;
  for (const d of C.domains) {
    let r;
    try { r = await fetchFn(C.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: H, body: JSON.stringify({ email: local + '@' + d, password: String(creds.pass) }), signal: AbortSignal.timeout(5000) }); }
    catch (e) { return 'unknown'; }
    if (r.status === 200) return 'ok';
    if (r.status === 400) { sawBad = true; continue; }
    return 'unknown';   // 429 횟수 제한 등
  }
  if (!sawBad) return 'unknown';
  try {
    const q = await fetchFn(C.url + '/rest/v1/profiles?select=id&limit=1&username=ilike.' + encodeURIComponent(local.replace(/[\\%_]/g, (c) => '\\' + c)), { headers: { apikey: C.key, Authorization: 'Bearer ' + C.key } });
    if (q.status !== 200) return 'unknown';
    const j = await q.json();
    return Array.isArray(j) && j.length ? 'bad_pw' : 'no_user';
  } catch (e) { return 'unknown'; }
}
