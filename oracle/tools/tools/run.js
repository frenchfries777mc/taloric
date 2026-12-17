// 도구 「run」: 코딩 답에 든 짧은 JS·파이썬 코드를 실제로 돌려 보고 결과만 돌려준다(코드 실행 확인).
// 안전(실패하면 닫는다: 샌드박스를 못 만들면 코드는 돌지 않는다):
//   - 네트워크 없음: `unshare -U -n` 로 새 사용자·네트워크 공간에서 돈다(루프백도 꺼져 있다). 안쪽 서버·메타데이터·인터넷 어디에도 못 닿는다.
//   - 권한 없음: 서비스 계정(taloric-tools)보다도 아무 권한 없는 매핑 안에서 돈다(nobody), 새 프로세스를 못 올리는 한도(nproc)와 파일 크기·열린 파일 한도.
//   - 시간·메모리: 벽시계 WALL_MS(기본 3초)를 넘으면 프로세스 그룹째 죽인다. CPU 시간(cpu)과 데이터 메모리(data) 한도. 출력은 4천 자에서 자른다.
//   - 서버 안쪽이 안 보인다: 새 프로세스 번호 공간(--pid, /proc 도 새로 올림)이라 서버 프로세스의 환경변수(비밀 값)를 못 읽고, /tmp 와 전용 계정 금고 폴더 위에는 빈 임시 저장소를 덮어서
//     같은 서비스 계정이 쓰는 다른 파일(크롬 세션의 쿠키, 금고 파일: 둘 다 이 폴더 안에 둔다)도 못 본다. 덮지 못하면 코드는 돌지 않는다(닫힌다).
//   - 깨끗한 환경: 새 임시 폴더에서, 비밀 값이 든 환경변수 없이(PATH·LANG 만), 표준 입력은 비어 있다. 끝나면 폴더를 지운다.
//   - 사람마다 동시에 1개, 하루 200번, 서버 전체 동시 3개.
// 코드는 어디에도 저장하지 않는다.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const clamp = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(Math.max(x, lo), hi) : d; };
const OUT_MAX = 4000, CODE_MAX = 6000;
const LANGS = { js: 'js', python: 'python' };

export default function makeRun(env = process.env, deps = {}) {
  const wall = clamp(env.TOOLS_RUN_WALL_MS, 500, 10000, 3000);
  const dataMb = clamp(env.TOOLS_RUN_DATA_MB, 64, 2048, 384);
  const stateDir = deps.stateDir || env.TOOLS_STATE_DIR || '/var/lib/taloric-tools';
  const node = env.TOOLS_RUN_NODE || process.execPath, py = env.TOOLS_RUN_PYTHON || 'python3';
  const clean = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  const hideDir = (s, dir) => s.split(dir + '/').join('').split(dir).join('.');   // 임시 폴더 이름은 결과에 남기지 않는다

  function exec(lang, code) {
    return new Promise((resolve) => {
      const t0 = Date.now(), dir = mkdtempSync(join(tmpdir(), 'tl-run-'));
      let child, done = false, out = '', err = '', timedOut = false, cut = false;
      const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { /* 이미 끝남 */ } try { rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 임시 폴더 */ } resolve({ ...r, ...(r.out != null ? { out: hideDir(r.out, dir) } : {}), ...(r.err != null && r.err !== 'sandbox' ? { err: hideDir(r.err, dir) } : {}), ms: Date.now() - t0 }); };
      let file, cmd;
      if (lang === 'python') { file = join(dir, 'main.py'); cmd = [py, '-I', '-B', file]; }
      else { file = join(dir, /^\s*(import\s[\w{*'"]|export\s)/m.test(code) ? 'main.mjs' : 'main.js'); cmd = [node, '--max-old-space-size=' + Math.floor(dataMb / 2), file]; }
      writeFileSync(file, code, { mode: 0o644 });
      // 안쪽에서 금고·크롬 세션이 있는 상태 폴더를 빈 tmpfs 로 덮고(있는데 못 덮으면 97 로 끝냄) 코드를 돌린다. 작업 폴더는 /tmp 밑이라 그대로 보인다.
      const guard = 'if [ -d "$1" ]; then mount -t tmpfs tmpfs "$1" || { echo "unshare: mount state failed" >&2; exit 97; }; fi; shift; exec "$@"';
      const sh = ['-U', '-r', '-n', '-m', '--pid', '--fork', '--mount-proc', '--', 'sh', '-c', guard, 'sh', stateDir, 'prlimit', '--data=' + dataMb * 1048576, '--cpu=' + Math.ceil(wall / 1000 + 1), '--nproc=64', '--fsize=1048576', '--nofile=64', '--core=0', '--', ...cmd];
      try { child = spawn(deps.unshare || 'unshare', sh, { cwd: dir, env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', HOME: dir }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { return finish({ ok: false, err: 'sandbox' }); }
      const timer = setTimeout(() => { timedOut = true; finish({ ok: false, timedOut: true, out: clean(out), err: clean(err) }); }, wall);
      const add = (which) => (d) => { const s = d.toString('utf8'); if (which === 'o') out += s; else err += s; if (out.length + err.length > OUT_MAX * 2) { cut = true; out = out.slice(0, OUT_MAX); err = err.slice(0, OUT_MAX); finish({ ok: false, truncated: true, out: clean(out), err: clean(err) }); } };
      child.stdout.on('data', add('o')); child.stderr.on('data', add('e'));
      child.on('error', () => finish({ ok: false, err: 'sandbox' }));
      child.on('close', (c, sig) => {
        const sandboxFail = c !== 0 && /^unshare: /m.test(err);   // 샌드박스를 못 만든 경우는 코드 탓이 아니니 구분한다(코드는 돌지 않았다)
        if (sandboxFail) return finish({ ok: false, err: 'sandbox' });
        finish({ ok: c === 0, exit: c == null ? -1 : c, signal: sig || '', out: clean(out).slice(0, OUT_MAX), err: clean(err).slice(-OUT_MAX), truncated: out.length > OUT_MAX || cut });
      });
    });
  }

  return {
    name: 'run', maxMs: wall + 4000, limits: { concurrent: clamp(env.TOOLS_RUN_MAX, 1, 8, 3), perUserConcurrent: 1, perUserDay: clamp(env.TOOLS_RUN_USER_DAY, 1, 5000, 200) },
    async http(req, res, ctx) {
      if (req.method !== 'POST') return ctx.send(405, { error: 'method' });
      const b = await ctx.readJson(CODE_MAX + 500);
      if (!LANGS[b.lang] || typeof b.code !== 'string' || !b.code.trim() || b.code.length > CODE_MAX) return ctx.send(400, { error: 'bad' });
      const l = ctx.lease();
      if (!l.ok) return ctx.send(429, { error: l.why });
      try { const r = await exec(LANGS[b.lang], b.code); ctx.send(r.err === 'sandbox' ? 503 : 200, r.err === 'sandbox' ? { error: 'sandbox' } : r); }
      finally { l.release(); }
    }
  };
}
