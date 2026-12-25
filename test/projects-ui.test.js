'use strict';
// 실행: node test/projects-ui.test.js   (Playwright 크롬이 있어야 한다. AI와 서버(Supabase)는 가짜로 바꿔 끼운다)
// 프로젝트를 진짜 화면에서 확인한다: 켜고 끄기, 메뉴와 사이드바, 목록, 만들기, 페이지(지침, 자료, 설정), 프로젝트 안 대화(AI에 붙는 글), 지우기, 폰 화면.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-projects-db.js'), 'utf8');
// 글자가 든 작은 PDF(쪽마다 한 줄씩, Helvetica). pdf.js 가 읽을 수 있게 xref 위치를 맞춰 만든다.
function makePdf(lines) {
  const objs = [], kids = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  lines.forEach((t, i) => {
    const pg = 4 + i * 2, ct = pg + 1, body = 'BT /F1 14 Tf 40 700 Td (' + t.replace(/[()\\]/g, '') + ') Tj ET';
    kids.push(pg + ' 0 R');
    objs[pg] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + ct + ' 0 R >>';
    objs[ct] = '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
  });
  objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + lines.length + ' >>';
  let out = '%PDF-1.4\n'; const at = [];
  for (let i = 1; i < objs.length; i++) { at[i] = out.length; out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const x = out.length;
  out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n' + at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  // auth.js 뒤에 가짜 서버와 로그인 상태를 붙여서, 프로젝트 화면이 처음부터 로그인한 사용자로 시작하게 한다
  const open = async (opts, dbOpts, signed) => {
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => errors.push(String(e) + (e.stack || '').split('\n').slice(0,6).join(' / ')));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route('**/js/auth.js', async (route) => {
      const r = await route.fetch(); const body = await r.text();
      await route.fulfill({ response: r, body: body + '\n' + FAKE + '\n;(function(){ window.__fake = FakeProjectsDb.makeDb(' + JSON.stringify(dbOpts || {}) + '); var A = window.TaloricAuth, o = A.state;' +
        'A.state = function () { var s = o.apply(this, arguments) || {}; return Object.assign({}, s, { signedIn: ' + (signed === false ? 'false' : 'true') + ' }); }; A.client = function () { return Promise.resolve(window.__fake.client); }; })();' });
    });
    await page.goto(url);
    await page.evaluate(() => {
      window.TALORIC_CONFIG.knowledgeUrl = '';
      window.__ai = [];
      TaloricAgent.setTransport(async (msgs, onText) => { window.__ai.push(JSON.parse(JSON.stringify(msgs))); if (onText) onText('프로젝트 답이에요'); return { text: '프로젝트 답이에요', tools: [], stop: 'end_turn' }; });
    });
    return page;
  };
  const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png' }); };
  const say = async (page, text) => { await page.fill('#input', text); await page.click('#sendBtn'); };
  const lastAI = (page) => page.evaluate(() => { const m = window.__ai[window.__ai.length - 1]; const c = m[m.length - 1].content; return typeof c === 'string' ? c : c.map((x) => x.text || '').join('\n'); });

  // ================= 로그인 전, 표가 없을 때: 아무것도 안 나온다 =================
  const p0 = await open({ viewport: { width: 1100, height: 800 } }, {}, false);
  await p0.waitForTimeout(300);
  ok(await p0.locator('#projNav.locked').isVisible() && await p0.locator('#sideProjects').isHidden(), '로그인 전: 프로젝트 메뉴는 잠긴 모습, 사이드바 묶음은 없음');
  ok(await p0.evaluate(() => !document.querySelector('#settingsPanes .pane[data-title="프로젝트"]')), '로그인 전: 설정 탭 없음');
  await p0.close();
  const p1 = await open({ viewport: { width: 1100, height: 800 } }, { missing: true });
  await p1.waitForTimeout(400);
  ok(await p1.locator('#projNav').isHidden() && await p1.evaluate(() => !document.querySelector('#settingsPanes .pane[data-title="프로젝트"]')), 'SQL 적용 전: 메뉴도 탭도 없음');
  await p1.close();

  // ================= 켜기 =================
  // 설정 행이 한 번도 없는 사람은 켜진 채로 시작한다(메뉴가 바로 보인다)
  const pd = await open({ viewport: { width: 1100, height: 800 } });
  await pd.waitForFunction(() => !!document.querySelector('#settingsPanes .pane[data-title="프로젝트"]'));
  await pd.waitForFunction(() => { const n = document.getElementById('projNav'); return n && !n.hidden && !n.classList.contains('locked'); });
  ok(await pd.locator('#projNav').isVisible(), '설정 행이 없으면 켜짐: 메뉴 항목이 보인다');
  await pd.close();
  const page = await open({ viewport: { width: 1100, height: 800 } }, { enabled: false });
  await page.waitForFunction(() => !!document.querySelector('#settingsPanes .pane[data-title="프로젝트"]'));
  ok(await page.locator('#projNav').isHidden(), '끄기로 고른 사람은 꺼짐: 메뉴 항목이 안 보인다');
  ok(await page.evaluate(() => window.__fake.db.calls.filter((c) => /projects|items/.test(c)).length === 0), '켜기 전에는 프로젝트 표를 읽지 않는다');
  await page.click('#settingsBtn'); await page.click('#tab-g-memory');
  const pane = '.pane[data-title="프로젝트"]';
  ok(await page.getAttribute(pane + ' .sw', 'aria-checked') === 'false' && /꺼져 있어요/.test(await page.textContent(pane + ' .row .t span')), '설정 탭: 꺼짐');
  ok(!/AI에게 전달/.test(await page.textContent(pane)) && !/Haiku/.test(await page.textContent(pane)) && /0\.7원/.test(await page.textContent(pane)), '설정 탭: 비용과 개인정보 안내');
  await page.click(pane + ' .sw');
  await page.waitForFunction(() => document.getElementById('projNav') && (!document.getElementById('projNav').hidden && !document.getElementById('projNav').classList.contains('locked')) && !document.getElementById('projNav').classList.contains('locked'));
  ok(await page.evaluate(() => window.__fake.db.settings.enabled === true), '켜면 서버에 저장');
  await page.click('#settingsClose');

  // ================= 목록 =================
  await page.click('#projNav');
  ok(await page.locator('#projView').isVisible() && await page.locator('#stage').isHidden() && await page.locator('#composer').isHidden(), '목록: 대화 영역과 입력창은 숨고 목록이 보인다');
  ok((await page.textContent('#projView h1')) === '프로젝트' && /^0개 · 내용은 나만/.test(await page.textContent('#projView .pj-foot')) && !/이 기기에만/.test(await page.textContent('#projView .pj-foot')), '목록 머리글과 안내(대화가 이 기기에만 있다는 말은 없다)');
  ok(await page.locator('#projNav.active').count() === 1, '메뉴 항목이 눌린 모양');
  await shot(page, 'projects-list-empty');
  // ================= 만들기 =================
  await page.click('#projView .pj-head button:has-text("새 프로젝트")');
  await page.waitForSelector('.pj-dlg');
  ok(await page.evaluate(() => document.activeElement.id === 'pjName'), '창이 열리면 이름 칸에 포커스');
  await page.click('.pj-dlg button:has-text("만들기")');
  ok(/이름을 적어 주세요/.test(await page.textContent('.pj-dlg [role=alert]')) && await page.locator('.pj-dlg').count() === 1, '이름이 비면 창이 안 닫히고 알려 준다');
  await page.fill('#pjName', '영어 공부');
  await page.click('.pj-swb:nth-child(2)');
  await page.fill('#pjIns', '토익 시험 대비 선생님처럼 답해요.\n- 설명은 쉬운 한국어로\n- 단어장에 없는 단어는 「단어장에 없어요」라고 알려주기');
  ok(/\d+ \/ 1,500자/.test(await page.textContent('.pj-dlg .pj-sub')), '지침 글자 수');
  await shot(page, 'projects-new');
  await page.keyboard.press('Escape');
  ok(await page.locator('.pj-dlg').count() === 0, 'Esc 로 닫힌다');
  await page.click('#projView .pj-head button:has-text("새 프로젝트")');
  await page.fill('#pjName', '영어 공부'); await page.click('.pj-swb:nth-child(2)');
  await page.fill('#pjIns', '토익 시험 대비 선생님처럼 답해요.\n- 설명은 쉬운 한국어로\n- 단어장에 없는 단어는 「단어장에 없어요」라고 알려주기');
  await page.click('.pj-dlg button:has-text("만들기")');
  await page.waitForSelector('.pj-cols');
  ok((await page.textContent('#projView h1')) === '영어 공부' && await page.locator('#composer').isVisible() && await page.locator('#stage').isHidden(), '만들면 프로젝트 페이지가 열리고 입력창이 보인다');
  ok(await page.evaluate(() => { const b = window.__fake.db.bodies[0].row; return b.name === '영어 공부' && b.color === '#22b14c' && /토익/.test(b.instructions); }), '서버로 간 값');
  ok(/영어 공부/.test(await page.textContent('#projChipBar')) && await page.locator('#projChipBar').isVisible(), '입력창 위에 프로젝트 칩');
  ok(await page.locator('#sideProjects .pj.active').count() === 1 && /영어 공부/.test(await page.textContent('#sideProjects .pj.active')), '사이드바 프로젝트가 눌린 모양');
  ok(/자료 0개 · 대화 0개 · 질문당 약 0\.7원/.test(await page.textContent('.pj-title .pj-lead')), '머리 요약: ' + await page.textContent('.pj-title .pj-lead'));
  // ================= 자료 =================
  await page.click('.pj-box:has(h3:text("자료")) button:has-text("＋ 메모")');
  await page.fill('.pj-note-name', '단어장');
  await page.fill('.pj-ta', 'reimburse = 환급하다\npostpone = 미루다\n연락: kim@test.com');
  ok(/개인정보로 보이는 글이 있어요\(이메일\)/.test(await page.textContent('.pj-form')) && /남은 글자 11,9\d\d자/.test(await page.textContent('.pj-form')), '메모 입력 중 개인정보와 남은 글자 안내');
  await page.fill('.pj-ta', 'reimburse = 환급하다\npostpone = 미루다');
  await page.click('.pj-form button:has-text("추가")');
  await page.waitForSelector('.pj-item');
  ok(/단어장 \(메모\)/.test(await page.textContent('.pj-items')) && /자료 1개/.test(await page.textContent('.pj-title .pj-lead')), '메모가 자료로 들어갔다');
  await page.click('.pj-open[title="내용 보기"]');
  ok(/reimburse = 환급하다/.test(await page.textContent('.pj-pre')), '이름을 누르면 내용을 볼 수 있다');
  // 파일
  await page.setInputFiles('#projView input[type=file]', { name: '시험 일정.txt', mimeType: 'text/plain', buffer: Buffer.from('5월 12일 토익 시험\n5월 1일 접수 마감', 'utf8') });
  await page.waitForFunction(() => document.querySelectorAll('.pj-item').length === 2);
  ok(/시험 일정\.txt/.test(await page.textContent('.pj-items')), '파일 넣기');
  await page.setInputFiles('#projView input[type=file]', { name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.from('가'.repeat(12000), 'utf8') });
  await page.waitForFunction(() => /남은 글자는/.test(document.querySelector('.pj-msg').textContent));
  ok(await page.evaluate(() => window.__fake.db.items.length) === 2, '남은 글자보다 긴 파일은 서버에 안 간다: ' + await page.textContent('.pj-msg'));
  await page.setInputFiles('#projView input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) });
  await page.waitForFunction(() => /사진은 열 수 없어요/.test(document.querySelector('.pj-msg').textContent));
  ok(await page.evaluate(() => window.__fake.db.items.length) === 2, '깨진 사진은 못 읽었다고 알리고 서버에 안 간다');
  await page.setInputFiles('#projView input[type=file]', { name: 'a.zip', mimeType: 'application/zip', buffer: Buffer.from([80, 75, 3, 4]) });
  await page.waitForFunction(() => /PDF, 사진만 넣을 수 있어요/.test(document.querySelector('.pj-msg').textContent));
  ok(true, '압축 파일은 거절');
  ok(/\d+ \/ 12,000자 · 2 \/ 8개/.test(await page.textContent('.pj-box:has(h3:text("자료"))')), '글자와 개수 안내');
  // 설정 스위치
  const togs = page.locator('.pj-tog .sw');
  ok(await togs.nth(0).getAttribute('aria-checked') === 'true' && await togs.nth(1).getAttribute('aria-checked') === 'false', '기본: 위키 켬, 기억 끔');
  ok(await togs.nth(1).isDisabled(), '기억 기능이 꺼져 있으면 프로젝트 기억 스위치도 못 켠다');
  await shot(page, 'projects-page');

  // ================= 프로젝트 안 대화 =================
  await say(page, '현재완료는 언제 써?');
  await page.waitForSelector('.msg.bot .bubble');
  await page.waitForFunction(() => window.__ai.length === 1);
  ok(await page.locator('#projView').isHidden() && await page.locator('#stage').isVisible(), '보내면 프로젝트 화면이 닫히고 대화가 보인다');
  const sent = await lastAI(page);
  ok(sent.includes('[프로젝트] 사용자가 만든 프로젝트 "영어 공부"의 지침과 자료예요.') && sent.includes('토익 시험 대비 선생님처럼') && sent.includes('reimburse = 환급하다') && sent.includes('5월 12일 토익 시험') && sent.trim().endsWith('현재완료는 언제 써?'), 'AI에 가는 글: 프로젝트 블록 + 질문(질문이 맨 끝)');
  ok(await page.locator('#projBanner').isVisible() && /영어 공부/.test(await page.textContent('#projBanner')) && /지침 \+ 자료 2개 사용 중/.test(await page.textContent('#projBanner')), '머리띠: ' + await page.textContent('#projBanner'));
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].projectId === window.__fake.db.projects[0].id), '대화에는 프로젝트 id 만 붙는다');
  ok(await page.evaluate(() => !JSON.stringify(localStorage).includes('reimburse')), '자료 글은 이 기기 저장소에 안 들어간다');
  ok(await page.locator('#history .conv').count() === 0 && await page.locator('#sideProjects .conv.sub.active').count() === 1, '프로젝트 대화는 "대화" 목록이 아니라 프로젝트 아래에 보인다');
  await shot(page, 'projects-chat');
  // 일반 새 대화에는 프로젝트가 안 붙는다
  await page.click('#newBtn');
  ok(await page.locator('#projBanner').isHidden() && await page.locator('#projChipBar').isHidden(), '새 대화: 머리띠와 칩이 사라진다');
  await say(page, '과거완료는 언제 써?');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot').length === 1 && /시제품/.test(document.querySelector('.msg.bot').textContent));
  ok(await page.evaluate(() => window.__ai.length === 1 && !JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].projectId), '일반 대화는 프로젝트 글도 AI 요청도 없다(지식 검색이 꺼진 시험 설정이라 시제품 답)');
  ok(await page.locator('#history .conv').count() === 1, '일반 대화는 "대화" 목록에');
  // 머리띠의 [자료 보기], 사이드바 소제목으로 다시 열기
  await page.click('#sideProjects .pj');
  ok(await page.locator('.pj-cols').isVisible() && /대화 1개/.test(await page.textContent('.pj-title .pj-lead')), '사이드바 프로젝트를 누르면 페이지');
  await page.click('#sideProjects .conv.sub');
  ok(await page.locator('#projView').isHidden() && await page.locator('#projBanner').isVisible(), '소제목 대화를 누르면 그 대화로');
  await page.click('#projBanner button:has-text("자료 보기")');
  ok(await page.locator('.pj-cols').isVisible(), '머리띠 [자료 보기] → 페이지');
  await page.click('.pj-box:has(h3:text("이 프로젝트의 대화")) .pj-open');
  ok(await page.locator('#projView').isHidden() && /현재완료는 언제 써\?/.test(await page.textContent('.msg.user')), '페이지의 대화 목록에서 열기');
  // 두 번째 질문에도 계속 붙는다
  await say(page, '그럼 과거형은?');
  await page.waitForFunction(() => window.__ai.length === 2);
  ok((await lastAI(page)).includes('[프로젝트]'), '같은 대화의 다음 질문에도 붙는다');

  // ================= 위키와 기억 스위치가 AI 요청에 반영된다 =================
  await page.evaluate(() => { window.__lk = []; const K = TaloricKnowledge; K.enabled = () => true; K.lookup = async (q, s, m, o) => { window.__lk.push(o || null); return { block: '', sources: [], results: [], memories: 0, failed: false, sent: 0 }; }; });
  await say(page, '위키도 찾아?'); await page.waitForFunction(() => window.__ai.length === 3);
  ok(await page.evaluate(() => window.__lk.length === 1 && window.__lk[0] && window.__lk[0].memory === false), '기억을 끈 프로젝트는 검색에 memory:false');
  await page.click('#sideProjects .pj'); await page.locator('.pj-tog .sw').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.pj-tog .sw')[0].getAttribute('aria-checked') === 'false');
  ok(await page.locator('.pj-tog .sw').nth(1).isDisabled() && /위키 찾기를 켜야/.test(await page.locator('.pj-tog').nth(1).textContent()), '위키를 끄면 기억 스위치는 잠긴다');
  await page.click('.pj-box:has(h3:text("이 프로젝트의 대화")) .pj-open');
  await say(page, '위키 끄고 물어요'); await page.waitForFunction(() => window.__ai.length === 4);
  ok(await page.evaluate(() => window.__lk.length === 1), '위키를 끈 프로젝트는 검색을 아예 안 한다');
  ok((await lastAI(page)).includes('[프로젝트]'), '그래도 프로젝트 글은 붙는다');

  // ================= 편집과 지우기 =================
  await page.click('#sideProjects .pj');
  await page.click('.pj-head button:has-text("편집")');
  await page.fill('#pjName', '영어 시험');
  await page.click('.pj-dlg button:has-text("저장")');
  await page.waitForFunction(() => document.querySelector('#projView h1').textContent === '영어 시험');
  ok(await page.evaluate(() => window.__fake.db.projects[0].name === '영어 시험') && /영어 시험/.test(await page.textContent('#sideProjects .pj')), '이름 고치기');
  await page.click('.pj-mats .pj-item .btn:has-text("삭제") >> nth=0');
  await page.waitForFunction(() => document.querySelectorAll('.pj-mats .pj-item').length === 1);
  await page.waitForFunction(() => window.__fake.db.items.length === 1);
  ok(await page.evaluate(() => window.__fake.db.items.length) === 1, '자료 지우기');
  const del = page.locator('.pj-foot button.danger');
  await del.click();
  ok(/한 번 더/.test(await del.textContent()) && await page.evaluate(() => window.__fake.db.projects.length) === 1, '지우기는 두 번 눌러야 한다');
  await del.click();
  await page.waitForFunction(() => document.querySelector('#projView h1') && document.querySelector('#projView h1').textContent === '프로젝트');
  await page.waitForFunction(() => window.__fake.db.projects.length === 0);
  ok(await page.evaluate(() => window.__fake.db.projects.length === 0 && window.__fake.db.items.length === 0), '서버에서 프로젝트와 자료가 지워졌다');
  ok(await page.locator('#history .conv').count() === 2, '지워진 프로젝트의 대화는 일반 대화로 남는다');
  // 개수 제한 없음(예전 한도 5개를 넘어 9개). 사이드바에는 최근 8개와 「모두 보기」
  for (let i = 1; i <= 9; i++) { await page.click('#projView .pj-head button:has-text("새 프로젝트")'); await page.fill('#pjName', 'p' + i); await page.click('.pj-dlg button:has-text("만들기")'); await page.waitForSelector('.pj-cols'); await page.click('#projNav'); await page.waitForSelector('.pj-grid'); }
  ok(await page.evaluate(() => window.__fake.db.projects.length) === 9 && await page.locator('.pj-card:not(.new)').count() === 9 && await page.locator('.pj-card.new').count() === 1 && !(await page.locator('.pj-head button.pri').isDisabled()), '9개를 만들어도 새 프로젝트를 더 만들 수 있다');
  ok(/^9개 · /.test(await page.textContent('.pj-foot')), '9개: ' + await page.textContent('.pj-foot'));
  ok(await page.locator('#sideProjects .pj').count() === 8 && /모두 보기 \(9개\)/.test(await page.textContent('#sideProjects .pj-more')), '사이드바는 8개와 모두 보기');
  await shot(page, 'projects-list');

  // ================= PDF 와 사진 자료 =================
  await page.click('.pj-card:not(.new) >> nth=0');
  await page.waitForSelector('.pj-cols');
  ok(/아직 자료가 없어요.*PDF, 사진을 넣어 보세요/.test(await page.textContent('.pj-mats')) && /파일·PDF·사진/.test(await page.textContent('.pj-box:has(h3:text("자료"))')), '빈 자료 안내와 단추');
  ok(await page.evaluate(() => { const a = document.querySelector('#projView input[type=file]').accept; return /image\/\*/.test(a) && /\.pdf/.test(a) && /\.txt/.test(a) && !/\.xlsx/.test(a); }), '파일 고르기 창은 글자 파일, PDF, 사진');
  await page.evaluate(() => { window.__photo = []; TaloricAgent.setPhotoAsk(async (body) => { window.__photo.push(body); return { text: '칠판에 적힌 글: 3월 12일 단원평가 범위 1~3단원' }; }); });
  await page.setInputFiles('#projView input[type=file]', { name: '칠판.png', mimeType: 'image/png', buffer: PNG1 });
  await page.waitForFunction(() => window.__fake.db.items.length === 1);
  const ph1 = await page.evaluate(() => ({ item: window.__fake.db.items[0], body: window.__photo[0] }));
  ok(ph1.item.kind === 'photo' && /단원평가/.test(ph1.item.text) && ph1.body.task === 'photo.read' && ph1.body.images.length === 1 && /빠짐없이/.test(ph1.body.prompt), '사진은 사진 읽기로 글을 받아 그 글만 저장한다');
  ok(!JSON.stringify(ph1.item).includes('base64') && !JSON.stringify(ph1.item).includes(ph1.body.images[0].data.slice(0, 40)), '사진 자체는 서버에 안 간다');
  await page.waitForFunction(() => /사진 자체는 저장하지 않아요/.test(document.querySelector('.pj-msg').textContent));
  ok(/칠판\.png \(사진\)/.test(await page.textContent('.pj-mats')), '자료 목록에 (사진)');
  const pdfLines = ['Fruit guide for the class, first page of the book', 'Apples are red and they grow in the autumn season.', 'Bananas are yellow and they grow in hot places.', 'Grapes are purple and they grow in bunches on vines.'];
  await page.setInputFiles('#projView input[type=file]', { name: 'fruit.pdf', mimeType: 'application/pdf', buffer: makePdf(pdfLines) });
  await page.waitForFunction(() => window.__fake.db.items.length === 2 || document.querySelector('.pj-msg.bad'), null, { timeout: 20000 });
  ok(await page.evaluate(() => window.__fake.db.items.length) === 2, 'PDF 를 읽어 넣었다: ' + await page.textContent('.pj-msg'));
  const pdfItem = await page.evaluate(() => window.__fake.db.items[1]);
  ok(pdfItem.kind === 'pdf' && pdfItem.name === 'fruit.pdf' && /^\[p\.1\]\nFruit guide/.test(pdfItem.text) && /\[p\.4\]\nGrapes are purple/.test(pdfItem.text), 'PDF 는 쪽 표시를 붙인 글로 저장: ' + JSON.stringify(pdfItem.text.slice(0, 80)));
  ok(/fruit\.pdf \(PDF\)/.test(await page.textContent('.pj-mats')) && /PDF \d+자는 따로 저장되고/.test(await page.textContent('.pj-box:has(h3:text("자료"))')), 'PDF 자료와 안내');
  await shot(page, 'projects-pdf-photo');
  const before = await page.evaluate(() => window.__ai.length);
  await say(page, 'What color are grapes?');
  await page.waitForFunction((b) => window.__ai.length === b + 1, before);
  const sentPdf = await lastAI(page);
  ok(sentPdf.includes('<자료 이름="fruit.pdf" 종류="PDF">') && sentPdf.includes('Grapes are purple') && sentPdf.includes('<자료 이름="칠판.png" 종류="사진을 읽어 옮긴 글">') && sentPdf.includes('단원평가') && sentPdf.includes('(p.N) 처럼 쪽수를'), 'AI 에 PDF 글(쪽수)과 사진 글이 붙는다');
  await page.click('#projNav'); await page.waitForSelector('.pj-grid');
  // 끄면 화면에서 사라지고 서버 데이터는 그대로
  await page.click('#settingsBtn'); await page.click('#tab-g-memory');
  await page.click(pane + ' .sw');
  await page.waitForFunction(() => document.getElementById('projNav').hidden);
  ok(await page.locator('#projView').isHidden() && await page.locator('#sideProjects').isHidden() && await page.evaluate(() => window.__fake.db.projects.length === 9), '끄면 메뉴와 화면이 사라지고 서버 데이터는 그대로');
  await page.click(pane + ' .sw');
  await page.waitForFunction(() => (!document.getElementById('projNav').hidden && !document.getElementById('projNav').classList.contains('locked')));
  await page.click(pane + ' .g-wipe button'); await page.click(pane + ' .g-wipe button');
  await page.waitForFunction(() => window.__fake.db.projects.length === 0);
  ok(true, '전부 지우기(두 번 눌러야)');
  await page.close();

  // ================= 폰 화면 =================
  const ph = await open({ viewport: { width: 390, height: 780 } }, { enabled: true });
  await ph.waitForFunction(() => (!document.getElementById('projNav').hidden && !document.getElementById('projNav').classList.contains('locked')));
  await ph.click('#burger'); await ph.waitForTimeout(350);
  ok(await ph.locator('#projNav').isVisible(), '폰: 서랍에 프로젝트 메뉴');
  await ph.click('#projNav'); await ph.waitForTimeout(350);
  ok(!(await ph.locator('#sidebar').isVisible()) && await ph.locator('#projView h1').isVisible(), '폰: 누르면 서랍이 닫히고 목록');
  await ph.click('#projView .pj-head button:has-text("새 프로젝트")'); await ph.fill('#pjName', '폰 프로젝트'); await ph.click('.pj-dlg button:has-text("만들기")'); await ph.waitForSelector('.pj-cols');
  ok(await ph.evaluate(() => { const v = document.getElementById('projView'); return v.scrollWidth <= v.clientWidth + 1 && getComputedStyle(document.querySelector('.pj-cols')).gridTemplateColumns.split(' ').length === 1; }), '폰: 가로로 넘치지 않고 한 줄 배치');
  await shot(ph, 'projects-phone-page');
  await say(ph, '폰에서 물어요'); await ph.waitForFunction(() => window.__ai.length === 1);
  ok(await ph.locator('#projBanner').isVisible(), '폰: 머리띠');
  await shot(ph, 'projects-phone-chat');
  await ph.close();

  await browser.close(); srv.close();
  assert.deepStrictEqual(errors, [], '콘솔 오류: ' + errors.join(' | '));
  console.log('projects-ui browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
