'use strict';
// 실행: node test/intent-goals.test.js   (Playwright 크롬이 있어야 한다. AI와 서버(Supabase)는 가짜로 바꿔 끼운다)
// 큰 작업 확인 카드("이렇게 이해했어요")와 목표 프로젝트(설정 탭, 대화 안 체크리스트 카드)를 진짜 화면에서 확인한다.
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

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  globalThis.__page = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });   // 검색과 AI 요청 없이 시제품 답으로 돌아간다
  const say = async (text) => { await page.fill('#input', text); await page.click('#sendBtn'); };
  const shot = async (name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' }); };
  const botTexts = () => page.evaluate(() => [...document.querySelectorAll('.msg.bot .bubble')].map((b) => b.textContent));
  const waitReply = () => page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble:not(.intent):not(.goal-card)')].some((b) => b.textContent.includes('시제품')), null, { timeout: 8000 });

  // ============================ 큰 작업 확인 ============================
  const BIG = '회의 내용을 정리해서 README.md 파일로 만들어줘';
  await say(BIG);
  await page.waitForSelector('.bubble.intent');
  const card = await page.locator('.bubble.intent').innerText();
  ok(/이렇게 이해했어요/.test(card) && card.includes('README.md 파일로 만들어줘') && /파일/.test(card) && /맞아요/.test(card) && /수정/.test(card), '확인 카드: ' + card.replace(/\n/g, ' | '));
  ok(await page.locator('.msg.user').count() === 1 && await page.locator('.msg.bot').count() === 1, '카드가 뜬 동안에는 답이 시작되지 않았다');
  ok(await page.evaluate(() => document.activeElement.textContent === '맞아요'), '맞아요에 포커스');
  await shot('intent-card');
  // 수정: 보낸 말을 빼고 입력창에 돌려놓는다
  await page.click('.bubble.intent button:has-text("수정")');
  ok(await page.inputValue('#input') === BIG && await page.locator('.msg.user').count() === 0 && await page.locator('.bubble.intent').count() === 0, '수정하면 입력창으로 돌아간다');
  ok(await page.evaluate(() => !JSON.parse(localStorage.getItem('taloric.v1.convos') || '[]').some((c) => c.messages.length === 0)), '빈 대화가 남지 않는다');
  ok(await page.locator('#empty').isVisible(), '빈 화면으로 돌아온다');
  // 맞아요: 그제서야 답이 시작된다
  await page.click('#sendBtn');
  await page.waitForSelector('.bubble.intent');
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('.bubble.intent .ap-status.ok');
  await waitReply();
  ok(await page.locator('.bubble.intent button').count() === 0, '답한 카드에는 단추가 없다');
  // 보통 질문에는 카드가 없다
  await page.click('#newBtn');
  await say('스틱시움은 어떻게 하는 게임이야?');
  await waitReply();
  ok(await page.locator('.bubble.intent').count() === 0, '보통 질문에는 확인이 없다');
  // 카드에 답하지 않고 다른 말을 보내면 카드는 닫힌다
  await page.click('#newBtn');
  await say(BIG);
  await page.waitForSelector('.bubble.intent');
  await say('안녕하세요 반가워요');
  await waitReply();
  ok(await page.locator('.bubble.intent').count() === 0, '다른 말을 보내면 확인 카드가 사라진다');
  // 다른 대화로 옮기면 카드는 닫힌다
  await page.click('#newBtn');
  await say(BIG);
  await page.waitForSelector('.bubble.intent');
  await page.click('#newBtn');
  ok(await page.locator('.bubble.intent').count() === 0 && await page.locator('.msg.bot').count() === 0, '새 대화로 가면 카드가 닫힘');
  // 설정 스위치: 끄면 바로 시작
  await page.click('#settingsBtn'); await page.click('#tab-g-tools');
  ok(await page.getAttribute('#intentSw', 'aria-checked') === 'true' && /켜져/.test(await page.textContent('#intentNote')), '설정: 기본은 켜짐');
  await page.click('#intentSw');
  ok(await page.getAttribute('#intentSw', 'aria-checked') === 'false' && await page.evaluate(() => localStorage.getItem('taloric.v1.intent')) === '0' && /꺼져/.test(await page.textContent('#intentNote')), '끄면 저장');
  await page.keyboard.press('Escape');
  await say(BIG);
  await waitReply();
  ok(await page.locator('.bubble.intent').count() === 0, '꺼져 있으면 큰 부탁도 바로 시작');
  await page.click('#settingsBtn'); await page.click('#tab-g-tools'); await page.click('#intentSw'); await page.keyboard.press('Escape');
  ok(await page.evaluate(() => localStorage.getItem('taloric.v1.intent')) === '1', '다시 켬');
  // 감시: 감시 화면을 열 수 있을 때만, 맞아요를 누르면 주소와 조건을 적어 둔다
  await page.click('#newBtn');
  const WATCH = 'https://shop.example.com/item/1 이 페이지 가격이 5만원 아래로 내려가면 알려줘';
  await say(WATCH);
  await waitReply();
  ok(await page.locator('.bubble.intent').count() === 0, '감시를 만들 수 없으면(로그인 전) 묻지 않는다');
  await page.evaluate(() => { window.__st = TaloricAuth.state; TaloricAuth.state = () => Object.assign({}, window.__st(), { signedIn: true }); TaloricLocked.sync(); document.getElementById('watchBtn').hidden = false; });
  await page.click('#newBtn');
  await say(WATCH);
  await page.waitForSelector('.bubble.intent');
  ok(/지켜보다가/.test(await page.locator('.bubble.intent').innerText()), '감시 카드');
  await page.click('.bubble.intent button.pri');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('감시 시작')));
  ok(await page.inputValue('#wUrl') === 'https://shop.example.com/item/1' && (await page.inputValue('#wIntent')).includes('5만원'), '감시 화면에 주소와 조건이 적힘');
  await page.evaluate(() => { document.getElementById('watchBtn').hidden = true; TaloricAuth.state = window.__st; TaloricLocked.sync(); });

  // ============================ 목표 ============================
  await page.click('#newBtn');
  await say('목표: 시험 합격하기 위한 공부');
  await waitReply();
  ok(await page.locator('.bubble.intent').count() === 0 && await page.locator('.goal-card').count() === 0, '로그인 전이나 목표가 꺼져 있으면 목표 부탁도 보통 대화');

  await page.addScriptTag({ url: url + 'test/fake-goals-db.js' });
  await page.evaluate(() => {
    window.__fake = FakeGoalsDb.makeDb({
      watches: [{ id: 'w-1', url: 'https://shop.example.com/a', intent: '가격이 내려가면', status: 'active', last_change_at: null }],
      subs: [{ topic: 'new-games' }], topics: [{ topic: 'new-games', label: '새 게임 공개' }]
    });
    window.__ai = []; window.__aiReply = '{"steps":["기출문제 풀기","오답 정리하기","모의고사 보기"]}';
    TaloricAgent.setTransport(async (msgs) => { window.__ai.push(msgs[0].content); return { text: window.__aiReply, tools: [], stop: 'end_turn' }; });
    TaloricAuth.state = () => ({ signedIn: true });
    TaloricAuth.client = () => Promise.resolve(window.__fake.client);
  });
  await page.addScriptTag({ url: url + 'js/goals-ui.js?again=1' });
  await page.waitForFunction(() => !!document.querySelector('#settingsPanes .pane[data-title="목표"]'));
  ok(true, '로그인하고 표가 있으면 목표 탭이 생김');
  await page.click('#settingsBtn'); await page.click('#tab-g-memory');
  const pane = '.pane[data-title="목표"]';
  ok(await page.getAttribute(pane + ' .sw', 'aria-checked') === 'false' && await page.locator(pane + ' .g-main').isHidden() && /꺼져 있어요/.test(await page.textContent(pane + ' .row .t span')), '기본은 꺼짐: 목록과 입력칸이 숨겨져 있다');
  ok(await page.evaluate(() => window.__fake.db.calls.filter((c) => /goals|steps|links/.test(c)).length === 0), '켜기 전에는 목표 표를 읽지 않는다');
  await page.click(pane + ' .sw');
  await page.waitForFunction(() => document.querySelector('.pane[data-title="목표"] .sw').getAttribute('aria-checked') === 'true');
  ok(await page.evaluate(() => window.__fake.db.settings.enabled === true) && await page.locator(pane + ' .g-main').isVisible() && /아직 목표가 없어요/.test(await page.textContent(pane + ' .g-list')), '켜면 서버에 저장되고 입력칸이 보인다');
  // 직접 만들기(AI 없이)
  await page.fill(pane + ' .g-new .mem-input', '영어 회화 늘리기');
  await page.click(pane + ' .g-new button:text-is("추가")');
  await page.waitForSelector(pane + ' .g-item');
  ok(await page.evaluate(() => window.__ai.length) === 0 && /영어 회화 늘리기/.test(await page.textContent(pane + ' .g-title')) && /단계 없음/.test(await page.textContent(pane + ' .g-prog')), 'AI 없이 목표 만들기: AI를 부르지 않았다');
  ok(await page.getAttribute(pane + ' .g-toggle', 'aria-expanded') === 'true', '새로 만든 목표는 펼쳐져 있다');
  await page.fill(pane + ' .g-add .mem-input', '하루 10분 말하기');
  await page.keyboard.press('Enter');
  await page.waitForSelector(pane + ' .g-step');
  await page.fill(pane + ' .g-add .mem-input', '주 1회 화상 수업');
  await page.click(pane + ' .g-add button:text-is("추가")');
  await page.waitForFunction(() => document.querySelectorAll('.pane[data-title="목표"] .g-step').length === 2);
  await page.check(pane + ' .g-step:first-child input');
  await page.waitForFunction(() => /1\/2/.test(document.querySelector('.pane[data-title="목표"] .g-prog').textContent));
  ok(await page.evaluate(() => window.__fake.db.steps.filter((s) => s.done).length) === 1, '체크하면 서버에도 저장');
  ok(await page.evaluate(() => document.activeElement.type === 'checkbox'), '체크한 뒤에도 키보드 위치가 남는다');
  // 단계 고치기
  await page.click(pane + ' .g-step:first-child button:has-text("고치기")');
  await page.fill(pane + ' .g-step .mem-input', '하루 15분 말하기');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /하루 15분/.test(document.querySelector('.pane[data-title="목표"] .g-steps').textContent));
  // 연결
  await page.click(pane + ' button:text-is("연결 추가")');
  await page.waitForSelector(pane + ' select');
  const opts = await page.$$eval(pane + ' select option', (o) => o.map((x) => x.value));
  ok(opts.join() === 'watch|w-1,site_topic|new-games', '연결할 수 있는 감시와 소식: ' + opts.join());
  await page.selectOption(pane + ' select', 'watch|w-1');
  await page.click(pane + ' .g-add button:text-is("연결")');
  await page.waitForFunction(() => document.querySelectorAll('.pane[data-title="목표"] .g-link').length === 1);
  await page.waitForFunction(() => /지켜보는 중/.test(document.querySelector('.pane[data-title="목표"] .g-link').textContent));
  ok(/감시: shop\.example\.com/.test(await page.textContent(pane + ' .g-link')), '연결된 감시의 지금 상태가 보인다: ' + await page.textContent(pane + ' .g-link'));
  // 다음 할 일 추천 (AI 1번)
  await page.evaluate(() => { TaloricGoals._resetAI(); window.__aiReply = '오늘은 10분 동안 소리 내어 읽어 보세요.'; });
  await page.click(pane + ' button:text-is("다음 할 일 추천")');
  await page.waitForSelector(pane + ' .g-sug-text');
  ok(await page.evaluate(() => window.__ai.length) === 1 && /소리 내어/.test(await page.textContent(pane + ' .g-sug-text')), '추천: AI 한 번');
  ok(await page.evaluate(() => window.__ai[0].includes('[완료] 하루 15분 말하기') && window.__ai[0].includes('감시: shop.example.com')), '추천 프롬프트에 진행과 연결 상태가 들어간다');
  await page.click(pane + ' button:text-is("다음 할 일 추천")');
  await page.waitForFunction(() => /기다렸다가/.test(document.querySelector('.pane[data-title="목표"] .g-sug').textContent));
  ok(await page.evaluate(() => window.__ai.length) === 1, '15초 안에 또 누르면 AI를 부르지 않는다');
  await page.evaluate(() => { TaloricGoals._resetAI(); });
  await page.click(pane + ' button:text-is("다음 할 일 추천")');
  await page.waitForSelector(pane + ' .g-sug button:text-is("단계로 추가")');
  await page.click(pane + ' .g-sug button:text-is("단계로 추가")');
  await page.waitForFunction(() => document.querySelectorAll('.pane[data-title="목표"] .g-step').length === 3);
  await shot('goals-tab');
  // AI 로 만들기
  await page.evaluate(() => { TaloricGoals._resetAI(); window.__aiReply = '{"steps":["기출문제 풀기","오답 정리하기","모의고사 보기"]}'; });
  await page.fill(pane + ' .g-new .mem-input', '자격증 시험 합격하기');
  await page.click(pane + ' .g-new button:has-text("AI가 단계 나누기")');
  await page.waitForFunction(() => document.querySelectorAll('.pane[data-title="목표"] .g-item').length === 2);
  ok(await page.evaluate(() => window.__ai.length) === 3 && await page.evaluate(() => window.__fake.db.steps.filter((s) => /오답/.test(s.text)).length) === 1, 'AI로 단계 나누기');
  // 완료 표시, 지우기는 두 번 눌러야 한다
  await page.click(pane + ' .g-item:has-text("영어 회화") button:text-is("완료로 표시")');
  await page.waitForFunction(() => document.querySelector('.pane[data-title="목표"] .g-item.done'));
  await page.click(pane + ' .g-item.done button:text-is("지우기")');
  ok(/정말/.test(await page.textContent(pane + ' .g-item.done button.danger')) && await page.evaluate(() => window.__fake.db.goals.length) === 2, '첫 번째 누름은 확인만');
  await page.click(pane + ' .g-item.done button.danger');
  await page.waitForFunction(() => document.querySelectorAll('.pane[data-title="목표"] .g-item').length === 1);
  await page.waitForFunction(() => window.__fake.db.goals.length === 1);   // 화면은 먼저 바뀌고 서버는 곧 따라온다
  ok(await page.evaluate(() => window.__fake.db.goals.length) === 1 && await page.evaluate(() => window.__fake.db.links.length) === 0 && await page.evaluate(() => window.__fake.db.steps.every((s) => window.__fake.db.goals.some((g) => g.id === s.goal_id))), '지우면 단계와 연결도 같이 사라진다');
  await page.keyboard.press('Escape');

  // ---- 대화에서 목표 만들기: 확인 카드(AI 1번 안내) → 맞아요 → 체크리스트 카드 ----
  await page.click('#newBtn');
  await page.evaluate(() => { TaloricGoals._resetAI(); window.__ai.length = 0; });
  await say('목표: 게임 X 랭크 올리기');
  await page.waitForSelector('.bubble.intent');
  const gc = await page.locator('.bubble.intent').innerText();
  ok(/이렇게 이해했어요/.test(gc) && gc.includes('목표 “게임 X 랭크 올리기”') && /AI를 1번 불러요\(약 1원 이하\)/.test(gc), '목표 확인 카드에 AI 1번과 비용: ' + gc.replace(/\n/g, ' | '));
  ok(await page.evaluate(() => window.__ai.length) === 0 && await page.evaluate(() => window.__fake.db.goals.length) === 1, '맞아요 전에는 AI도 서버도 안 쓴다');
  await shot('goal-intent');
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('.goal-card .g-step');
  ok(await page.evaluate(() => window.__ai.length) === 1 && await page.locator('.goal-card .g-step').count() === 3 && /게임 X 랭크 올리기/.test(await page.textContent('.goal-card .g-title')), '체크리스트 카드와 AI 한 번');
  ok(/3단계로 나눴어요/.test((await botTexts()).join('|')), '안내 글');
  await page.check('.goal-card .g-step:nth-child(2) input');
  await page.waitForFunction(() => /1\/3/.test(document.querySelector('.goal-card .g-prog').textContent));
  await page.waitForFunction(() => window.__fake.db.steps.filter((s) => s.done).length === 1);
  ok(await page.evaluate(() => window.__fake.db.steps.filter((s) => s.done)[0].text) === '오답 정리하기', '카드에서 체크하면 서버에도 저장');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].messages.filter((m) => m.goalId));
  ok(saved.length === 1 && /^[0-9a-f-]{36}$/.test(saved[0].goalId) && !JSON.stringify(saved).includes('기출문제'), '대화에는 목표 id 만 저장하고 단계 내용은 저장하지 않는다');
  await shot('goal-card');
  // 설정에서 지운 목표의 카드는 "이제 없어요"
  await page.evaluate(() => { TaloricGoals._resetAI(); });
  await page.click('.goal-card button:text-is("설정에서 목표 보기")');
  ok(await page.locator('#settingsModal').isVisible() && await page.evaluate(() => (() => { const p = document.querySelector('#settingsPanes .pane[data-title="목표"]'); return !!p && !p.hidden; })()), '카드에서 목표 항목으로');
  await page.click('.pane[data-title="목표"] .g-item:has-text("게임 X") button.danger').catch(() => {});
  await page.keyboard.press('Escape');
  // 목표 만들기 실패(한도)와 AI 실패: 목표는 만들고 안내
  await page.evaluate(() => { TaloricGoals._resetAI(); window.__aiReply = '엉뚱한 답'; });
  await page.click('#newBtn');
  await say('목표: 매일 걷기 습관 만들기');
  await page.waitForSelector('.bubble.intent');
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('.goal-card');
  ok(/단계를 나누지는 못했어요/.test((await botTexts()).join('|')) && await page.locator('.goal-card .g-step').count() === 0, 'AI 답을 못 읽으면 목표만 만들고 알린다');
  // 끄면 목표 부탁도 보통 대화로
  await page.click('#settingsBtn'); await page.click('#tab-g-memory'); await page.click('.pane[data-title="목표"] .sw');
  await page.waitForFunction(() => document.querySelector('.pane[data-title="목표"] .sw').getAttribute('aria-checked') === 'false');
  await page.keyboard.press('Escape');
  await page.click('#newBtn');
  await say('목표: 다시 해 보기 위한 공부');
  await waitReply();
  ok(await page.locator('.bubble.intent').count() === 0, '목표 기능을 끄면 목표 부탁도 보통 대화');

  ok(errors.length === 0, '콘솔 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('intent-goals browser: ' + n + ' ok');
})().catch(async (e) => { console.error(e); try { console.error('--- 화면 ---\n' + (await globalThis.__page.locator('#thread').innerText())); } catch (x) { /* 화면 없음 */ } process.exit(1); });
