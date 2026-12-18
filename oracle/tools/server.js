// Oracle 도구 서버. Taloric 이 대화 중에 꺼내 쓰는 작은 도구 앱을 한 곳에서 돌린다. 127.0.0.1 에서만 듣고, 밖으로는 터널(tools.…)이 연다.
// 새 도구 = tools/<이름>.js 파일 하나(tools/ping.js 가 틀). 이 서버가 모든 도구에 똑같이 해 주는 일:
//   - 요청 인증: Authorization: Bearer <도구 비밀 값> (읽기용 ORACLE_TOKEN 에서 따로 만든 값, 아래 deriveToken) + x-tool-user(사용자 번호의 해시)
//   - 시간 제한: 도구마다 maxMs 가 지나면 끊는다. 본문 크기 제한.
//   - 한도: 도구가 lease() 로 일 하나를 열 때 동시 수·사람별 동시 수·사람별 하루 수를 센다(Worker 쪽 한도 위에 얹은 이중 안전장치).
//   - 내부 주소 차단: 도구가 밖으로 나갈 때는 netguard.js 의 프록시만 쓴다(공개 https 만).
// 실행: ORACLE_TOKEN=... node server.js   (또는 ORACLE_TOOLS_TOKEN=...)
import http from 'node:http';
import crypto from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const PORT = Number(process.env.PORT || 8792);
// Worker 와 Oracle 이 같은 읽기용 비밀 값(ORACLE_TOKEN)에서 같은 방식으로 도구용 비밀 값을 만든다. 새 비밀 값을 옮겨 적을 일이 없다.
export const deriveToken = (base) => crypto.createHmac('sha256', String(base)).update('taloric-tools-v1').digest('hex');
export const tokenOk = (header, token) => {
  const m = /^Bearer (.+)$/.exec(header || '');
  if (!m || !token) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(m[1]).digest(), crypto.createHash('sha256').update(token).digest());
};
const USER = /^[0-9a-f]{16,64}$/;
const NAME = /^[a-z][a-z0-9-]{1,23}$/;

