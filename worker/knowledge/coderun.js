// 코드 실행 확인 (/run): 코딩 답에 든 짧은 JS·파이썬 코드를 Oracle 도구 서버(oracle/tools 의 run 도구)의 샌드박스에서 실제로 돌려 결과만 돌려준다.
// 답을 막지 않는다: 화면은 답을 먼저 보여 주고 이 길을 따로 부른다. 느리거나 안 되면(Oracle 꺼짐·자리 없음) 아무것도 안 붙이면 그만이라 오류를 숨기지 않고 짧게 돌려준다.
// 로그인한 사람만, 사람당 분당 RUN_PER_MIN(12; 짜고·돌려 보고·고치기가 답 하나에 서너 번 돌린다)번. 코드는 저장하지 않는다. CODERUN=off 로 끈다. 샌드박스 안전(네트워크 없음·시간·메모리·권한)은 oracle/tools/tools/run.js.
import { callTool, toolsOn } from './oracletool.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANGS = { js: 1, python: 1 };
export const CODE_MAX = 6000;
const hits = new Map();

export function cleanRun(b) {
  if (!b || typeof b !== 'object' || !LANGS[b.lang] || typeof b.code !== 'string') return null;
  if (!b.code.trim() || b.code.length > CODE_MAX) return null;
  return { lang: b.lang, code: b.code };
}

export async function runApi(req, env, deps) {
  const { reply, authUser } = deps;
  if (String(env.CODERUN || '').toLowerCase() === 'off' || !toolsOn(env)) return reply(req, { ok: false, err: 'off' }, 503);
  if (parseInt(req.headers.get('content-length') || '0', 10) > CODE_MAX + 500) return reply(req, { error: 'big' }, 413);
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  const c = cleanRun(b);
  if (!c) return reply(req, { error: 'bad' }, 400);
  let uid; try { uid = await authUser(req, env); } catch (e) { return reply(req, { error: 'auth' }, 502); }
  if (!uid || !UUID.test(uid)) return reply(req, { error: 'login' }, 401);
  const now = Date.now(), recent = (hits.get(uid) || []).filter((t) => now - t < 60000);
  if (recent.length >= (Number(env.RUN_PER_MIN) || 12)) return reply(req, { ok: false, err: 'rate' }, 429);
  recent.push(now); hits.set(uid, recent); if (hits.size > 2000) hits.clear();
  const r = await callTool(env, 'run', c, uid);
  if (r.err) { console.log(JSON.stringify({ run: 'net', msg: r.msg || r.err })); return reply(req, { ok: false, err: 'off' }, 503); }
  if (r.status === 429) return reply(req, { ok: false, err: 'busy' }, 429);
  if (r.status !== 200 || !r.body) { console.log(JSON.stringify({ run: 'fail', status: r.status })); return reply(req, { ok: false, err: r.status === 503 ? 'off' : 'fail' }, 503); }
  const x = r.body, s = (v, n) => String(v == null ? '' : v).slice(0, n);
  console.log(JSON.stringify({ run: c.lang, ok: x.ok ? 1 : 0, to: x.timedOut ? 1 : 0, ms: Number(x.ms) || 0 }));
  return reply(req, { ok: true, run: { ok: !!x.ok, out: s(x.out, 4000), err: s(x.err, 1500), exit: Number.isInteger(x.exit) ? x.exit : null, timedOut: !!x.timedOut, truncated: !!x.truncated, ms: Number(x.ms) || 0 } });
}
