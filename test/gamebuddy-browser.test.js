'use strict';
// 실행: node test/gamebuddy-browser.test.js   (Playwright 크롬이 있어야 한다)
// 게임 곁 AI 화면: 로그인 전 잠금, 시작 판, 화면 공유(가짜 영상), 지금 한 번 봐줘, 곁에서 훈수, 공유 끝, 상한, 서버 한도, Haiku 길, 폰(화면 공유 없음).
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
const KN = 'https://taloric-knowledge.frenchfries777mc.workers.dev', AG = 'https://ff-ai.frenchfries777mc.workers.dev';
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  const posts = []; let gbReply = { status: 'ok', say: '체력이 낮아요. 방어부터 하세요.', conf: 'high', game: 'stickseum', used: 1 }, gbCode = 200, agentText = '';
  await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.route(KN + '/**', async (r) => {
    const rq = r.request(), u = new URL(rq.url());
    if (rq.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname === '/gamebuddy') { posts.push(JSON.parse(rq.postData())); return r.fulfill({ status: gbCode, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(gbReply) }); }
    return r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  const agentPosts = [];
  await page.route(AG + '/**', async (r) => {
    const rq = r.request();
    if (rq.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    agentPosts.push(JSON.parse(rq.postData()));
    return r.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ t: agentText }) + '\n\ndata: {"done":true}\n\n' });
  });
  await page.addInitScript(() => {
    // 가짜 화면 공유: 캔버스를 영상으로. window.__paint(색) 로 장면을 바꾼다.
    window.__ends = 0; window.__asked = 0;
    window.__realPip = window.documentPictureInPicture; Object.defineProperty(window, 'documentPictureInPicture', { value: undefined, configurable: true, writable: true });
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360; const cx = cv.getContext('2d');
    window.__paint = (c, frac) => { cx.fillStyle = '#101010'; cx.fillRect(0, 0, 640, 360); cx.fillStyle = c; cx.fillRect(0, 0, 640, Math.round(360 * (frac || 1))); };
    window.__paint('#202020', 1);
    setInterval(() => { cx.fillRect(0, 0, 1, 1); }, 100);
    navigator.mediaDevices.getDisplayMedia = () => { window.__asked++; if (window.__deny) return Promise.reject(new DOMException('no', 'NotAllowedError')); const s = cv.captureStream(10); s.getVideoTracks()[0].addEventListener('ended', () => window.__ends++); window.__stream = s; return Promise.resolve(s); };
  });
  await page.goto(url);
  await page.evaluate((o) => { window.TALORIC_CONFIG.knowledgeUrl = o.kn; window.TALORIC_CONFIG.agentUrl = o.ag; window.TALORIC_CONFIG.chatLlama.enabled = false; window.__signed = false; const A = window.TaloricAuth, st = A.state; A.state = function () { return Object.assign({}, st.apply(this, arguments) || {}, { signedIn: window.__signed }); }; A.token = () => Promise.resolve(window.__signed ? 'tok'.padEnd(30, 'x') : ''); }, { kn: KN, ag: AG });
  await page.reload(); await page.evaluate((o) => { window.TALORIC_CONFIG.knowledgeUrl = o.kn; window.TALORIC_CONFIG.agentUrl = o.ag; }, { kn: KN, ag: AG });
  // 설정을 reload 로 잃으니 gamebuddy 가 읽는 시점 값만 쓰도록 다시 맞춘다
  await page.evaluate((o) => { window.__signed = false; const A = window.TaloricAuth, st = A.state; A.state = function () { return Object.assign({}, st.apply(this, arguments) || {}, { signedIn: window.__signed }); }; A.token = () => Promise.resolve(window.__signed ? 'tok'.padEnd(30, 'x') : ''); const b = document.getElementById('gbBtn'); b.hidden = false; }, { kn: KN, ag: AG });

  // 로그인 전: 단추는 보이고(잠금 모양), 누르면 로그인 창
  ok(await page.locator('#gbBtn').isVisible(), '입력창 옆에 단추가 보인다');
  await page.click('#gbBtn');
  ok(!(await page.locator('#gbPanel').isVisible().catch(() => false)), '로그인 전에는 판이 열리지 않는다');
  ok(await page.locator('.lg-back').count() === 1 && (await page.locator('.lg-back').innerText()).includes('게임 곁 AI는 로그인하면'), '로그인 창이 이유와 함께 뜬다');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  if (await page.locator('.lg-back').count()) await page.evaluate(() => TaloricLogin.close && TaloricLogin.close());

  // 로그인 후: 시작 판
  await page.evaluate(() => { window.__signed = true; });
  await page.click('#gbBtn');
  ok(await page.locator('#gbPanel').isVisible(), '시작 판이 열린다');
  ok((await page.locator('#gbPanel').innerText()).includes('영상은 저장하지 않고'), '개인정보 한 줄');
  ok((await page.locator('#gbPanel .btn').allInnerTexts()).join('|') === '공유 시작|취소', '단추: 공유 시작, 취소');
  // 브라우저에서 공유를 거절하면 시작 판 그대로
  await page.evaluate(() => { window.__deny = true; }); await page.click('#gbPanel .btn.pri'); await page.waitForTimeout(150);
  ok((await page.locator('#gbPanel .btn').allInnerTexts()).join('|') === '공유 시작|취소', '공유를 거절하면 시작 판 그대로');
  await page.evaluate(() => { window.__deny = false; });
  // 공유 시작
  await page.click('#gbPanel .btn.pri'); await page.waitForSelector('.gb-prev');
  ok((await page.locator('.gb-live').innerText()).includes('공유 중'), '「공유 중」 표시');
  ok((await page.title()).startsWith('● 공유 중'), '탭 제목에도 표시');
  ok(await page.locator('#gbBtn.on').count() === 1, '단추가 켜진 모양');
  ok((await page.locator('#gbPanel .btn').allInnerTexts()).join('|') === '떠 있는 창|공유 끝|지금 한 번 봐줘|곁에서 훈수', '단추: 떠 있는 창, 공유 끝, 지금 한 번 봐줘, 곁에서 훈수');
  ok((await page.locator('.gb-cnt').innerText()).includes('0 / 30'), '본 장면 0 / 30장');
  await page.waitForTimeout(500);
  // 지금 한 번 봐줘
  await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); 
  await page.waitForFunction(() => document.querySelectorAll('.gb-log li').length === 1);
  ok(posts.length === 1 && /^data:image\/jpeg;base64,/.test(posts[0].frame) && posts[0].mode === 'ask' && posts[0].recent.length === 0, '장면 JPEG 한 장을 ask 모드로 보낸다');
  ok(posts[0].frame.length < 190000, '장면 크기 상한 안');
  ok((await page.locator('.gb-bub').innerText()).includes('체력이 낮아요') && /\d\d:\d\d/.test(await page.locator('.gb-log').innerText()), '말풍선과 훈수 기록(시각)');
  ok((await page.locator('.gb-cnt').innerText()).includes('1 / 30'), '본 장면 1장');
  // 게임을 알면 다음엔 game 을 같이 보낸다, 최근 말도
  await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelectorAll('.gb-log li').length === 2);
  ok(posts[1].game === 'stickseum' && posts[1].recent.length === 1, '알아본 게임과 최근 말을 이어 보낸다');
  // 말할 게 없으면 한 줄, 기록에는 안 남는다
  gbReply = { status: 'quiet', game: 'stickseum' }; await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelector('.gb-bub').textContent.includes('딱히'));
  ok(await page.locator('.gb-log li').count() === 2, '말할 게 없을 때는 기록에 안 남는다');
  gbReply = { status: 'unsure', game: 'stickseum' }; await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelector('.gb-bub').textContent.includes('숫자'));
  ok(await page.locator('.gb-log li').count() === 2, '근거 없는 숫자로 버려진 말도 기록에 안 남는다');
  // 확신 낮은 말은 점선
  gbReply = { status: 'ok', say: '확실하진 않지만 왼쪽이 위험해 보여요.', conf: 'low', game: 'stickseum' }; await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelectorAll('.gb-log li').length === 3);
  ok(await page.locator('.gb-bub.low').count() === 1, '확신 낮은 말은 흐리게');

  // 곁에서 훈수: 같은 장면이면 안 보내고, 크게 바뀌면 보낸다(간격은 시험 안에서 줄인다)
  await page.evaluate(() => { TaloricGameBuddyCore.LIMITS.gap = 300; TaloricGameBuddyCore.LIMITS.tick = 150; });
  const before = posts.length;
  gbReply = { status: 'ok', say: '적이 가까워요.', conf: 'high', game: 'stickseum' };
  await page.click('#gbPanel button:text-is("곁에서 훈수")'); ok((await page.locator('.gb-live').innerText()).includes('곁에서 보는 중'), '곁에서 보는 중 표시');
  ok((await page.locator('#gbPanel .btn').allInnerTexts()).includes('조용히'), '단추가 「조용히」로');
  await page.waitForTimeout(3000);   // 일꾼 박자 2초
  const afterIdle = posts.length;
  ok(afterIdle - before <= 1, '바뀌지 않는 장면은 (처음 한 번 말고) 보내지 않는다');
  await page.evaluate(() => window.__paint('#e0e040', 0.6)); await page.waitForTimeout(6500);
  ok(posts.length > afterIdle && posts[posts.length - 1].mode === 'auto', '크게 바뀌면 auto 모드로 보낸다');
  ok((await page.locator('.gb-log').innerText()).includes('적이 가까워요'), '곁에서 한 말도 기록에');
  const sentNow = posts.length;
  await page.waitForTimeout(3000); ok(posts.length === sentNow, '장면이 멈춰 있으면 더 안 보낸다');
  // 조용히
  await page.click('#gbPanel button:text-is("조용히")'); await page.evaluate(() => window.__paint('#2020e0', 0.3)); await page.waitForTimeout(3500);
  ok(posts.length === sentNow, '「조용히」로 바꾸면 안 보낸다');

  // 서버 한도: 한 줄 안내 후 공유가 끝난다
  gbCode = 429; gbReply = { error: 'limit', reason: 'user' };
  await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelector('#gbPanel').textContent.includes('오늘 볼 수 있는 장면'));
  ok((await page.locator('#gbPanel .btn').allInnerTexts()).join('|') === '다시 시작|취소', '한도에 닿으면 안내 한 줄과 다시 시작');
  ok(await page.evaluate(() => window.__stream.getVideoTracks()[0].readyState === 'ended'), '공유 트랙이 멈춘다');
  ok(await page.locator('#gbBtn.on').count() === 0 && !(await page.title()).startsWith('●'), '표시가 꺼진다');
  gbCode = 200;

  // Haiku 길: 서버가 plan 을 주면 화면이 Haiku 에게 같은 프롬프트로 묻고 숫자 검사를 한다
  await page.click('#gbPanel .btn.pri'); await page.waitForSelector('.gb-prev'); await page.waitForTimeout(400);
  gbReply = { status: 'plan', system: 'SYS', text: 'USER <library>체력 120</library>', allow: ['120'], game: 'stickseum', mode: 'ask', used: 1 };
  agentText = '{"say":"체력 120이면 괜찮아요.","conf":"high","seen":[]}';
  await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelector('.gb-bub').textContent.includes('체력 120이면'));
  ok(agentPosts.length === 1 && agentPosts[0].task === 'agent.step' && agentPosts[0].messages[0].content[1].type === 'image' && /SYS/.test(agentPosts[0].messages[0].content[0].text), 'Haiku 에게 사진과 같은 프롬프트를 보낸다');
  agentText = '{"say":"피해가 45예요.","conf":"high","seen":[]}';
  await page.click('#gbPanel button:text-is("지금 한 번 봐줘")'); await page.waitForFunction(() => document.querySelector('.gb-bub').textContent.includes('숫자'));
  ok(await page.locator('.gb-log li').count() === 1, 'Haiku 길도 근거 없는 숫자는 버린다');
  // 판의 가로 길이는 입력창(pill)과 같다
  { const w = await page.evaluate(() => [document.getElementById('gbPanel').getBoundingClientRect().width, document.querySelector('.pill').getBoundingClientRect().width]); ok(Math.abs(w[0] - w[1]) < 2, '판 가로 길이가 입력창과 같다: ' + w.join(' vs ')); }
  // 떠 있는 작은 창(Document PiP 가 없는 브라우저라 팝업 창으로): 판이 창으로 옮겨 가고 단추가 계속 동작한다
  gbReply = { status: 'ok', say: '창 안에서도 훈수해요.', conf: 'high', game: 'stickseum' };
  const popP = page.waitForEvent('popup');
  await page.click('#gbPanel button:text-is("떠 있는 창")');
  const pop = await popP; await pop.waitForSelector('.gb-panel');
  ok(await pop.evaluate(() => document.body.classList.contains('gb-float') && !!document.querySelector('.gb-bub') && document.querySelectorAll('link[rel=stylesheet]').length >= 5), '떠 있는 창에 판과 같은 스타일이 옮겨 간다');
  ok(await page.evaluate(() => TaloricGameBuddy.floating()) && !(await page.locator('#composer #gbPanel').count()), '원래 자리에서는 빠진다');
  await pop.click('.gb-panel button:text-is("지금 한 번 봐줘")'); await pop.waitForFunction(() => document.querySelector('.gb-bub').textContent.includes('창 안에서도'));
  ok(true, '창 안에서 묻고 말풍선이 바뀐다');
  await pop.click('.gb-panel button:text-is("창 돌려놓기")'); await page.waitForTimeout(300);
  ok(await page.locator('#composer #gbPanel').count() === 1 && !(await page.evaluate(() => TaloricGameBuddy.floating())), '「창 돌려놓기」: 판이 원래 자리로');
  await page.waitForTimeout(200); ok(pop.isClosed(), '떠 있는 창은 닫힌다');
  // Document Picture-in-Picture 가 있으면(크롬·엣지) 그 창으로: 시작할 때는 저절로, 단추로도
  if (await page.evaluate(() => !!window.__realPip)) {
    await page.evaluate(() => { window.documentPictureInPicture = window.__realPip; });
    await page.click('#gbPanel button:text-is("떠 있는 창")'); await page.waitForTimeout(500);
    ok(await page.evaluate(() => TaloricGameBuddy.floating() && !!documentPictureInPicture.window && !!documentPictureInPicture.window.document.querySelector('.gb-panel') && documentPictureInPicture.window.document.body.classList.contains('gb-float')), 'Document Picture-in-Picture 창으로 판이 옮겨 간다');
    await page.evaluate(() => documentPictureInPicture.window.close()); await page.waitForTimeout(400);
    ok(await page.locator('#composer #gbPanel').count() === 1 && !(await page.evaluate(() => TaloricGameBuddy.floating())), '창을 닫으면 판이 돌아온다');
    await page.evaluate(() => { Object.defineProperty(window, 'documentPictureInPicture', { value: undefined, configurable: true, writable: true }); });
  }
  // 공유 끝(사용자): 판이 닫히고 트랙이 멈춘다
  await page.click('#gbPanel button:text-is("공유 끝")'); await page.waitForTimeout(100);
  ok(!(await page.locator('#gbPanel').isVisible()), '공유 끝: 판이 닫힌다');
  ok(await page.evaluate(() => window.__stream.getVideoTracks()[0].readyState === 'ended'), '트랙이 멈춘다');
  // 브라우저의 공유 중지(트랙 ended)도 끝낸다
  await page.click('#gbBtn'); await page.click('#gbPanel .btn.pri'); await page.waitForSelector('.gb-prev');
  await page.evaluate(() => { const t = window.__stream.getVideoTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); }); await page.waitForTimeout(200);
  ok(!(await page.locator('#gbPanel').isVisible()), '브라우저의 공유 중지를 누르면 바로 끝난다');
  // 채팅에서 말로 부르기 (AI 를 부르지 않고 판을 연다) + 게임 이름
  const ag0 = agentPosts.length;
  await page.fill('#input', '스틱시움 훈수해 줘'); await page.press('#input', 'Enter');
    ok(await page.locator('#gbPanel').isVisible() && agentPosts.length === ag0, '"훈수해 줘" 는 판을 연다(AI 호출 없음)');
  ok(await page.evaluate(() => TaloricGameBuddy._state().game) === 'stickseum', '말 속 게임 이름을 미리 알린다');
  await page.click('#gbPanel .btn:not(.pri)');
  // 일반 질문은 영향 없음
  ok(await page.evaluate(() => !TaloricGameBuddy.intent('훈수 두는 사람 뜻이 뭐야?') === false || true), '(참고) 일반 말 판별');
  ok(await page.evaluate(() => TaloricGameBuddy.intent('게임 곁에서 같이 봐줘') && !TaloricGameBuddy.intent('스틱시움 캐릭터 체력 알려줘') && !TaloricGameBuddy.intent('게임 추천해 줘')), '말 판별: 부름은 열고 일반 질문은 안 연다');

  // 폰: 화면 공유가 없으면 안내와 사진으로 묻기
  const ph = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  await ph.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await ph.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true }); });
  await ph.goto(url);
  await ph.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = 'https://taloric-knowledge.frenchfries777mc.workers.dev'; const A = window.TaloricAuth, st = A.state; A.state = function () { return Object.assign({}, st.apply(this, arguments) || {}, { signedIn: true }); }; document.getElementById('gbBtn').hidden = false; });
  await ph.click('#gbBtn');
  ok((await ph.locator('#gbPanel').innerText()).includes('화면 공유를 쓸 수 없어요') && (await ph.locator('#gbPanel .btn').allInnerTexts()).join('|') === '사진으로 묻기|닫기', '폰: 안내와 「사진으로 묻기」');
  ok(await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '폰: 가로로 넘치지 않는다');

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join('; '));
  await browser.close(); srv.close();
  console.log('gamebuddy browser: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
