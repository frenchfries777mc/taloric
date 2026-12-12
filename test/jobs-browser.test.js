'use strict';
// 실행: node test/jobs-browser.test.js   (Playwright 크롬 필요) 맡겨 두는 일 카드: 입력창 위 카드, 끝나면 결과가 대화에 저장, 일반 대화 ↔ 프로젝트 옮기기, 프로젝트 화면의 일반 대화 목록
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('jobs-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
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
  await page.goto('http://localhost:' + srv.address().port + '/');
  const PID = '11111111-1111-4111-8111-111111111111';
  const r = await page.evaluate(async (PID) => {
    const out = {}, A = TaloricApp, J = TaloricJobs, tray = document.getElementById('jobTray');
    const P = TaloricProjects;
    TaloricAuth.state = () => ({ signedIn: true });
    const st = P.state(); st.available = true; st.enabled = true; st.loaded = true; st.projects = [{ id: PID, name: '영어 공부', instructions: '쉬운 말로', items: [], use_wiki: false, use_memory: false }];
    const gid = A.addGeneral({ user: '생수 담아 줘', bot: '네' });
    out.gen = A.convs().filter((c) => c.id === gid)[0].projectId === '';
    // 1. 시작: 카드가 입력창 위에 보이고 중단 단추만 있다
    const h = J.start({ kind: 'web', title: '생수 담기', convId: gid, prompt: '생수 담아 줘', stop() { out.stopped = true; } });
    h.note('2단계 · 검색');
    out.trayShown = !tray.hidden && tray.nextElementSibling !== null && tray.parentElement.id === 'composer';
    out.runText = tray.textContent; out.runBtns = [...tray.querySelectorAll('button')].map((b) => b.textContent);
    tray.querySelector('button').click(); out.stopped = out.stopped === true;
    // 채팅은 그대로 쓸 수 있다: 입력이 막히지 않는다
    out.inputOk = !document.getElementById('input').disabled;
    // 2. 끝나면 결과가 카드에 붙고 대화에 저장되고, 알림이 뜬다
    h.finish(true, '장바구니에 담았어요', {});
    out.doneText = tray.textContent; out.doneBtns = [...tray.querySelectorAll('button')].map((b) => b.textContent);
    out.toast = !!document.getElementById('jobToast');
    out.saved = (() => { const raw = JSON.parse(localStorage.getItem('taloric.v1.convos') || localStorage.getItem(Object.keys(localStorage).find((k) => /convos|chats/.test(k))) || '[]'); const c = raw.filter((x) => x.id === gid)[0]; return c ? c.messages.map((m) => m.text) : null; })();
    // 3. 일반 대화 → 프로젝트: 옮기기에서 프로젝트를 고르면 그 대화째 들어간다
    [...tray.querySelectorAll('button')].filter((b) => b.textContent === '옮기기')[0].click();
    const sel = tray.querySelector('select'); out.opts = [...sel.options].map((o) => o.textContent);
    sel.value = PID; sel.dispatchEvent(new Event('change'));
    out.moved = A.convs().filter((c) => c.id === gid)[0].projectId === PID;
    // 4. 프로젝트 → 일반 대화: 처음 부탁과 결과가 새 일반 대화로 간다(AI 호출 없음)
    [...tray.querySelectorAll('button')].filter((b) => b.textContent === '옮기기')[0].click();
    out.opts2 = [...tray.querySelector('select').options].map((o) => o.textContent);
    const before = A.convs().length, s2 = tray.querySelector('select'); s2.value = 'general'; s2.dispatchEvent(new Event('change'));
    const nc = A.convs().filter((c) => !c.projectId).sort((a, b) => b.updated - a.updated)[0];
    out.sent = A.convs().length === before + 1 && nc.title === '생수 담아 줘';
    out.cardGone = tray.hidden;
    // 5. 프로젝트 안 질문에 붙는 글에 일반 대화 현황이 들어간다
    out.block = P.forConv({ projectId: PID }) ? P.forConv({ projectId: PID }).block : null;
    // 6. 회의 대화는 프로젝트로 옮기지 않는다
    out.noMeet = A.moveConv('nope', PID) === false;
    return out;
  }, PID);
  ok(r.gen, '새 일반 대화'); ok(r.trayShown, '카드가 입력창(composer) 안 위쪽에 보인다');
  ok(r.runText.includes('웹 작업 · 생수 담기') && r.runText.includes('2단계 · 검색') && r.runBtns.join() === '중단', '진행 중 카드: ' + r.runText + r.runBtns);
  ok(r.stopped && r.inputOk, '중단 단추와 채팅 입력');
  ok(r.doneText.includes('끝났어요. 장바구니에 담았어요') && r.doneBtns.join() === '열기,옮기기', '끝난 카드: ' + r.doneText + r.doneBtns);
  ok(r.toast, '알림');
  ok(r.saved && r.saved.some((t) => /^웹 작업 결과 · 생수 담기\n장바구니에 담았어요/.test(t)), '결과가 대화에 저장: ' + JSON.stringify(r.saved));
  ok(r.opts.join() === '어디로 옮길까요?,프로젝트 · 영어 공부' && r.moved, '프로젝트로 옮기기: ' + r.opts);
  ok(r.opts2.join() === '어디로 옮길까요?,일반 대화로 보내기' && r.sent && r.cardGone, '일반 대화로 보내기: ' + r.opts2);
  ok(r.block && r.block.includes('[일반 대화 현황]') && r.block.includes('생수 담아 줘'), '프로젝트 질문에 일반 대화 현황: ' + r.block);
  ok(r.noMeet, '없는 대화는 옮기지 않는다');
  ok(!errors.length, '오류 없음: ' + errors.join('|'));
  console.log('jobs-browser.test.js: ' + n + ' passed');
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
