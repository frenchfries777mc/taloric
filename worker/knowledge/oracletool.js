// Oracle 도구 서버(oracle/tools)로 가는 길. Taloric 이 대화 중에 꺼내 쓰는 작은 도구 앱은 모두 이 등록부 한 곳을 거친다.
// 새 도구를 더하는 법: oracle/tools/tools/<이름>.js 를 만들고, 아래 TOOLS 에 같은 이름을 한 줄 더한다. 인증·시간 제한·한도는 이 파일과 서버가 똑같이 해 준다.
//
// 요청 인증: Authorization: Bearer <도구 비밀 값> + x-tool-user(사용자 번호의 SHA-256 앞 32자, 서버가 사람별 동시·하루 한도를 세는 데 쓴다. 번호 자체는 보내지 않는다).
// 도구 비밀 값은 새로 옮겨 적을 필요 없이 읽기용 ORACLE_TOKEN 에서 HMAC 으로 만든다(oracle/tools/server.js 의 deriveToken 과 같다). ORACLE_TOOLS_TOKEN 이 있으면 그것을 쓴다.
// 주소: ORACLE_TOOLS_URL (https:// 만). 둘 중 하나라도 없으면 "Oracle 도구 없음"이라 부르는 쪽이 알아서 다른 길(예: Cloudflare 브라우저)로 간다.
export const TOOLS = {
  ping: { label: '연결 확인', timeoutMs: 4000 },
  browser: { label: '서버 브라우저', timeoutMs: 10000 },
  run: { label: '코드 실행 확인', timeoutMs: 6500 },
  acct: { label: '전용 계정', timeoutMs: 8000 },
  llm: { label: 'Oracle 모델', timeoutMs: 290000 }   // Taloric Finch: 답이 스트림으로 오는 동안 이 시간까지 기다린다
};
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

export function toolsBase(env) {
  let u = String((env && env.ORACLE_TOOLS_URL) || '').trim().replace(/\/+$/, '');
  // 변수를 따로 안 넣어도 서고 주소(https://kb.도메인)가 있으면 같은 터널의 https://tkit.도메인 을 쓴다(Cloudflare 설정 없이 켜지게)
  if (!u) { const m = /^https:\/\/kb\.([^\s/]+)\/*$/.exec(String((env && env.ORACLE_URL) || '').trim()); if (m) u = 'https://tkit.' + m[1]; }
  return /^https:\/\/[^\s/]+$/.test(u) ? u : '';
}
export async function toolsToken(env) {
  if (env.ORACLE_TOOLS_TOKEN) return String(env.ORACLE_TOOLS_TOKEN);
  if (!env.ORACLE_TOKEN) return '';
  const k = await crypto.subtle.importKey('raw', enc.encode(String(env.ORACLE_TOKEN)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode('taloric-tools-v1')));
}
export const toolsOn = (env) => !!(toolsBase(env) && (env.ORACLE_TOOLS_TOKEN || env.ORACLE_TOKEN));
export async function userHash(uid) { return hex(await crypto.subtle.digest('SHA-256', enc.encode('taloric-tool|' + uid))).slice(0, 32); }

// 한 번의 요청. 시간이 넘으면 끊는다. 실패는 { ok:false, err } 로 돌려주고 던지지 않는다.
export async function toolFetch(env, name, path, init, uid) {
  const t = TOOLS[name];
  if (!t || !toolsOn(env)) return { ok: false, err: 'off' };
  const isWs = !!(init && init.headers && new Headers(init.headers).get('upgrade'));
  const { timeoutMs, ...rest } = init || {};   // timeoutMs: 이 한 번만 도구 기본 시간 대신 쓴다(전용 계정 로그인은 오래 걸린다)
  init = rest;
  const headers = new Headers((init && init.headers) || {});
  headers.set('authorization', 'Bearer ' + await toolsToken(env));
  headers.set('x-tool-user', await userHash(uid || 'anon'));
  try {
    const r = await fetch(toolsBase(env) + '/t/' + name + path, { ...(init || {}), headers, ...(isWs ? {} : { signal: AbortSignal.timeout(timeoutMs || t.timeoutMs) }) });
    return { ok: true, r };
  } catch (e) { return { ok: false, err: 'net', msg: String(e && e.message || e).slice(0, 100) }; }
}
// JSON 한 번 부르고 JSON 으로 받는 도구(ping 같은) 용: { ok, status, body }
export async function callTool(env, name, body, uid) {
  const x = await toolFetch(env, name, '/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }, uid);
  if (!x.ok) return x;
  let j = null; try { j = await x.r.json(); } catch (e) { /* 본문 없음 */ }
  return { ok: x.r.status === 200, status: x.r.status, body: j };
}
// cdp.js 가 Cloudflare 의 바인딩(env.BROWSER)에 하던 fetch 를 그대로 받아 Oracle 의 browser 도구로 보내는 바인딩 모양 개체.
export function oracleBrowser(env, uid) {
  return {
    async fetch(url, init) {
      const u = new URL(url);
      const x = await toolFetch(env, 'browser', u.pathname + u.search, u.searchParams.get('site') ? { ...(init || {}), timeoutMs: 70000 } : init, uid);
      if (!x.ok) throw new Error('oracle ' + x.err);
      return x.r;
    }
  };
}
