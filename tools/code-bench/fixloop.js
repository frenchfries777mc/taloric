// 「짜고, 돌려 보고, 고치기」 전/후 정답률: 코딩 질문 30개에 Workers AI(라마, 지금 Metis 의 바탕 모델)가 낸 답(조건 A, 지금 방식)을 REPEAT 번씩 받고,
// 같은 답에 js/codefix.js 의 고치기를 그대로 돌려(이 사이트가 쓰는 코드 그대로) 고친 답을 만든다. 고치기 전/후 답을 둘 다 숨긴 시험 입력으로 채점한다(grade.py).
// 같은 답에서 시작하는 짝 비교라 모델이 답을 뽑을 때의 흔들림이 전/후 차이에 섞이지 않는다. 고치기는 답에 든 코드만 보고 숨긴 시험 입력은 모른다.
// 코드는 이 러너(일회용)에서 돌린다: 비밀 값 없는 깨끗한 환경, 4초 제한. DB 와 사이트는 건드리지 않는다.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
global.TaloricCodeRun = require('../../js/coderun.js');
const CF = require('../../js/codefix.js');
const plan = JSON.parse(fs.readFileSync(path.join(__dirname, 'prompts.json'), 'utf8'));
const MODEL = process.env.BENCH_MODEL || '@cf/meta/llama-3.2-11b-vision-instruct';
const acct = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_API_TOKEN;
if (!acct || !tok) { console.error('::error::키가 없어요'); process.exit(1); }
const REPEAT = Number(process.env.REPEAT || 3), TESTS = process.env.TESTS !== 'off', ONLY = (process.env.ONLY || '').split(',').filter(Boolean);

async function cf(messages, max) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + acct + '/ai/run/' + MODEL, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, max_tokens: max }), signal: AbortSignal.timeout(60000) });
      const j = await r.json(), x = j.result || {};
      const t = x.response || (x.choices && x.choices[0] && x.choices[0].message && x.choices[0].message.content) || '';
      if (t) return t;
    } catch (e) { /* 다시 */ }
    await new Promise((r) => setTimeout(r, 2500 * (i + 1)));
  }
  return '';
}
// 이 러너에서 코드 돌리기(서버의 /run 대신). 파이썬·JS 만.
function run(c) {
  return new Promise((resolve) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-')), t0 = Date.now();
    const file = path.join(dir, c.lang === 'python' ? 'main.py' : 'main.js'); fs.writeFileSync(file, c.code);
    const args = c.lang === 'python' ? ['-I', '-B', file] : [file];
    const ch = cp.spawn(c.lang === 'python' ? 'python3' : 'node', args, { cwd: dir, env: { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: dir }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '', err = '', to = false;
    const timer = setTimeout(() => { to = true; try { process.kill(-ch.pid, 'SIGKILL'); } catch (e) { /* 끝남 */ } }, 4000);
    ch.stdout.on('data', (d) => { out += d; out = out.slice(0, 8000); }); ch.stderr.on('data', (d) => { err += d; err = err.slice(-4000); });
    ch.on('close', (code) => { clearTimeout(timer); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 임시 */ } resolve({ ok: !to && code === 0, out, err, exit: code, timedOut: to, ms: Date.now() - t0 }); });
  });
}
const ask = (p) => cf([{ role: 'user', content: p }], 1500);

(async () => {
  const jobs = [];
  for (const it of plan.items) if (!ONLY.length || ONLY.includes(it.id)) for (let k = 1; k <= REPEAT; k++) jobs.push({ id: it.id, k, user: it.A });
  const out = []; let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const j = jobs[next++];
      const text = await cf([{ role: 'system', content: plan.sys }, { role: 'user', content: j.user }], 500);
      const q = (/\[질문\]\s*([\s\S]*)$/.exec(j.user) || [0, j.user])[1].trim();
      let r = { text, status: 'skip', fixes: 0, runs: 0, tested: false, ms: 0 };
      if (text) { try { const ev = []; r = await CF.fix({ q, text, run, ask, tests: TESTS, maxFix: Number(process.env.MAXFIX || 2), budgetMs: Number(process.env.BUDGET || 35000), on: (k, d) => ev.push(k + (d && d.fail ? ':' + d.fail.replace(/\s+/g, ' ').slice(-120) : '') + (d && d.code ? ':' + d.code.replace(/\s+/g, ' ').slice(0, 160) : '')) }); r.ev = ev; } catch (e) { r.err = String(e).slice(0, 100); } }
      out.push({ id: j.id, k: j.k, status: r.status, fixes: r.fixes, runs: r.runs, tested: r.tested, ms: r.ms, before: text, after: r.text, ev: r.ev });
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  out.sort((a, b) => (a.id + a.k < b.id + b.k ? -1 : 1));
  const items = [];
  for (const x of out) for (const w of ['before', 'after']) { const b = CF.locate(x[w]); items.push({ key: x.id + '|' + x.k + '|' + w, qid: x.id, code: b && b.lang === 'python' ? b.code : '' }); }
  fs.writeFileSync('fixloop-items.json', JSON.stringify(items)); fs.writeFileSync('fixloop-results.json', JSON.stringify(out));
  const by = {}; out.forEach((x) => { by[x.status] = (by[x.status] || 0) + 1; });
  console.log('answers', out.length, 'status', JSON.stringify(by), 'avg loop ms', Math.round(out.reduce((s, x) => s + x.ms, 0) / Math.max(out.length, 1)));
})();