export function createHub({ token, tools, perMin = 600, now = Date.now }) {
  const byName = new Map();
  for (const t of tools) { if (!NAME.test(t.name) || byName.has(t.name)) throw new Error('도구 이름이 이상해요: ' + t.name); byName.set(t.name, t); }
  let win = now(), cnt = 0;
  const limited = () => { const t = now(); if (t - win > 60000) { win = t; cnt = 0; } return ++cnt > perMin; };
  const live = new Map();     // 도구 → { n, users: Map }
  const days = new Map();     // 'YYYY-MM-DD|도구|사용자' → 횟수
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const prune = () => { const d = today(); for (const k of days.keys()) if (!k.startsWith(d)) days.delete(k); };

  const lease = (tool, user) => {
    const lim = tool.limits || {}, st = live.get(tool.name) || { n: 0, users: new Map() };
    live.set(tool.name, st);
    const un = st.users.get(user) || 0, dk = today() + '|' + tool.name + '|' + user, dn = days.get(dk) || 0;
    if (st.n >= (lim.concurrent || 2)) return { ok: false, why: 'busy' };
    if (un >= (lim.perUserConcurrent || 1)) return { ok: false, why: 'user_busy' };
    if (dn >= (lim.perUserDay || 100)) return { ok: false, why: 'limit' };
    st.n++; st.users.set(user, un + 1); days.set(dk, dn + 1); if (days.size > 5000) prune();
    let freed = false;
    return { ok: true, release() { if (freed) return; freed = true; st.n--; const c = (st.users.get(user) || 1) - 1; if (c <= 0) st.users.delete(user); else st.users.set(user, c); } };
  };

  const route = (req) => {
    const m = /^\/t\/([a-z][a-z0-9-]*)(\/[^?]*)?(\?.*)?$/.exec(req.url || '');
    return m ? { name: m[1], path: (m[2] || '/') + (m[3] || '') } : null;
  };
  const makeCtx = (req, tool, user, path, send) => ({
    user, path, send, lease: () => lease(tool, user),
    async readJson(max = 20000) {
      let body = '';
      for await (const c of req) { body += c; if (body.length > max) throw Object.assign(new Error('big'), { status: 413 }); }
      try { return JSON.parse(body || '{}'); } catch (e) { throw Object.assign(new Error('json'), { status: 400 }); }
    }
  });
  const authed = (req) => tokenOk(req.headers.authorization, token) && USER.test(String(req.headers['x-tool-user'] || ''));

  async function handle(req, res) {
    const send = (code, obj) => { if (res.headersSent) return; res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
    if (!tokenOk(req.headers.authorization, token)) return send(401, { error: 'auth' });
    if (req.method === 'GET' && req.url === '/t') return send(200, { tools: [...byName.keys()] });
    if (!authed(req)) return send(401, { error: 'user' });
    if (limited()) return send(429, { error: 'rate' });
    const r = route(req), tool = r && byName.get(r.name);
    if (!tool || !tool.http) return send(404, { error: 'no' });
    const ctx = makeCtx(req, tool, req.headers['x-tool-user'], r.path, send);
    const timer = setTimeout(() => send(504, { error: 'timeout' }), tool.maxMs || 60000);
    res.on('close', () => clearTimeout(timer));
    try { await tool.http(req, res, ctx); }
    catch (e) { send(e && e.status || 500, { error: e && e.status ? e.message : 'tool' }); }
    finally { clearTimeout(timer); }
  }
  function upgrade(req, socket, head) {
    const fail = (code) => { try { socket.end('HTTP/1.1 ' + code + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); } catch (e) { socket.destroy(); } };
    if (!authed(req)) return fail('401 Unauthorized');
    if (limited()) return fail('429 Too Many Requests');
    const r = route(req), tool = r && byName.get(r.name);
    if (!tool || !tool.upgrade) return fail('404 Not Found');
    socket.on('error', () => {});
    Promise.resolve(tool.upgrade(req, socket, head, makeCtx(req, tool, req.headers['x-tool-user'], r.path, () => {}))).catch(() => fail('500 Internal Server Error'));
  }
  const server = http.createServer(handle);
  server.on('upgrade', upgrade);
  server.requestTimeout = 120000; server.headersTimeout = 15000;
  return { server, handle, tools: byName, async close() { for (const t of byName.values()) { try { if (t.close) await t.close(); } catch (e) { /* 끝낼 때의 오류는 무시 */ } } server.close(); server.closeAllConnections && server.closeAllConnections(); } };
}

// tools/ 폴더의 도구를 모두 올린다(_ 로 시작하는 파일은 도구가 아니다). 파일은 `export default (env) => 도구` 를 내보낸다.
export async function loadTools(env = process.env, dir = join(dirname(fileURLToPath(import.meta.url)), 'tools')) {
  const out = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && !x.startsWith('_')).sort()) {
    const m = await import(new URL('./tools/' + f, import.meta.url).href);
    out.push(await m.default(env));
  }
  return out;
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const token = process.env.ORACLE_TOOLS_TOKEN || (process.env.ORACLE_TOKEN ? deriveToken(process.env.ORACLE_TOKEN) : '');
  if (token.length < 32) { console.error('ORACLE_TOKEN(또는 ORACLE_TOOLS_TOKEN)이 필요해요'); process.exit(1); }
  const hub = createHub({ token, tools: await loadTools() });
  hub.server.listen(PORT, '127.0.0.1', () => console.log('oracle tools on 127.0.0.1:' + PORT + ' [' + [...hub.tools.keys()].join(', ') + ']'));
  // 죽을 때 이유를 한 줄 남겨 둔다(ping 의 diag 가 읽어 Worker 로그에 실린다). 안 잡힌 약속(promise) 실패는 서버를 죽이지 않고 기록만 한다.
  const crashFile = (process.env.TOOLS_STATE_DIR || '/var/lib/taloric-tools') + '/lastcrash.json';
  const note = (kind, e) => { try { writeFileSync(crashFile, JSON.stringify({ t: new Date().toISOString(), kind, msg: String(e && e.stack || e).slice(0, 400), up: Math.round(process.uptime()) })); } catch (x) { /* 남기지 못해도 된다 */ } };
  process.on('unhandledRejection', (e) => { note('rejection', e); console.error('unhandledRejection', e); });
  process.on('uncaughtException', (e) => { note('exception', e); console.error('uncaughtException', e); process.exit(1); });
  const bye = async () => { await hub.close(); process.exit(0); };
  process.on('SIGTERM', bye); process.on('SIGINT', bye);
}
