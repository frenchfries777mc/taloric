// 실행: node worker/knowledge/coderun.test.mjs   (/run 길: 로그인·입력 검사·분당 한도·Oracle 결과 걸러 돌려주기·Oracle 이 안 될 때 짧은 실패. Oracle 은 가짜 fetch)
import assert from 'node:assert';
import { runApi, cleanRun } from './coderun.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const UID = '11111111-2222-4333-8444-555555555555';
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200 });
const ENV = { ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: 'k'.repeat(40) };
const deps = (uid = UID) => ({ reply, authUser: async () => uid });
const post = (body, env = ENV, d = deps(), raw) => runApi(new Request('https://w.test/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw || JSON.stringify(body) }), env, d).then(async (r) => ({ status: r.status, j: await r.json() }));
const realFetch = globalThis.fetch; const seen = []; let mode = 'ok';
globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith('https://tools.test')) return realFetch(url, init);
  seen.push({ url: String(url), body: JSON.parse(init.body), auth: new Headers(init.headers).get('authorization') });
  if (mode === 'down') throw new Error('refused');
  if (mode === 'busy') return new Response('{"error":"busy"}', { status: 429 });
  if (mode === 'sandbox') return new Response('{"error":"sandbox"}', { status: 503 });
  return new Response(JSON.stringify({ ok: true, out: '2\n', err: '', exit: 0, ms: 41, secret: 'x', signal: '' }), { status: 200 });
};
eq(cleanRun({ lang: 'js', code: 'a' }), { lang: 'js', code: 'a' }); ok(!cleanRun({ lang: 'ruby', code: 'a' }) && !cleanRun({ lang: 'js', code: ' ' }) && !cleanRun({ lang: 'js', code: 'x'.repeat(6001) }) && !cleanRun(null) && !cleanRun({ lang: 'js' }), '입력 검사');
{
  const r = await post({ lang: 'js', code: 'console.log(1+1)' });
  eq([r.status, r.j.ok], [200, true]); eq(r.j.run, { ok: true, out: '2\n', err: '', exit: 0, timedOut: false, truncated: false, ms: 41 }, '필요한 칸만 돌려준다');
  ok(seen[0].url === 'https://tools.test/t/run/' && seen[0].body.lang === 'js' && /^Bearer [0-9a-f]{64}$/.test(seen[0].auth), 'Oracle run 도구로 간다');
  eq((await post({ lang: 'js', code: 'x' }, ENV, deps(null))).status, 401, '로그인 없으면 401'); eq((await post({ lang: 'js' })).status, 400, '입력이 이상하면 400'); eq((await post(null, ENV, deps(), '{bad')).status, 400, '깨진 JSON');
  eq((await post({ lang: 'js', code: 'x' }, { ...ENV, CODERUN: 'off' })).status, 503, 'CODERUN=off'); eq((await post({ lang: 'js', code: 'x' }, {})).status, 503, 'Oracle 설정이 없으면 꺼짐');
  mode = 'busy'; const b = await post({ lang: 'js', code: 'x' }, ENV, deps('99999999-2222-4333-8444-555555555555')); eq([b.status, b.j.err], [429, 'busy'], '자리 없음');
  mode = 'down'; const d = await post({ lang: 'js', code: 'x' }, ENV, deps('88888888-2222-4333-8444-555555555555')); eq([d.status, d.j.err], [503, 'off'], 'Oracle 이 안 되면 짧게 실패(화면은 아무것도 안 붙인다)');
  mode = 'sandbox'; eq((await post({ lang: 'js', code: 'x' }, ENV, deps('77777777-2222-4333-8444-555555555555'))).j.err, 'off', '샌드박스를 못 만들면 실패');
  mode = 'ok'; const u = '66666666-2222-4333-8444-555555555555'; let last; for (let i = 0; i < 13; i++) last = await post({ lang: 'js', code: 'x' }, ENV, deps(u));
  eq([last.status, last.j.err], [429, 'rate'], '사람당 분당 12번');
  eq((await post({ lang: 'js', code: 'x' }, { ...ENV, RUN_PER_MIN: '1' }, deps(u))).status, 429, '변수로 바꾼다');
}
globalThis.fetch = realFetch;
console.log('coderun: ' + n + ' checks ok');
