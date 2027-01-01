'use strict';
// 실행: node test/meeting-ui.test.js   (Playwright 크롬 필요. AI와 서버는 가짜)
// AI 회의: 메뉴 단추 없음, 채팅에서 회의를 시키면 새 회의 대화로 옮겨 시작, 회의 대화로 저장, 답 뒤에 자동 회의(종합 = 아이디어), 일반 대화와 프로젝트와 섞이지 않음, 폰.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SYNTH = JSON.stringify({ summary: '독자와 틀을 먼저 정하자는 쪽이에요.', ideas: [{ text: '틀린 문장 모음', by: ['A', 'B'], standout: false }, { text: '독자를 먼저 정하기', by: ['B'], standout: true }], views: [] });

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async (opts, o) => {
    o = o || {};
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.panelCalls = []; page.holdPanel = null;   // holdPanel: Promise 를 넣어 두면 /panel 응답이 그때까지 늦어진다
    await page.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (/\/panel$/.test(req.url())) {
        page.panelCalls.push(JSON.parse(req.postData() || '{}'));
        if (page.holdPanel) await page.holdPanel;
        const body = [{ meta: { seats: [{ id: 'gemini', label: 'Gemini' }] } }, { id: 'gemini', ok: true, text: '독자부터 정하세요' }, { done: true }].map((x) => JSON.stringify(x)).join('\n') + '\n';
        return route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/x-ndjson' }, CORS), body });
      }
      return route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify({ results: [] }) });
    });
    await page.route('**/js/auth.js', async (route) => {
      const r = await route.fetch(); const body = await r.text();
      await route.fulfill({ response: r, body: body + '\n;(function(){ var A = window.TaloricAuth, s0 = A.state;' +
        'A.state = function () { var s = s0.apply(this, arguments) || {}; return Object.assign({}, s, { signedIn: ' + (o.signedIn === false ? 'false' : 'true') + ' }); }; A.token = function () { return Promise.resolve("tok"); }; })();' });
    });
    await page.route('**/js/config.js', async (route) => {
      const r = await route.fetch(); const body = await r.text();
      await route.fulfill({ response: r, body: body + '\n;window.TALORIC_CONFIG.panel = { enabled: ' + (o.panel === false ? 'false' : 'true') + ' };' });
    });
    await page.addInitScript(() => { window.__TALORIC_OWN_LEGACY = true; }); await page.goto(url); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });
    await page.evaluate(() => {
      window.__ai = [];
      TaloricAgent.setTransport(async (msgs, onText) => {
        const c = msgs[msgs.length - 1].content, t = typeof c === 'string' ? c : c.map((x) => x.text || '').join('\n');
        window.__ai.push(t);
        window.__ai.push(t);
        if (/Rewrite the user's last message/.test(t)) { if (window.__rewriteFail) throw new Error('fail'); const r = '[회의용] ' + (t.match(/<message>([\s\S]*?)<\/message>/) || [])[1]; if (onText) onText(r); return { text: r, tools: [], stop: 'end_turn' }; }   // 하이쿠가 회의용 질문으로 풀어 쓴다
        if (!/brainstorming answers/.test(t) && window.__holdHaiku) await window.__holdHaiku;   // Haiku 답을 늦춘다(회의가 답을 기다리지 않는지 보려고)
        const text = /brainstorming answers/.test(t) ? window.__SYNTH : '블로그는 주제부터 잡아요';
        if (onText) onText(text); return { text, tools: [], stop: 'end_turn' };
      });
    });
    await page.evaluate((s) => { window.__SYNTH = s; }, SYNTH);
    return page;
  };
  const say = async (page, text) => { await page.fill('#input', text); await page.click('#sendBtn'); };
  const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' }); };

  // 회의를 시키는 말이면 고르는 AI 가 meeting 을 고른 것으로 한다(아닌 말은 chat)
  const pickMeeting = (page) => page.evaluate(() => TaloricRouter._set((c, t) => (c.indexOf('meeting') >= 0 && /AI|회의/.test(t) ? 'meeting' : 'chat')));
  const MEET_ASK = '여러 AI한테 물어봐서 블로그 첫 글 주제 모아 줘. 영어 공부 기록이 주제야';

  // ===== 메뉴 단추는 없다 =====
  const a = await open({ viewport: { width: 1100, height: 800 } }, { signedIn: false });
  await a.waitForTimeout(300);
  ok(await a.locator('#meetNav').isHidden() && await a.locator('#sideNav .ni:visible').allTextContents().then((t) => !t.join().includes('AI 회의')), '로그인 전에도 AI 회의 단추가 없다(숨긴 빈 단추만 남음)');
  await pickMeeting(a); await say(a, MEET_ASK); await a.waitForSelector('.msg.bot .bubble');
  ok(await a.locator('#history .conv.meet').count() === 0 && a.panelCalls.length === 0, '로그인 전에는 회의 말이어도 회의가 열리지 않고 평소 대화로 간다');
  await a.close();
  const b = await open({ viewport: { width: 1100, height: 800 } }, { panel: false });
  await b.waitForTimeout(300);
  ok(await b.locator('#meetNav').isHidden(), 'panel.enabled 가 꺼져 있어도 단추는 없다');
  await b.close();

  // ===== 채팅에서 회의를 시키면 새 대화로 열린다 =====
  const page = await open({ viewport: { width: 1100, height: 800 } });
  await page.waitForTimeout(300);
  ok(await page.locator('#meetNav').isHidden() && !(await page.locator('#sideNav .ni:visible').allTextContents()).join().includes('AI 회의'), '로그인해도 메뉴에 AI 회의 단추가 없다');
  await pickMeeting(page);
  await say(page, '영어 공부 어떻게 해?');
  await page.waitForSelector('.msg.bot .bubble');
  ok(page.panelCalls.length === 0 && await page.locator('#meetBanner').isHidden(), '평소 말에는 회의가 안 돈다');
  const firstId = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].id);
  let releasePanel;
  page.holdPanel = new Promise((r) => { releasePanel = r; });
  await page.evaluate(() => { window.__ai = []; window.__holdHaiku = new Promise((r) => { window.__releaseHaiku = r; }); });
  await say(page, MEET_ASK);
  for (let i = 0; i < 50 && page.panelCalls.length < 1; i++) await page.waitForTimeout(100);
  const convs = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos')));
  ok(convs.length === 2 && convs[0].meeting === true && convs[0].id !== firstId && convs[0].messages[0].text === MEET_ASK && convs[1].id === firstId && !convs[1].meeting && convs[1].messages.every((m) => m.text !== MEET_ASK), '회의 말은 지금 대화에 섞이지 않고 새 회의 대화로 옮겨진다. 원래 대화는 그대로다');
  ok(await page.locator('#meetBanner').isVisible() && !/전달돼요/.test(await page.textContent('#meetBanner')), '새 대화에 회의 머리띠');
  ok(!/정답을 정하지|사실 확인용/.test(await page.textContent('#meetBanner')), '설명 문구 없음(정답/사실 확인 문구 뺌)');
  ok(/아이디어가 필요한 걸/.test(await page.getAttribute('#input', 'placeholder')) && /의견 모으기/.test(await page.textContent('#meetChipBar')), '입력창 안내와 칩');
  await shot(page, 'meeting-empty');
  // 회의 요청에는 Taloric 이 일반 대화처럼 따로 답하지 않는다. 보내자마자 AI들이 회의하고(Haiku 도 한 자리), AI마다 상태 줄이 보인다. Haiku 와 서버 응답을 늦춰 둔다.
  ok(page.panelCalls.length === 1 && page.panelCalls[0].mode === 'ideas' && /^\[회의용\] 여러 AI한테/.test(page.panelCalls[0].q) && Object.keys(page.panelCalls[0]).sort().join() === 'mode,q,rounds' && page.panelCalls[0].rounds === 2, '보내자마자(동의 단계 없이) 회의가 시작되고, 회의용 질문은 Taloric(Haiku)이 만든 것이다. 다른 AI에는 질문과 mode, 2차 토론(rounds) 만 간다');
  ok(await page.locator('.panel .panel-btn:has-text("이해했어요")').count() === 0, '전달 동의 단추가 없다');
  ok(await page.locator('.panel-st .spr').count() >= 1 && /Claude 생각하는 중/.test(await page.textContent('.panel-sts')), '기다리는 동안 AI마다(Claude 포함) 캐릭터가 있는 한 줄');
  ok(await page.locator('.panel-tabs').isHidden() && await page.locator('.panel-btn').isHidden(), '기다리는 동안은 탭과 단추 없이 상태 줄만');
  releasePanel();
  await page.waitForFunction(() => /Gemini 답변 완료/.test(document.querySelector('.panel-sts').textContent));
  await shot(page, 'meeting-status');
  await page.evaluate(() => window.__releaseHaiku());
  await page.waitForSelector('.panel-sum');
  ok(await page.locator('.msg.bot:not(.panel-host)').count() === 0, 'Taloric 이 따로 끼어들어 일반 답변을 하지 않는다(회의 결과만 보인다)');
  ok(!(await page.evaluate(() => window.__ai.some((t) => !/Rewrite the user|Brainstorm ideas|brainstorming answers/.test(t)))), '일반 대화용 AI 호출이 없다');
  ok(await page.locator('.panel-sts').isHidden() && await page.locator('.panel-tabs').isVisible() && /Claude/.test(await page.textContent('.panel-tabs')) && await page.locator('.panel-btn').isHidden(), '다 모이면 상태 줄이 탭과 종합으로 바뀐다(따로 누를 단추 없음)');
  ok(page.panelCalls.length === 1, '회의는 한 번만 돈다');
  ok(/독자를 먼저 정하기/.test(await page.textContent('.panel-pane')) && /눈에 띄는 아이디어/.test(await page.textContent('.panel-pane')) && /아이디어 2개를 모았어요/.test(await page.textContent('.panel-head')), '종합 = 아이디어 모음, 눈에 띄는 아이디어');
  await shot(page, 'meeting-result');
  ok(await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('taloric.v1.convos'))[0]; return c.meeting === true && !c.projectId; }), '대화에 meeting 표시만 붙는다');
  ok(await page.locator('#history .conv.meet').count() === 1 && await page.locator('#meetBanner').isVisible(), '지난 대화 목록에 회의 표시, 대화 안에서도 회의 머리띠');

  // 두 번째 질문도 보내자마자 시작
  page.holdPanel = null; await page.evaluate(() => { window.__holdHaiku = null; window.__rewriteFail = true; });
  await say(page, '제목은 어떻게 지을까?');
  for (let i = 0; i < 100 && page.panelCalls.length < 2; i++) await page.waitForTimeout(100);
  await page.waitForSelector('.panel-sum');
  ok(page.panelCalls.length === 2 && page.panelCalls[1].q === '제목은 어떻게 지을까?', '질문마다 자동으로 회의. 하이쿠가 실패하면 사용자가 쓴 말 그대로 보낸다');
  // bf: 일반 답변(.msg.bot > .bubble)의 글자 크기를 임시 말풍선으로 잰다(내 말풍선은 1px 더 크다)
  const w = await page.evaluate(() => { const b = { width: 0 }, p = document.querySelector('.panel-host .panel-body').getBoundingClientRect(); return { bf: (() => { const m = document.createElement('div'); m.className = 'msg bot'; const bb = document.createElement('div'); bb.className = 'bubble'; bb.textContent = '일반 답변'; m.appendChild(bb); document.querySelector('.thread').appendChild(m); const f = parseFloat(getComputedStyle(bb).fontSize); m.remove(); return f; })(),  pf: parseFloat(getComputedStyle(document.querySelector('.panel-host .panel-pane')).fontSize), bw: b.width, pw: p.width }; });
  ok(w.bf === w.pf && w.pw > 400, '결과 글자 크기가 일반 답변과 같고 폭이 넓다: ' + JSON.stringify(w));

  // ===== 일반 대화와 섞이지 않는다 =====
  await page.click('#newBtn');
  ok(await page.locator('#meetBanner').isHidden() && !/아이디어가 필요한/.test(await page.getAttribute('#input', 'placeholder')), '새 대화: 회의 머리띠와 칩이 사라진다');
  await say(page, '오늘 날씨 어때?');
  await page.waitForSelector('.msg.bot .bubble');
  await page.waitForTimeout(500);
  ok(await page.locator('.panel').count() === 0 && page.panelCalls.length === 2, '일반 대화 답 밑에는 「여러 AI에게 물어보기」가 없고 회의도 안 돈다(서버 호출 그대로)');
  ok(await page.evaluate(() => !JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].meeting), '일반 대화에는 meeting 표시가 없다');
  // 회의 대화를 다시 열면 회의 화면
  await page.click('#history .conv.meet .conv-open');
  ok(await page.locator('#meetBanner').isVisible(), '지난 회의를 목록에서 열면 회의 머리띠');
  await page.click('#newBtn');
  ok(await page.locator('#meetBanner').isHidden(), '새 대화를 누르면 회의 머리띠 닫힘');
  // 빈 새 대화에서 회의를 시키면 빈 대화가 남지 않는다
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos')).length);
  await say(page, 'AI 회의 해 줘: 동아리 이름 후보');
  await page.waitForSelector('.panel-sum');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos')));
  ok(after.length === before + 1 && after.every((c) => c.messages.length > 0) && after[0].meeting === true, '빈 새 대화에서 시켜도 빈 대화가 남지 않고 회의 대화 하나만 생긴다');
  await page.close();

  // ===== 폰 =====
  const ph = await open({ viewport: { width: 390, height: 780 } });
  await ph.click('#burger'); await ph.waitForTimeout(350);
  ok(await ph.locator('#meetNav').isHidden(), '폰: 서랍에도 AI 회의 단추가 없다');
  await ph.click('#scrim', { position: { x: 380, y: 400 } }).catch(() => {});
  await pickMeeting(ph);
  await ph.waitForTimeout(350);
  await say(ph, MEET_ASK); await ph.waitForSelector('.panel-sum');
  ok(await ph.locator('#meetBanner').isVisible(), '폰: 회의 대화 머리띠');
  ok(await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '폰: 가로로 넘치지 않는다');
  await shot(ph, 'meeting-phone');
  await ph.close();

  await browser.close(); srv.close();
  assert.deepStrictEqual(errors, [], '콘솔 오류: ' + errors.join(' | '));
  console.log('meeting-ui browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
