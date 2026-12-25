'use strict';
// 실행: node test/calc-pure-browser.test.js   (Playwright 크롬 필요. 서버·AI 는 가짜)
// 계산 도구(/calc)가 먼저 계산하고 고른 모델이 그 결과를 풀어 설명한다(표 계산, 질문 안의 숫자 계산 모두): 말투로 답하되 계산한 숫자가 그대로 없으면 다시 쓰게 하고, 그래도 아니면 「식 = 값」을 그대로 보여 준다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });
  const out = await page.evaluate(async () => {
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const sse = (t) => new Response('data: {"model":"m"}\n\n' + t.map((x) => 'data: ' + JSON.stringify({ t: x }) + '\n\n').join('') + 'data: {"done":true,"stop":"end_turn"}\n\n', { status: 200 });
    let calcBody = null, answers = [], ansMode = 'good', calcMode = 'pure', tail = '';
    const PURE = { status: 'ok', lead: '1234 × 5678 = 7,006,652', pure: '7006652', card: { chip: '계산', title: '식으로 계산했어요', steps: [{ f: '1234 × 5678', r: '7,006,652' }] } };
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/calc') { calcBody = JSON.parse(o.body); return Promise.resolve(new Response(JSON.stringify(calcMode === 'pure' ? PURE : { ...PURE, pure: undefined }), { status: 200 })); }
      if (url === 'https://k.test/search') return Promise.resolve(new Response(JSON.stringify({ results: [], top: 0.2, min: 0.45 })));
      if (url === 'https://k.test/answer') {
        const b = JSON.parse(o.body); answers.push(b);
        if (ansMode === 'good') return Promise.resolve(sse(['어쩌라고, ', '1234 곱하기 5678은 7,006,652야.']));
        if (ansMode === 'leak') return Promise.resolve(sse(['계산 과정은 다음과 같습니다. 7,006,652입니다. 질문의 계산을 코드가 이미 정확히 끝냈어요.']));
        if (ansMode === 'wrong') return Promise.resolve(sse(['곱하면 6978372야.']));
        if (ansMode === 'once') return Promise.resolve(sse([answers.length === 1 ? '곱하면 6978372야.' : '다시 보니 7006652네.']));
        if (ansMode === 'invent') return Promise.resolve(sse(['7,006,652야. 근데 12345678도 맞아.']));
        return Promise.resolve(new Response(JSON.stringify({ error: 'limit' }), { status: 502 }));
      }
      if (url === window.TALORIC_CONFIG.agentUrl) return Promise.resolve(new Response('data: {"t":"Haiku"}\n\ndata: {"done":true}\n', { status: 200 }));
      return realFetch(url, o);
    };
    const run = async (mode, cm) => {
      ansMode = mode; calcMode = cm || 'pure'; answers = []; calcBody = null;
      const texts = [], cards = []; let ended = 0;
      const ui = { wait() {}, stream: (t) => texts.push(t), calc: (c) => cards.push(c), endBubble() { ended++; }, sources() {}, evidence() {}, approve: async () => false, wrote() {}, persona() {} };
      let res, err = '';
      try { res = await TaloricAgent.run({ messages: [{ role: 'user', text: '1234 곱하기 5678은 얼마야?' }], ui, signal: new AbortController().signal }); } catch (e) { err = String(e && e.message || e); res = { text: '' }; }
      TaloricAgent._llamaReset();
      return { text: res.text, texts, cards: cards.length, answers: answers.length, doc: answers[0] ? JSON.stringify(answers[0].results) : '', q: answers[0] ? answers[0].q : '', err, asked: calcBody && calcBody.q };
    };
    const r = {};
    r.good = await run('good'); r.wrong = await run('wrong'); r.once = await run('once'); r.invent = await run('invent'); r.leak = await run('leak'); r.fail = await run('limit'); r.table = await run('good', 'table'); r.tableWrong = await run('wrong', 'table');
    r.verify = [TaloricAgent._calcReplyOk('7,006,652야', '7006652', 'q', 'l'), TaloricAgent._calcReplyOk('7006653야', '7006652', 'q', 'l'), TaloricAgent._calcReplyOk('가격은 17006652원', '7006652', 'q', 'l'), TaloricAgent._calcReplyOk('약 78.2% 야', '78.2', '3% 50번', 'l'), TaloricAgent._calcReplyOk('약 78.25% 야', '78.2', '3% 50번', 'l'), TaloricAgent._calcReplyOk('100%야', '78.2', '3% 50번', 'l')];
    return r;
  });
  const LEAD = '1234 × 5678 = 7,006,652';
  ok(out.good.asked === '1234 곱하기 5678은 얼마야?' && out.good.text === '어쩌라고, 1234 곱하기 5678은 7,006,652야.' && out.good.cards === 0 && out.good.answers === 1, '계산한 숫자가 든 말투 답은 그대로 쓴다 + 카드: ' + JSON.stringify(out.good));
  ok(/7,006,652/.test(out.good.doc) && /꺼내지 마세요/.test(out.good.doc), '계산 결과를 자료로 넘김');
  ok(out.wrong.text === LEAD && out.wrong.answers === 2 && out.wrong.cards === 0, '모델이 틀린 숫자를 쓰면 한 번 다시 쓰게 하고, 그래도 틀리면 식 = 값 그대로: ' + JSON.stringify(out.wrong));
  ok(out.once.text === '다시 보니 7006652네.' && out.once.answers === 2, '두 번째 답이 맞으면 그것을 쓴다: ' + JSON.stringify(out.once));
  ok(out.leak.text === LEAD && out.leak.answers === 2, '안내문이 새어 나온 답은 거절: ' + out.leak.text);
  ok(out.good.cards === 0 && out.table.cards === 1, '질문 속 숫자 계산은 식 카드를 붙이지 않고, 표 계산은 붙인다');
  ok(out.invent.text === LEAD, '새로 지어낸 큰 숫자가 있으면 거절: ' + out.invent.text);
  ok(out.fail.text === LEAD && out.fail.cards === 0 && !out.fail.err, '고른 모델이 실패해도 계산 결과는 그대로: ' + JSON.stringify(out.fail));
  ok(out.table.answers === 1 && out.table.cards === 1 && out.table.text === '어쩌라고, 1234 곱하기 5678은 7,006,652야.', '표 계산도 코드가 먼저 계산하고 모델이 설명: ' + JSON.stringify(out.table));
  ok(/1234 × 5678 = 7,006,652/.test(out.good.doc), '계산 과정(식)도 자료로 넘김');
  ok(out.tableWrong.text === LEAD && out.tableWrong.answers === 2, '표 계산도 모델이 숫자를 틀리면 식 = 값 그대로');
  assert.deepStrictEqual(out.verify, [true, false, false, true, false, false]); n++;
  ok(!errors.length, errors.join('\n'));
  await browser.close(); srv.close();
  console.log('calc-pure-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
