// 도구 「browser」: 서버 브라우저의 손. Cloudflare Browser Run 대신 이 서버의 헤드리스 크롬을 쓴다.
// Worker 의 cdp.js 가 Cloudflare 와 하던 대화를 그대로 받는다: POST /v1/devtools/browser?keep_alive=ms 로 세션을 얻고,
// GET /v1/devtools/browser/<세션> (웹소켓)으로 이어 붙으면 크롬의 CDP 를 그대로 중계한다. 연결을 끊어도 keep_alive 동안은 크롬이 남아 다음 단계가 이어 붙는다.
// 세션 하나 = 크롬 하나(새 임시 프로필, 쿠키·로그인 없음, 끝나면 폴더째 지움). 사람 사이에 아무것도 공유하지 않는다.
// 전용 계정: POST 에 ?site=<이름> 이 붙으면 크롬을 띄운 직후 이 서버 안에서 그 사이트의 Taloric 전용 계정으로 먼저 로그인해 두고(비밀번호는 금고에서 읽어 로그인 칸에만 넣는다) 세션을 돌려준다.
// 로그인이 안 되면(캡차·2단계 인증·틀린 비밀번호) 세션을 만들지 않고 acct_login 으로 답한다. 이 세션도 매번 새 임시 프로필이라 쿠키가 다른 세션과 섞이지 않는다.
// 안전: 크롬은 netguard 프록시로만 밖에 나간다(공개 https 443 만). 로컬·사설·메타데이터 주소는 프록시가 막고, 크롬이 프록시를 건너뛰지 못하게 loopback 우회도 끈다.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createGuardProxy } from '../netguard.js';
import { SITES } from '../sites/index.js';
import { vaultFor } from '../vault.js';
import { loginWith } from '../acct-login.js';

const clamp = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(Math.max(x, lo), hi) : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function chromePath(env) {
  if (env.CHROME_PATH) return env.CHROME_PATH;
  const { chromium } = await import('playwright-core');
  return chromium.executablePath();
}

