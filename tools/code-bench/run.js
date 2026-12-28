// 코딩 질문 30개에 Workers AI(Llama, Granite)가 낸 답을 모은다. 자료 조합 A(지금), A2(같은 조건 한 번 더, 흔들림 재기), C(풀이 예시 2개 덧붙임), C2(같은 언어 예시만, 비슷함 0.15 이상), C3(같은 언어 예시만 2개)를 돌린다.
// 채점은 따로 한다(답에서 코드를 뽑아 실제로 실행). DB 와 사이트는 건드리지 않는다.
'use strict';
const fs = require('fs'), path = require('path'), B = require('../lib/ai-budget.js');
const plan = JSON.parse(fs.readFileSync(path.join(__dirname, 'prompts.json'), 'utf8'));
const MODELS = { L: '@cf/meta/llama-3.2-11b-vision-instruct', G: '@cf/ibm-granite/granite-4.0-h-micro' };
const acct = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_API_TOKEN;
if (!acct || !tok) { console.error('::error::키가 없어요'); process.exit(1); }
const conds = (process.env.CONDS || 'A,A2,C').split(',');
async function ask(m, user, tries) {
  for (let i = 0; i < (tries || 3); i++) {
    const t0 = Date.now();
    try {
      B.take();
      const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + acct + '/ai/run/' + MODELS[m], { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'system', content: plan.sys }, { role: 'user', content: user }], max_tokens: 500 }), signal: AbortSignal.timeout(90000) });
      const j = await r.json();
      const x = j.result || {};
      const text = x.response || (x.choices && x.choices[0] && x.choices[0].message && x.choices[0].message.content) || '';
      if (text) return { ms: Date.now() - t0, text };
      if (i === (tries || 3) - 1) return { ms: Date.now() - t0, text: '', err: JSON.stringify(j.errors || j).slice(0, 200) };
    } catch (e) { if (/상한/.test(String(e))) return { ms: Date.now() - t0, text: '', err: String(e).slice(0, 200) }; if (i === (tries || 3) - 1) return { ms: Date.now() - t0, text: '', err: String(e).slice(0, 200) }; }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
}
(async () => {
  try { await B.start(acct, tok); } catch (e) { console.error('::error::' + e.message); process.exit(1); }
  const jobs = [];
  for (const it of plan.items) for (const c of conds) for (const m of ['L', 'G']) jobs.push({ id: it.id, c, m, user: it[c === 'A2' ? 'A' : c] });
  const out = []; let next = 0;
  async function worker() { while (next < jobs.length) { const j = jobs[next++]; const r = await ask(j.m, j.user); out.push({ id: j.id, c: j.c, m: j.m, ms: r.ms, err: r.err || null, text: r.text }); } }
  await Promise.all(Array.from({ length: 6 }, worker));
  out.sort((a, b) => (a.id + a.c + a.m < b.id + b.c + b.m ? -1 : 1));
  fs.writeFileSync('results.json', JSON.stringify(out));
  out.forEach((x) => console.log('RESULT ' + JSON.stringify(x)));
  console.log('answers', out.length, 'errors', out.filter((x) => x.err).length);
})();
