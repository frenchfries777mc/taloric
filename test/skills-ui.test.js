'use strict';
// 실행: node test/skills-ui.test.js   (Playwright 크롬이 있어야 한다. AI와 서버(Supabase)는 가짜로 바꿔 끼운다)
// 스킬을 진짜 화면에서 확인한다: 기본 꺼짐, 켜기, 기본 스킬 목록, 입력창 / 목록과 칩, AI에 붙는 글, 자동 고르기와 답 밑 표시,
// 만들기와 프로필 사진(파일 올리기), 계정 저장과 기기→계정 옮기기, 폰 화면.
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
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-skills-db.js'), 'utf8');

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async (opts, o) => {
    o = o || {};
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => errors.push(String(e) + (e.stack || '').split('\n').slice(0, 6).join(' / ')));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    if (o.signed) {
      await page.route('**/js/auth.js', async (route) => {
        const r = await route.fetch(); const body = await r.text();
        await route.fulfill({ response: r, body: body + '\n' + FAKE + '\n;(function(){ window.__fake = FakeSkillsDb.makeDb(' + JSON.stringify(o.db || {}) + '); var A = window.TaloricAuth, s0 = A.state;' +
          'A.state = function () { var s = s0.apply(this, arguments) || {}; return Object.assign({}, s, { signedIn: true }); }; A.client = function () { return Promise.resolve(window.__fake.client); }; })();' });
      });
    }
    if (o.local) await page.addInitScript((rows) => { localStorage.setItem('taloric.v1.skills.local', JSON.stringify(rows)); }, o.local);
    await page.goto(url);
    await page.evaluate(() => {
      window.TALORIC_CONFIG.knowledgeUrl = '';
      window.__ai = [];
      TaloricAgent.setTransport(async (msgs, onText) => { window.__ai.push(JSON.parse(JSON.stringify(msgs))); if (onText) onText('스킬 답이에요'); return { text: '스킬 답이에요', tools: [], stop: 'end_turn' }; });
    });
    return page;
  };
  const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' }); };
  const say = async (page, text) => { await page.fill('#input', text); await page.press('#input', 'Enter'); };
  const lastAI = (page) => page.evaluate(() => { const m = window.__ai[window.__ai.length - 1]; if (!m) return ''; const c = m[m.length - 1].content; return typeof c === 'string' ? c : c.map((x) => x.text || '').join('\n'); });
  const tab = async (page) => { await page.click('#skillNav'); await page.waitForSelector('#skillView .sk-card'); };
  const pane = '#skillView';
  // 진짜 PNG 하나(브라우저 캔버스로 만든 200x120 그림)를 Node 로 가져온다
  const makePng = async (page) => Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 120; const x = c.getContext('2d'); x.fillStyle = '#e88fb0'; x.fillRect(0, 0, 200, 120); x.fillStyle = '#000'; x.fillRect(80, 20, 40, 80); return c.toDataURL('image/png').split(',')[1]; }), 'base64');

  // ================= 기기 저장(로그인 안 함), 설정 없이 기본 켜짐 =================
  const page = await open({ viewport: { width: 1100, height: 800 } });
  await page.waitForSelector('#skillNav');
  ok(await page.locator('#skillNav').isVisible() && /스킬/.test(await page.textContent('#skillNav')), '왼쪽 메뉴에 스킬 항목이 있다');
  ok(await page.evaluate(() => !Array.from(document.querySelectorAll('#settingsTabs button')).some((b) => b.textContent === '스킬')), '설정에는 스킬 탭이 없다');
  await page.fill('#input', '/'); await page.waitForSelector('.sk-slash');
  ok(await page.locator('.sk-si').count() === 5, '켜는 설정 없이 바로 / 목록이 나온다');
  await page.fill('#input', '');
  await page.press('#input', 'Escape');
  // ---- 화면 ----
  await page.click('#skillNav');
  await page.waitForSelector('#skillView .sk-card');
  ok(await page.locator('#skillView').isVisible() && await page.locator('#stage').isHidden() && await page.locator('#composer').isHidden() && await page.locator('#skillNav.active').count() === 1, '스킬 화면: 대화 영역과 입력창은 숨고 목록이 보인다');
  ok((await page.textContent('#skillView h1')) === '스킬' && await page.locator('#skillView .sk-card').count() === 5 && await page.locator('#skillView .sk-tag:has-text("기본")').count() === 5, '기본 스킬 5개');
  ok(await page.locator('#skillView .sk-by:has-text("만든 이 Taloric")').count() === 5, '기본 스킬 카드마다 만든 이 Taloric')
  ok(/글 요약/.test(await page.textContent('#skillView')) && /복습 퀴즈/.test(await page.textContent('#skillView')) && /내 스킬 0 \/ 15개/.test(await page.textContent('#skillView')), '목록과 개수');
  ok(!/Anthropic|AI 회의의 다른 AI|안전 규칙·승인/.test(await page.textContent('#skillView')), '설명 문구 없음');
  await shot(page, 'skills-screen');
  // 기본 스킬 끄기·켜기
  await page.click('#skillView .sk-card:first-child .sw');
  await page.waitForSelector('#skillView .sk-card.off');
  await page.click('#skillView .sk-card:first-child .sw');
  await page.waitForFunction(() => !document.querySelector('#skillView .sk-card.off'));
  // 다른 곳으로 가면 닫힌다
  await page.click('#newBtn');
  ok(await page.locator('#skillView').isHidden() && await page.locator('#stage').isVisible() && await page.locator('#skillNav.active').count() === 0, '새 대화를 누르면 스킬 화면이 닫힌다');

  // ---- 자동 고르기: 설정 없이 첫 질문부터 ----
  await say(page, '이 글 세 줄로 요약해줘 내용은 다음과 같아 긴 문장이에요');
  await page.waitForSelector('.sk-used');
  ok((await lastAI(page)).includes('<스킬 이름="글 요약">') && /글 요약 \(자동\)/.test(await page.textContent('.sk-used')), '켜기 전 없이 딱 맞는 질문에 자동으로 붙는다');
  await page.waitForTimeout(800);

  // ================= / 목록과 칩 =================
  await page.fill('#input', '/복'); await page.waitForSelector('.sk-slash');
  ok(await page.locator('.sk-si').count() === 1 && /\/복습 퀴즈/.test(await page.textContent('.sk-si')), '/복 → 복습 퀴즈만');
  await page.fill('#input', '/'); await page.waitForTimeout(100);
  ok(await page.locator('.sk-si').count() === 5 && await page.locator('.sk-si.sel').count() === 1, '/ 만 치면 5개, 하나가 골라져 있다');
  await page.press('#input', 'ArrowDown');
  ok(await page.evaluate(() => Array.from(document.querySelectorAll('.sk-si')).findIndex((x) => x.classList.contains('sel'))) === 1, '아래 화살표');
  await shot(page, 'skills-slash');
  await page.press('#input', 'Escape');
  ok(await page.locator('.sk-slash').count() === 0 && (await page.inputValue('#input')) === '/', 'Esc 로 닫기(글은 그대로)');
  await page.fill('#input', '/복'); await page.waitForSelector('.sk-slash'); await page.press('#input', 'Enter');
  await page.waitForSelector('.sk-chip');
  ok((await page.inputValue('#input')) === '' && /스킬 · 복습 퀴즈/.test(await page.textContent('.sk-chip')) && /이번 질문만/.test(await page.textContent('.sk-chip')), 'Enter 로 고르면 입력창이 비고 칩이 뜬다');
  await shot(page, 'skills-chip');
  const usedBefore = await page.locator('.sk-used').count();
  await say(page, '안녕 내일 시험이야');
  await page.waitForFunction((n) => document.querySelectorAll('.sk-used').length > n, usedBefore);
  // 복습 퀴즈는 모델에게 스킬 글을 붙이지 않고 코드가 문제와 채점을 맡는다(js/quiz.js, test/quiz-browser.test.js). 자료가 없으면 지어내지 않고 범위를 되묻는다.
  ok(/어떤 범위로 퀴즈를 낼지 알려 주세요/.test(await page.locator('.msg.bot .bubble').last().innerText()), '고른 복습 퀴즈는 자료가 없으면 범위를 되묻는다');
  ok(/스킬 · 복습 퀴즈/.test(await page.locator('.sk-used').last().textContent()) && !/자동/.test(await page.locator('.sk-used').last().textContent()) && await page.locator('.sk-used').last().locator('.sk-off').count() === 0, '답 밑 표시(직접 고름: 끄기 버튼 없음)');
  ok(await page.locator('.sk-chip').count() === 0, '이번 질문만 고른 칩은 보낸 뒤 사라진다');
  const n0 = await page.evaluate(() => window.__ai.length);
  await say(page, '고마워 잘 알겠어');
  await page.waitForTimeout(3500);   // 개그 답이 다 써질 때까지(쓰는 동안 보낸 말은 기다린다)
  ok(await page.evaluate(() => window.__ai.length) === n0 || !(await lastAI(page)).includes('[스킬]'), '다음 질문에는 안 붙는다(AI 요청이 없거나 스킬 글이 없다)');

  // ---- 대화 내내 ----
  await page.fill('#input', '/쉬'); await page.waitForSelector('.sk-slash'); await page.press('#input', 'Enter');
  await page.click('.sk-chip .sk-x.txt');
  ok(/이 대화 내내/.test(await page.textContent('.sk-chip')), '대화 내내 쓰기로 바꿈');
  const u1 = await page.locator('.sk-used').count();
  await say(page, '양자역학이 뭐야 알려줘');
  await page.waitForFunction((n) => document.querySelectorAll('.sk-used').length > n, u1);
  ok((await lastAI(page)).includes('<스킬 이름="쉬운 설명">') && await page.locator('.sk-chip:has-text("쉬운 설명")').count() === 1, '대화에 고정되어 칩이 남는다');
  await say(page, '그럼 중력은 무엇인가요');
  await page.waitForFunction((n) => document.querySelectorAll('.sk-used').length > n + 1, u1);
  ok((await lastAI(page)).includes('<스킬 이름="쉬운 설명">'), '다음 질문에도 붙는다');
  await page.click('.sk-chip .sk-x[aria-label*="빼기"]');
  ok(await page.locator('.sk-chip').count() === 0, '칩 ✕ 로 빼기');

  // ================= 자동 고르기: 끄기 =================
  await page.click('#newBtn');
  const u2 = await page.locator('.sk-used').count();
  await say(page, '다음 주 시험인데 이 단어들 외우게 퀴즈로 내줘 reimburse postpone');
  await page.waitForSelector('.sk-used');
  ok(/어떤 범위로 퀴즈를 낼지 알려 주세요/.test(await page.locator('.msg.bot .bubble').last().innerText()), '질문과 딱 맞으면 자동으로 복습 퀴즈 길을 탄다');
  const used = page.locator('.sk-used').last();
  ok(/복습 퀴즈 \(자동\)/.test(await used.textContent()) && await used.locator('.sk-off').count() === 1, '답 밑에 (자동) 표시와 끄기 버튼');
  ok(/퀴즈/.test(await used.locator('.sk-ub').getAttribute('title')) && /점수 \d+/.test(await used.locator('.sk-ub').getAttribute('title')), '왜 골랐는지 title');
  await shot(page, 'skills-used');
  await used.locator('.sk-off').click();
  await page.waitForFunction(() => document.querySelector('.sk-off:disabled'));
  ok(await page.evaluate(() => TaloricSkills.find('b:quiz').enabled === false), '이 스킬 끄기');
  await page.waitForTimeout(800);
  const n1 = await page.evaluate(() => window.__ai.length);
  await say(page, '복습할 수 있게 퀴즈 5개만 내 줘');
  await page.waitForTimeout(3500);
  ok(await page.evaluate(() => window.__ai.length) === n1 || !(await lastAI(page)).includes('<스킬 이름="복습 퀴즈">'), '끈 스킬은 자동으로도 안 붙는다');
  await page.evaluate(() => TaloricSkills.toggle('b:quiz', true));

  // ================= 만들기와 프로필 사진 =================
  await tab(page); await page.click(pane + ' button:has-text("새 스킬")');
  await page.waitForSelector('.sk-dlg');
  ok(await page.evaluate(() => document.activeElement.id === 'skName'), '창이 열리면 이름 칸에 포커스');
  await page.click('.sk-dlg button:has-text("만들기")');
  ok(/이름을 적어 주세요/.test(await page.textContent('.sk-dlg [role=alert]')) && await page.locator('.sk-dlg').count() === 1, '이름이 비면 알려 준다');
  await page.fill('#skName', '단어 암기 코치'); await page.fill('#skWhen', '영어 단어를 외우게 도와 달라고 할 때'); await page.fill('#skKw', '외워, 단어, 암기');
  await page.fill('#skBody', '한 번에 5개씩만 내요.\n틀린 건 예문과 함께 다시 묶어요. 연락은 a@b.com 으로');
  ok(/이메일/.test(await page.textContent('.sk-dlg .pj-sub.bad')) && /\/ 1,500자/.test(await page.textContent('.sk-dlg')), '개인정보 경고와 글자 수');
  await page.fill('#skBody', '한 번에 5개씩만 내요.\n틀린 건 예문과 함께 다시 묶어요.');
  const png = await makePng(page);
  await page.setInputFiles('.sk-dlg input[type=file]', { name: 'face.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('.sk-dlg .sk-prow img');
  const av = await page.getAttribute('.sk-dlg .sk-prow img', 'src');
  ok(/^data:image\/(webp|jpeg|png);base64,/.test(av) && av.length <= 13600, '그림이 96x96 작은 사본으로: ' + av.length + '자');
  const dim = await page.evaluate((u) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.width, i.height]); i.src = u; }), av);
  ok(dim[0] === 96 && dim[1] === 96, '96x96: ' + dim);
  await shot(page, 'skills-editor');
  await page.setInputFiles('.sk-dlg input[type=file]', { name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await page.waitForFunction(() => /SVG/.test(document.querySelector('.sk-dlg .pj-sub.bad') ? document.querySelector('.sk-dlg .pj-sub.bad').textContent : ''));
  ok(await page.getAttribute('.sk-dlg .sk-prow img', 'src') === av, 'SVG 는 거절하고 앞의 그림은 그대로');
  await page.click('.sk-dlg button:has-text("만들기")');
  await page.waitForSelector(pane + ' .sk-card .sk-tag.mine');
  ok(await page.locator(pane + ' .sk-card img').count() === 1 && /내 스킬 1 \/ 15개/.test(await page.textContent(pane)), '내 스킬이 사진과 함께 목록에 뜬다');
  ok(/만든 이 나$/.test(await page.locator(pane + ' .sk-card:has-text("단어 암기 코치") .sk-by').textContent()), '내 스킬의 만든 이(이름이 없으면 나)');
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.skills.local'))[0].avatar.startsWith('data:image/')), '기기에 저장');
  // 이름 겹침
  await page.click(pane + ' button:has-text("새 스킬")'); await page.fill('#skName', '단어  암기 코치'); await page.fill('#skWhen', 'a'); await page.fill('#skBody', 'b');
  await page.click('.sk-dlg button:has-text("만들기")');
  ok(/같은 이름/.test(await page.textContent('.sk-dlg [role=alert]')), '이름 겹침');
  await page.click('.sk-dlg button:has-text("취소")');
  // 폴더 연결 없는 브라우저에서도 "내 폴더에서 고르기"는 파일 고르기로 이어진다(여기서는 폴더 API 를 켠 크롬이라 목록 단계를 확인)
  await page.click(pane + ' .sk-card:has-text("단어 암기 코치") button:has-text("고치기")');
  ok(await page.evaluate(() => document.getElementById('skName').value) === '단어 암기 코치' && await page.locator('.sk-dlg .sk-prow button:has-text("글자+색으로")').isVisible(), '고치기: 값이 채워져 있고 사진 지우기 버튼');
  await page.click('.sk-dlg button:has-text("글자+색으로")');
  await page.click('.sk-dlg button:has-text("저장")');
  await page.waitForFunction(() => !document.querySelector('.sk-dlg'));
  ok(await page.locator(pane + ' .sk-card img').count() === 0, '사진 지우면 글자+색');
  await page.close();

  // ================= 폴더에서 그림 고르기 (가짜 폴더) =================
  const pf = await open({ viewport: { width: 1100, height: 800 } });
  const png2 = await makePng(pf);
  await pf.evaluate((b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const calls = (window.__fcalls = []);
    // 폴더 연결 창은 사람이 눌러야 해서, 연결된 폴더가 있는 것처럼 폴더 모듈의 그림 함수만 바꿔 끼운다
    TaloricFolder.supported = () => true; TaloricFolder.connected = () => true; TaloricFolder.name = () => '내 그림';
    TaloricFolder.listImages = async () => { calls.push('list'); return ['faces/a.png', 'b.webp']; };
    TaloricFolder.readImage = async (p) => { calls.push('read:' + p); return bin; };
  }, png2.toString('base64'));
  await tab(pf); await pf.click(pane + ' button:has-text("새 스킬")');
  await pf.click('.sk-dlg button:has-text("내 폴더에서 고르기")');
  await pf.waitForSelector('.sk-pick .sk-file');
  ok(await pf.locator('.sk-pick .sk-file').count() === 2 && /내 그림/.test(await pf.textContent('.sk-dlg')), '폴더의 그림 목록이 나온다');
  await pf.click('.sk-file:has-text("a.png")');
  await pf.waitForSelector('.sk-dlg .sk-prow img');
  ok(await pf.evaluate(() => window.__fcalls.join()) === 'list,read:faces/a.png' && /^data:image\//.test(await pf.getAttribute('.sk-dlg .sk-prow img', 'src')) && await pf.locator('.sk-pick').isHidden(), '고른 그림을 한 번 읽어 줄여서 쓴다');
  await pf.fill('#skName', '폴더 그림 스킬'); await pf.fill('#skWhen', 'w'); await pf.fill('#skBody', 'b'); await pf.click('.sk-dlg button:has-text("만들기")');
  await pf.waitForSelector(pane + ' .sk-card img');
  ok(await pf.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.skills.local'))[0].avatar.length) < 14000, '폴더 그림이 스킬에 저장된다');
  await pf.close();

  // ================= 계정 저장 + 기기에서 옮기기 =================
  const local = [{ id: 'l1', name: '기기 스킬', when: '기기에서 만든 것', keywords: ['기기'], body: '기기 지침', example: '' }];
  const pa = await open({ viewport: { width: 1100, height: 800 } }, { signed: true, local });
  await pa.waitForFunction(() => window.TaloricSkills && TaloricSkills.account());
  await tab(pa);
  await pa.waitForSelector(pane + ' .sk-mig');
  ok(/이 기기의 스킬 1개/.test(await pa.textContent(pane + ' .sk-mig')) && await pa.locator(pane + ' .sk-card:has-text("기기 스킬")').count() === 0, '계정 모드: 기기 스킬은 목록에 안 보이고 옮기기 안내만');
  await shot(pa, 'skills-migrate');
  await pa.click(pane + ' .sk-mig button');
  await pa.waitForFunction(() => window.__fake.db.skills.length === 1);
  await pa.waitForFunction(() => !document.querySelector('#skillView .sk-mig'));
  ok(await pa.locator(pane + ' .sk-card:has-text("기기 스킬")').count() === 1 && await pa.evaluate(() => localStorage.getItem('taloric.v1.skills.local') === '[]'), '옮긴 스킬이 계정 목록에 뜨고 기기에서는 지워진다');
  await pa.click(pane + ' button:has-text("새 스킬")'); await pa.fill('#skName', '계정 스킬'); await pa.fill('#skWhen', '계정 테스트'); await pa.fill('#skBody', '내용'); await pa.click('.sk-dlg button:has-text("만들기")');
  await pa.waitForFunction(() => window.__fake.db.skills.length === 2);
  ok(await pa.evaluate(() => window.__fake.db.skills[1].when_text === '계정 테스트' && !localStorage.getItem('taloric.v1.skills.local').includes('계정 스킬')), '계정 모드에서는 서버에 만든다');
  await pa.click('#newBtn');
  await pa.fill('#input', '/계'); await pa.waitForSelector('.sk-slash');
  ok(/\/계정 스킬/.test(await pa.textContent('.sk-slash')), '계정 스킬도 / 목록에 나온다');
  await pa.close();

  // ================= 서버 표가 없으면(SQL 전) 기기 모드로 계속 된다 =================
  const pm = await open({ viewport: { width: 1100, height: 800 } }, { signed: true, db: { missing: true } });
  await pm.waitForTimeout(400);
  await tab(pm); ok(await pm.evaluate(() => !TaloricSkills.account()) && await pm.locator(pane + ' .sk-mig').count() === 0, 'SQL 전: 기기 모드로 계속 된다');
  await pm.close();

  // ================= 폰 화면 =================
  const ph = await open({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  await ph.fill('#input', '/'); await ph.waitForSelector('.sk-slash');
  ok(await ph.evaluate(() => { const r = document.querySelector('.sk-slash').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }) && !(await ph.locator('.sk-sw').first().isVisible()), '폰: / 목록이 화면 안에 들어오고 설명은 접힌다');
  await shot(ph, 'skills-phone');
  await ph.close();

  ok(errors.length === 0, '콘솔 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('skills-ui.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