export default async function makeBrowser(env = process.env, deps = {}) {
  const maxLife = clamp(env.TOOLS_BROWSER_MAX_MS, 30000, 1800000, 480000);   // 한 세션의 최대 수명(기본 8분)
  const proxy = deps.proxy || createGuardProxy();
  let proxyPort = 0;
  const sessions = new Map();
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  // 크롬 세션 폴더(쿠키가 든다)는 금고와 같은 상태 폴더 밑에 둔다: 코드 실행 도구(run)의 샌드박스가 이 폴더를 통째로 빈 곳으로 덮어서 못 보게 한다. 없으면 임시 폴더.
  const stateDir = deps.stateDir || env.TOOLS_STATE_DIR || '/var/lib/taloric-tools';
  const chromeBase = () => { try { const d = join(stateDir, 'chrome'); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; } catch (e) { return tmpdir(); } };
  const vault = deps.vault || vaultFor(env);
  const sites = deps.sites || SITES;
  const loginMs = clamp(env.TOOLS_ACCT_LOGIN_MS, 5000, 60000, 25000);
  const extra = String(env.TOOLS_CHROME_ARGS || '').split(/\s+/).filter(Boolean);   // 예: --no-sandbox (샌드박스를 못 쓰는 서버에서만)

  function end(s) {
    if (s.dead) return; s.dead = true;
    clearTimeout(s.idle); clearTimeout(s.life);
    sessions.delete(s.id);
    try { if (s.client) s.client.close(); } catch (e) { /* 이미 닫힘 */ }
    try { if (s.up) s.up.close(); } catch (e) { /* 이미 닫힘 */ }
    try { process.kill(-s.proc.pid, 'SIGKILL'); } catch (e) { try { s.proc.kill('SIGKILL'); } catch (e2) { /* 이미 끝남 */ } }
    try { rmSync(s.dir, { recursive: true, force: true }); } catch (e) { /* 임시 폴더라 남아도 재부팅 때 사라진다 */ }
    s.lease.release();
  }
  const armIdle = (s) => { clearTimeout(s.idle); s.idle = setTimeout(() => end(s), s.keepMs); };

  // 방금 띄운 크롬에 Playwright 로 잠깐 붙어 로그인만 하고 떼어 낸다(크롬은 그대로 남는다)
  async function loginSession(s, recipe, creds) {
    let b;
    try {
      const { chromium } = await import('playwright-core');
      b = await chromium.connectOverCDP('ws://127.0.0.1:' + s.port + s.wsPath, { timeout: 15000 });
      const cx = b.contexts()[0] || await b.newContext();
      const page = cx.pages()[0] || await cx.newPage();
      return await loginWith(page, recipe, creds, { timeout: loginMs });
    } catch (e) { return { ok: false, why: 'failed' }; }
    finally { if (b) { try { await b.close(); } catch (e) { /* 이미 끊김 */ } } }
  }

  async function start(ctx, keepMs, site) {
    let recipe = null, creds = null;
    if (site) {
      recipe = Object.prototype.hasOwnProperty.call(sites, site) ? sites[site] : null;
      if (!recipe) return { error: 'no_site' };
      creds = vault.get(site);
      if (!creds) return { error: 'no_acct' };
    }
    const l = ctx.lease();
    if (!l.ok) return { error: l.why };
    let dir = '', proc;
    try {
      if (!proxyPort) proxyPort = await proxy.listen();
      dir = mkdtempSync(join(chromeBase(), 'tl-chrome-'));
      const args = ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir,
        '--proxy-server=http://127.0.0.1:' + proxyPort, '--proxy-bypass-list=<-loopback>',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic',
        '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--disable-background-networking', '--disable-sync',
        '--no-first-run', '--no-default-browser-check', '--mute-audio', '--password-store=basic', '--use-mock-keychain', ...extra, 'about:blank'];
      proc = spawn(await chromePath(env), args, { detached: true, stdio: 'ignore' });
      proc.on('error', () => {});
      const s = { id: 'o_' + crypto.randomBytes(12).toString('hex'), user: ctx.user, proc, dir, keepMs, lease: l, port: 0, wsPath: '', client: null, up: null, dead: false };
      proc.on('exit', () => end(s));
      const f = join(dir, 'DevToolsActivePort');
      for (let i = 0; i < 100 && !s.port; i++) {
        if (s.dead) throw new Error('chrome exited');
        if (existsSync(f)) { const [p, w] = readFileSync(f, 'utf8').split('\n'); if (Number(p) > 0 && w) { s.port = Number(p); s.wsPath = w.trim(); } }
        if (!s.port) await sleep(100);
      }
      if (!s.port) throw new Error('no devtools port');
      sessions.set(s.id, s);
      s.life = setTimeout(() => end(s), maxLife); armIdle(s);
      if (recipe) {
        const r = await loginSession(s, recipe, creds);
        if (!r.ok) { console.log(JSON.stringify({ acct: 'login', site, ok: 0, why: r.why })); end(s); return { error: 'acct_login', why: r.why }; }
        console.log(JSON.stringify({ acct: 'login', site, ok: 1 }));
      }
      return { sessionId: s.id };
    } catch (e) {
      if (proc) { try { process.kill(-proc.pid, 'SIGKILL'); } catch (e2) { try { proc.kill('SIGKILL'); } catch (e3) { /* 이미 끝남 */ } } }
      if (dir) { try { rmSync(dir, { recursive: true, force: true }); } catch (e2) { /* 무시 */ } }
      l.release();
      return { error: 'launch' };
    }
  }

  return {
    name: 'browser', maxMs: 90000, limits: { concurrent: clamp(env.TOOLS_BROWSER_MAX, 1, 8, 2), perUserConcurrent: 2, perUserDay: clamp(env.TOOLS_BROWSER_USER_DAY, 1, 1000, 40) },
    sessions,
    async http(req, res, ctx) {
      const u = new URL('http://x' + ctx.path);
      if (req.method === 'POST' && u.pathname === '/v1/devtools/browser') {
        const site = u.searchParams.get('site') || '';
        if (site && !/^[a-z][a-z0-9-]{1,23}$/.test(site)) return ctx.send(400, { error: 'no_site' });
        const r = await start(ctx, clamp(u.searchParams.get('keep_alive'), Number(env.TOOLS_BROWSER_MIN_KEEP) || 10000, 180000, 60000), site);
        if (r.error) return ctx.send(r.error === 'launch' ? 502 : r.error === 'acct_login' ? 424 : r.error === 'no_site' ? 404 : r.error === 'no_acct' ? 409 : 429, r.why ? { error: r.error, why: r.why } : { error: r.error });
        return ctx.send(200, r);
      }
      return ctx.send(404, { error: 'no' });
    },
    upgrade(req, socket, head, ctx) {
      const fail = (c) => socket.end('HTTP/1.1 ' + c + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      const m = /^\/v1\/devtools\/browser\/(o_[0-9a-f]{24})$/.exec(new URL('http://x' + ctx.path).pathname);
      const s = m && sessions.get(m[1]);
      if (!s || s.user !== ctx.user) return fail('404 Not Found');
      wss.handleUpgrade(req, socket, head, (client) => {
        if (s.dead) return client.close();
        if (s.client) { try { s.client.close(); } catch (e) { /* 이미 닫힘 */ } }
        if (s.up) { try { s.up.close(); } catch (e) { /* 이미 닫힘 */ } }
        clearTimeout(s.idle);
        const up = new WebSocket('ws://127.0.0.1:' + s.port + s.wsPath, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        s.client = client; s.up = up;
        const queue = [];
        const detach = () => { if (s.client === client) { s.client = null; s.up = null; if (!s.dead) armIdle(s); } try { up.close(); } catch (e) { /* 이미 닫힘 */ } try { client.close(); } catch (e) { /* 이미 닫힘 */ } };
        up.on('open', () => { for (const [d, b] of queue) up.send(d, { binary: b }); queue.length = 0; });
        client.on('message', (d, bin) => { if (up.readyState === WebSocket.OPEN) up.send(d, { binary: bin }); else if (up.readyState === WebSocket.CONNECTING && queue.length < 100) queue.push([d, bin]); });
        up.on('message', (d, bin) => { if (client.readyState === WebSocket.OPEN) client.send(d, { binary: bin }); });
        client.on('close', detach); client.on('error', detach); up.on('close', detach); up.on('error', detach);
      });
    },
    async close() { for (const s of [...sessions.values()]) end(s); await proxy.close().catch(() => {}); }
  };
}
