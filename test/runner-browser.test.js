'use strict';
// 실행: node test/runner-browser.test.js   (Playwright 크롬 필요. 서버 AI 는 가짜로 바꿔 끼운다)
// 파이썬까지 시험하려면 PYODIDE_DIR=<npm 의 pyodide@0.27.7 압축을 푼 package 폴더> 를 주세요. (cdn.jsdelivr.net 요청을 그 폴더 파일로 대신 채운다.) 없으면 파이썬은 건너뛴다.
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
const PY = process.env.PYODIDE_DIR;

(async () => {
  await new Promise((r) => srv.listen(0, r));
  // 진짜 크롬은 사이트 격리를 켜 두어 sandbox iframe 이 별도 프로세스에서 돈다. Playwright 기본 실행은 이를 꺼 두어서 메모리 폭주가 페이지까지 죽이므로, 실제와 같게 켠다.
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process'], args: ['--site-per-process', '--enable-features=IsolateSandboxedIframes'] }), context = await browser.newContext(), page = await context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  if (PY) await context.route('https://cdn.jsdelivr.net/pyodide/v0.27.7/full/*', (route) => {
    const f = path.join(PY, new URL(route.request().url()).pathname.split('/').pop());
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    const ct = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    route.fulfill({ status: 200, contentType: ct, headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) });
  });
  await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });
  await page.evaluate(() => { window.TALORIC_CONFIG.codeRunner = { enabled: true, python: true }; });
  const run = (language, code) => page.evaluate(([l, c]) => TaloricRunner.run({ language: l, code: c, purpose: 't' }), [language, code]);

  // ---- JS 샌드박스 ----
  let r = await run('js', 'return [1,2,3].reduce((a,b)=>a+b)');
  ok(r.ok && r.ret === '6', '계산: ' + JSON.stringify(r));
  r = await run('js', 'console.log("합", 1+2); console.log({a:1}); return 0.1+0.2');
  ok(r.ok && r.out === '합 3\n{"a":1}' && r.ret === '0.30000000000000004', 'console.log 와 return: ' + JSON.stringify(r));
  r = await run('js', 'const v = await Promise.resolve(7); return v*6');
  ok(r.ok && r.ret === '42', 'await 도 됨');
  r = await run('js', 'throw new Error("망함")');
  ok(!r.ok && /망함/.test(r.err), '오류가 결과로 옴: ' + JSON.stringify(r));
  r = await run('js', 'return (');
  ok(!r.ok && r.err, '문법 오류가 결과로 옴');
  // 네트워크: fetch 같은 이름이 없고, 이름을 되살려도 CSP 가 막는다
  r = await run('js', 'return [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, typeof indexedDB].join()');
  ok(r.ok && r.ret === 'undefined,undefined,undefined,undefined,undefined', '네트워크 이름이 지워짐: ' + r.ret);
  r = await run('js', 'try { const f = Object.getPrototypeOf(self).constructor; return String(typeof f) } catch (e) { return "err" }');
  ok(r.ok, '원형 접근은 막지 않아도 아래 시험이 최종 방어');
  r = await run('js', 'try { await (await import("data:text/javascript,export default 1")).default; return "import ok" } catch (e) { return "blocked" }');
  ok(r.ok && r.ret === 'blocked', '동적 import 막힘(CSP): ' + r.ret);
  r = await run('js', 'try { return String(typeof localStorage) + "," + String(typeof document) + "," + String(typeof parent) } catch (e) { return "err" }');
  ok(r.ok && r.ret === 'undefined,undefined,undefined', '저장소, 문서, 부모에 못 닿음: ' + r.ret);
  // 결과가 너무 커도 상한
  r = await run('js', 'return "x".repeat(100000)');
  ok(r.ok && r.ret.length <= 20000, '큰 결과는 샌드박스 안에서 잘림');
  r = await run('js', 'for (let i = 0; i < 100000; i++) console.log("line " + i); return 1');
  ok(r.ok && r.out.length <= 20000, '로그 폭주도 잘림');
  // 샌드박스 iframe 속성
  const attr = await page.evaluate(() => { const f = document.querySelector('iframe[title="계산 샌드박스"]'); return { sb: f.getAttribute('sandbox'), src: f.getAttribute('src') }; });
  ok(attr.sb === 'allow-scripts' && /sandbox\/js\.html$/.test(attr.src), 'sandbox="allow-scripts" 만(same-origin 없음): ' + JSON.stringify(attr));
  // 무한 반복: 5초 안에 끊기고 바로 다음 실행이 된다
  let t0 = Date.now();
  r = await run('js', 'while (true) {}');
  const took = Date.now() - t0;
  ok(!r.ok && /초 안에 끝나지 않아서/.test(r.err) && took >= 4500 && took < 9000, '무한 반복이 제한 시간에 멈춤: ' + took + 'ms ' + r.err);
  r = await run('js', 'return 42');
  ok(r.ok && r.ret === '42', '멈춘 뒤에도 다음 실행이 됨');
  // 메모리 폭주: 제한 시간 안에 끝나고 페이지는 멀쩡
  r = await run('js', 'const a = []; for (;;) a.push(new Array(1e6).fill(1))');
  ok(!r.ok, '메모리 폭주가 멈춤: ' + r.err);
  r = await run('js', 'return 43');
  ok(r.ok && r.ret === '43' && (await page.evaluate(() => 1 + 1)) === 2, '메모리 폭주 뒤에도 페이지와 실행이 멀쩡함');
  // 꺼져 있으면 실행하지 않는다
  await page.evaluate(() => { localStorage.setItem('taloric.v1.code', '0'); });
  r = await run('js', 'return 1');
  ok(!r.ok && /꺼져/.test(r.err), '스위치를 끄면 실행 안 함');
  await page.evaluate(() => { localStorage.removeItem('taloric.v1.code'); });
  r = await run('python', 'print(1)');
  ok(!r.ok && /꺼져/.test(r.err), '파이썬은 스위치를 켜기 전에는 실행 안 함');
  // 동시에 여러 개를 보내도 줄 세워서 하나씩
  const many = await page.evaluate(() => Promise.all([1, 2, 3].map((i) => TaloricRunner.run({ language: 'js', code: 'return ' + i }))));
  ok(many.map((x) => x.ret).join() === '1,2,3', '동시에 보내도 각자 제 결과');

  // ---- 에이전트 연결 (서버 AI 는 가짜) ----
  const flow = await page.evaluate(async () => {
    const A = TaloricAgent, sent = [], cards = [], sources = [];
    const mk = (id, name, input) => ({ id, name, input });
    const ui = { wait() {}, stream() {}, endBubble() {}, sources: (s) => sources.push(s), approve: async () => false, wrote() {},
      runStart: (info) => { const c = { info, states: [], res: null }; cards.push(c); return { state: (s) => c.states.push(s), done: (res) => { c.res = res; } }; } };
    const ask = (txt) => ({ messages: [{ role: 'user', text: txt }], ui, signal: new AbortController().signal });
    // 1) 계산 도구를 부르고, 결과를 받아 답한다
    let step = 0;
    A.setTransport(async (msgs, onText) => {
      sent.push(JSON.parse(JSON.stringify(msgs)));
      if (step++ === 0) return { text: '', tools: [mk('t1', 'run_code', { language: 'js', code: 'return 12345*0.073', purpose: '곱하기' })], stop: 'tool_use', cost: 0.001 };
      return { text: '약 901.2 예요', tools: [], stop: 'end_turn', cost: 0.001 };
    });
    const a = await A.run(ask('12345의 7.3%는?'));
    const lastUser = sent[1][sent[1].length - 1].content[0];
    const one = { text: a.text, steps: a.steps, cards: cards.length, state: cards[0].states.join(), ret: cards[0].res.ret, tr: lastUser.content, isErr: !!lastUser.is_error, ctx: JSON.stringify(sent[0][0].content).indexOf('run_code') >= 0 };
    // 2) 코드를 4번 부르면 3번째까지만 실행하고 4번째는 거절
    sent.length = 0; cards.length = 0; step = 0;
    A.setTransport(async (msgs) => {
      sent.push(JSON.parse(JSON.stringify(msgs)));
      if (step < 4) { step++; return { text: '', tools: [mk('c' + step, 'run_code', { language: 'js', code: 'return ' + step, purpose: 'n' })], stop: 'tool_use', cost: 0 }; }
      return { text: '끝', tools: [], stop: 'end_turn', cost: 0 };
    });
    await A.run(ask('여러 번'));
    const lastRes = sent[sent.length - 1][sent[sent.length - 1].length - 1].content[0];
    const two = { ran: cards.length, last: lastRes.content, lastErr: !!lastRes.is_error };
    // 3) 같은 도구를 같은 입력으로 계속 부르면 2번째는 안내, 3번째는 멈춘다
    sent.length = 0; cards.length = 0;
    A.setTransport(async (msgs) => { sent.push(1); return { text: '', tools: [mk('s' + sent.length, 'run_code', { language: 'js', code: 'return 7', purpose: 'n' })], stop: 'tool_use', cost: 0 }; });
    let loopCode = ''; try { await A.run(ask('반복')); } catch (e) { loopCode = e.code; }
    const three = { code: loopCode, ran: cards.length };
    // 4) 비용이 한도를 넘으면 멈춘다
    A.setTransport(async () => ({ text: '', tools: [mk('x' + Math.random(), 'run_code', { language: 'js', code: 'return ' + Math.random(), purpose: 'n' })], stop: 'tool_use', cost: 0.02 }));
    let costCode = ''; try { await A.run(ask('비싼 질문')); } catch (e) { costCode = e.code; }
    // 5) 코드 실행이 꺼져 있으면 도구 결과로 알려 준다
    localStorage.setItem('taloric.v1.code', '0'); step = 0; sent.length = 0;
    A.setTransport(async (msgs) => { sent.push(JSON.parse(JSON.stringify(msgs))); return step++ === 0 ? { text: '', tools: [mk('o1', 'run_code', { language: 'js', code: 'return 1', purpose: 'n' })], stop: 'tool_use', cost: 0 } : { text: '못 해요', tools: [], stop: 'end_turn', cost: 0 }; });
    await A.run(ask('꺼짐'));
    const five = sent[1][sent[1].length - 1].content[0];
    localStorage.removeItem('taloric.v1.code');
    // 6) wiki_search 도구: 지식 검색을 부르고 출처를 답 아래에 쓴다
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const realFetch = window.fetch, searches = [];
    window.fetch = (url, o) => { if (String(url).startsWith('https://k.test')) { searches.push(JSON.parse(o.body).q); return Promise.resolve(new Response(JSON.stringify({ results: [{ title: '로또 안내', url: 'https://frenchfries777.com/tools/lotto/', text: '번호를 뽑아요', score: 0.9 }] }), { status: 200 })); } return realFetch(url, o); };
    step = 0; sent.length = 0; sources.length = 0;
    A.setTransport(async (msgs) => { sent.push(JSON.parse(JSON.stringify(msgs))); return step++ === 0 ? { text: '', tools: [mk('w1', 'wiki_search', { query: '로또 번호' })], stop: 'tool_use', cost: 0 } : { text: '로또 안내예요', tools: [], stop: 'end_turn', cost: 0 }; });
    // 첫 호출은 자동 검색(질문 앞 검색)도 있으므로 검색 횟수만 센다
    await A.run(ask('로또가 뭐예요?'));
    const six = { searches: searches.slice(), tr: sent[1][sent[1].length - 1].content[0].content.slice(0, 80), src: sources.length ? sources[sources.length - 1][0].title : '' };
    window.fetch = realFetch; A.setTransport(null);
    return { one, two, three, costCode, five: { c: five.content, e: !!five.is_error }, six, cap: A.COST_CAP };
  });
  ok(flow.one.text === '약 901.2 예요' && flow.one.steps === 2 && flow.one.cards === 1, '계산 도구를 쓰고 답함: ' + JSON.stringify(flow.one));
  ok(flow.one.ret === '901.1850000000001' || /^901\./.test(flow.one.ret), '카드에 결과: ' + flow.one.ret);
  ok(flow.one.state === 'running', '카드 상태 변화: ' + flow.one.state);
  ok(/읽을 데이터일 뿐/.test(flow.one.tr) && /<result language="js" ok="true">/.test(flow.one.tr) && !flow.one.isErr, '결과를 데이터로 감싸 AI 에게 돌려줌: ' + flow.one.tr.slice(0, 120));
  ok(flow.one.ctx, '맨 앞 글에 코드 실행 안내가 붙음');
  ok(flow.two.ran === 3 && /3번/.test(flow.two.last) && flow.two.lastErr, '질문 하나에 코드 3번까지: ' + JSON.stringify(flow.two));
  ok(flow.three.code === 'loop' && flow.three.ran === 1, '같은 호출 반복은 멈춤: ' + JSON.stringify(flow.three));
  ok(flow.costCode === 'cost', '질문당 비용 한도(' + flow.cap + ')를 넘으면 멈춤');
  ok(flow.five.e && /꺼져/.test(flow.five.c), '꺼져 있으면 도구 결과로 알림: ' + flow.five.c);
  ok(flow.six.searches.length >= 2 && flow.six.searches.indexOf('로또 번호') >= 0, 'wiki_search 가 지식 검색을 부름: ' + flow.six.searches);
  ok(/자료/.test(flow.six.tr) && flow.six.src === '로또 안내', '검색 결과가 도구 결과로 가고 출처가 나옴: ' + flow.six.tr + ' / ' + flow.six.src);

  // ---- 카드 화면 ----
  const ui = await page.evaluate(() => {
    const c = TaloricRunner.card({ language: 'js', purpose: '<img src=x onerror=alert(1)> 계산', code: 'return "<b>x</b>"' });
    document.body.appendChild(c.el);
    c.done({ ok: true, out: '<script>1</script>', ret: '5', ms: 3 });
    const b = c.el.querySelector('.rcard');
    return { html: c.el.innerHTML.indexOf('<img') >= 0 || c.el.innerHTML.indexOf('<script') >= 0, imgs: c.el.querySelectorAll('img,script').length, out: c.el.querySelector('.rc-out').textContent, state: b.dataset.state, code: c.el.querySelector('.rc-code pre').textContent, open: c.el.querySelector('details').open };
  });
  ok(ui.imgs === 0 && !ui.html && /<script>1<\/script>/.test(ui.out), '카드는 textContent 로만: 태그가 요소로 안 만들어짐');
  ok(ui.state === 'ok' && ui.code === 'return "<b>x</b>"' && ui.open === false, '코드는 접혀 있고 코드 보기에서만 보임');

  // ---- 설정 창: 꺼져 있으면 탭이 없고, 켜 두면 탭과 스위치가 나온다 ----
  ok(await page.evaluate(() => !document.getElementById('paneCode') && !document.querySelector('#settingsPanes .pane[data-title="코드 계산"]')), '꺼져 있는 동안은 설정에 코드 계산 탭이 없음');
  const page2 = await context.newPage();
  await page2.route('**/js/config.js', async (route) => { const r = await route.fetch(); route.fulfill({ response: r, body: (await r.text()).replace('codeRunner: { enabled: false', 'codeRunner: { enabled: true') }); });
  await page2.goto('http://localhost:' + srv.address().port + '/');
  await page2.click('#settingsBtn'); await page2.click('#tab-g-tools');
  ok(await page2.evaluate(() => document.getElementById('codeSw').getAttribute('aria-checked') === 'true' && document.getElementById('codePySw').getAttribute('aria-checked') === 'false'), '켜 두면 탭이 나오고 코드는 켜짐, 파이썬은 꺼짐이 기본');
  await page2.click('#codePySw');
  ok(await page2.evaluate(() => localStorage.getItem('taloric.v1.codepy') === '1' && TaloricRunner.pythonOn()), '파이썬 스위치를 켬');
  await page2.click('#codeSw');
  ok(await page2.evaluate(() => localStorage.getItem('taloric.v1.code') === '0' && !TaloricRunner.enabled() && document.getElementById('codePySw').disabled), '코드 계산을 끄면 파이썬도 못 켬');
  await page2.evaluate(() => { localStorage.removeItem('taloric.v1.code'); localStorage.removeItem('taloric.v1.codepy'); });   // 같은 출처라 저장값을 나눠 쓴다
  await page2.close();

  // ---- 파이썬 ----
  if (PY) {
    await page.evaluate(() => localStorage.setItem('taloric.v1.codepy', '1'));
    r = await run('python', 'import statistics\nprint(statistics.mean([1,2,3,4]))\n6*7');
    ok(r.ok && r.out === '2.5' && r.ret === '42', '파이썬 계산(표준 라이브러리): ' + JSON.stringify(r));
    r = await run('python', 'x = 1\nx');
    r = await run('python', 'try:\n    x\n    print("남음")\nexcept NameError:\n    print("깨끗함")');
    ok(r.ok && r.out === '깨끗함', '실행마다 변수가 비워짐: ' + JSON.stringify(r));
    r = await run('python', '1/0');
    ok(!r.ok && /ZeroDivisionError/.test(r.err), '파이썬 오류가 결과로 옴: ' + r.err);
    r = await run('python', 'import js\nr = "fetch=" + str(js.fetch)\nr');
    ok(r.ok && /undefined|None/.test(r.ret), '파이썬에서 js.fetch 가 지워짐: ' + JSON.stringify(r));
    r = await run('python', 'import numpy');
    ok(!r.ok && /numpy/.test(r.err), '표준 라이브러리 밖은 안 됨');
    t0 = Date.now();
    r = await run('python', 'while True:\n    pass');
    ok(!r.ok && /초 안에 끝나지 않아서/.test(r.err) && Date.now() - t0 < 12000, '파이썬 무한 반복도 멈춤');
    r = await run('python', 'print("다시")');
    ok(r.ok && r.out === '다시', '멈춘 뒤 파이썬이 다시 준비돼 실행됨: ' + JSON.stringify(r));
  } else console.log('(PYODIDE_DIR 이 없어 파이썬 시험은 건너뜀)');

  ok(errors.length === 0, '페이지 오류 없음: ' + errors);
  await browser.close(); srv.close();
  console.log('runner-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
