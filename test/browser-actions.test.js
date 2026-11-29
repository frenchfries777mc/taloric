'use strict';
// 실행: node test/browser-actions.test.js   (앞부분은 순수 함수라 브라우저 없이 돌고, 뒷부분은 Playwright 크롬이 있어야 한다)
// 사이트 안 동작 명령(js/browser-actions.js): 어떤 말에 카드를 띄우고 어떤 말에는 안 띄우는지, 주소 검사, 실행은 [실행]을 눌러야만 하는지, 되돌리기.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const mem = {}; globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
const B = require('../js/browser-actions.js');
const A = require('../js/actions.js');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const act = (t) => { const r = B.parse(t); return r && r.kind === 'act' ? r : null; };
const type = (t) => { const r = B.parse(t); return r ? (r.kind === 'info' ? 'info' : r.type) : null; };

// ---------- 설정 ----------
ok(B.enabled() === true, '기본은 켜짐'); B.setEnabled(false); ok(B.enabled() === false && mem['taloric.v1.browseract'] === '0', '끄면 저장'); B.setEnabled(true); ok(B.enabled() === true, '다시 켜짐');

// ---------- 규칙 표: 화면 모양은 되돌릴 수 있다 ----------
ok(A.rule('ui.theme').undo === true && A.rule('ui.fontsize').undo === true && A.rule('ui.theme').local && A.rule('ui.fontsize').local, '테마와 글자 크기는 되돌릴 수 있고 이 브라우저에만 남긴다');
ok(!A.needsApproval('ui.theme') && !A.needsApproval('ui.fontsize'), '카드의 [실행]이 승인이라 승인 창을 또 띄우지 않는다');

// ---------- 말 → 동작 ----------
const cases = [
  ['다크 모드로 바꿔 줘', 'theme'], ['화면 좀 밝게 해줘', 'theme'], ['라이트 모드', 'theme'], ['화면을 어둡게 해주세요', 'theme'], ['밤 모드로 바꿔줘', 'theme'], ['다크 모드', 'theme'],
  ['글자 크게 해줘', 'font'], ['글씨 더 작게 해 주세요', 'font'], ['글자 크기 원래대로 해줘', 'font'], ['글자 제일 크게 해줘', 'font'],
  ['https://example.com/a 새 탭에서 열어줘', 'link'], ['이 링크 새 탭에서 열어 줘', 'link'], ['새 탭 열어줘', 'link'],
  ['맨 위로 스크롤해줘', 'scroll'], ['맨 아래로 가줘', 'scroll'], ['답 복사해줘', 'copy'], ['"안녕하세요" 복사해줘', 'copy'], ['링크 복사해줘', 'copy'],
  ['방금 답 다운로드해줘', 'download'], ['대화 전체 txt로 내려받아 줘', 'download'], ['답변 소리 내서 읽어줘', 'speak'], ['읽기 멈춰', 'stop'],
  ['알림 허용해줘', 'notify'], ['전체 화면으로 해줘', 'fullscreen'], ['전체 화면 꺼줘', 'fullscreen'], ['공유해줘', 'share'],
  ['설정 열어줘', 'panel'], ['활동 기록 보여줘', 'panel'], ['감시 창 열어줘', 'panel'], ['새 대화 시작해줘', 'newchat'],
  ['탭 닫아줘', 'info'], ['다른 탭 다 닫아줘', 'info'], ['탭 목록 알려줘', 'info'], ['브라우저에서 탭 닫기, 팝업 열기 할 수 있어?', 'info'], ['팝업 열어줘', 'info']
];
cases.forEach(([t, k]) => ok(type(t) === k, '동작: ' + t + ' → ' + k + ' (' + type(t) + ')'));
// 값
ok(act('다크 모드로 바꿔 줘').value === 'dark' && act('화면 좀 밝게 해줘').value === 'light' && act('시스템 설정에 맞춰줘 테마').value === 'system', '테마 값');
ok(act('글자 크게 해줘').mode === 'up' && act('글씨 더 작게 해 주세요').mode === 'down' && act('글자 크기 원래대로 해줘').mode === 'reset' && act('글자 제일 크게 해줘').mode === 'max', '글자 단계');
ok(act('맨 위로 스크롤해줘').to === 'top' && act('맨 아래로 가줘').to === 'bottom', '스크롤 방향');
ok(act('전체 화면 꺼줘').mode === 'exit' && act('전체 화면으로 해줘').mode === 'enter', '전체 화면 방향');
ok(act('대화 전체 txt로 내려받아 줘').scope === 'chat' && act('대화 전체 txt로 내려받아 줘').ext === 'txt' && act('방금 답 다운로드해줘').ext === 'md', '내려받기 범위와 형식');
ok(act('"안녕하세요" 복사해줘').text === '안녕하세요', '따옴표 안의 글을 복사');
ok(act('https://example.com/a 이 탭에서 열어줘').where === 'self' && act('https://example.com/a 새 탭에서 열어줘').where === 'tab', '이 탭/새 탭');

// 묻지 않는 말(물음, 설명 부탁, 다른 기능의 부탁, 보통 대화)
const quiet = ['안녕', '다크 모드가 뭐야?', '다크 모드로 바꾸는 방법 알려줘', '화면이 너무 밝아요', '글자 크기 어떻게 바꿔?', '탭 닫는 방법이 뭐야?', 'README.md 읽어줘', 'a.txt 파일을 복사해줘',
  '문서를 만들어서 다운로드해줘', 'https://shop.com/x 가격이 내려가면 알려줘', 'https://a.com 요약해줘', '스틱시움에서 보스 잡는 법', '밝은 분위기로 글 써줘', '설정값이 뭐야', '공유 폴더 만들어줘',
  '', '   ', '하루 종일 밝게 지내는 방법을 정리해서 알려줘', 'x'.repeat(300)];
quiet.forEach((t) => ok(B.parse(t) === null, '묻지 않음: ' + t.slice(0, 40)));
ok(B.parse(null) === null && B.parse(undefined) === null, '빈 말');

// ---------- 주소 검사 ----------
ok(B.safeLink('https://example.com/a?b=1#c') === 'https://example.com/a?b=1#c' && B.safeLink('http://example.com') === 'http://example.com/', 'http, https 는 열린다');
['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://example.com', 'https://user:pw@example.com/', 'https://a.com/ b', 'https://', '//evil.com', 'https://a.com/' + 'x'.repeat(2100), 'vbscript:x', 'https://a.com/\u0000', 'blob:https://a.com/x', '', null, undefined, 'HTTPS://EXAMPLE.COM'.replace('HTTPS', 'java\nscript')]
  .forEach((u) => ok(B.safeLink(u) === '', '버리는 주소: ' + String(u).slice(0, 30)));
ok(B.sameSite('https://frenchfries777.com/x', 'http://localhost:1') && B.sameSite('https://www.frenchfries777.com/', '') && B.sameSite('http://localhost:1/a', 'http://localhost:1') && !B.sameSite('https://evil.com/', 'http://localhost:1') && !B.sameSite('http://frenchfries777.com/', ''), '이 사이트 안 주소(https 만)');
ok(!B.sameSite('https://frenchfries777.com.evil.com/', ''), '비슷한 이름의 다른 사이트는 이 사이트가 아니다');
ok(B.urlsIn('보세요 https://a.com/x). 그리고 https://a.com/x 또 javascript:alert(1) https://b.com').join(',') === 'https://a.com/x,https://b.com/', '글 속 주소 뽑기(중복과 위험한 주소 제외)');
ok(B.showUrl('https://example.com/') === 'example.com' && B.showUrl('https://example.com/' + 'a'.repeat(200)).length === 80, '카드에 보일 주소');

// ---------- 카드 내용(prepare) ----------
const ctx = B.contextOf([{ role: 'user', text: '질문' }, { role: 'bot', text: '답입니다 https://ko.wikipedia.org/wiki/A 그리고 [링크](https://example.org/z)', sources: [{ title: 't', url: 'https://frenchfries777.com/p' }] }, { role: 'bot', text: '다크 모드로 바꿨어요.', ba: 1 }, { role: 'user', text: '새 탭에서 열어줘' }], null);
ok(ctx.answer.startsWith('답입니다') && !/바꿨어요/.test(ctx.answer), '이전 답은 동작 안내가 아니라 진짜 답');
const cur = { role: 'user', text: '링크 열어줘' };
const ctx2 = B.contextOf([{ role: 'user', text: '질문' }, { role: 'bot', text: '답입니다 https://ko.wikipedia.org/wiki/A 그리고 [링크](https://example.org/z)', sources: [{ title: 't', url: 'https://frenchfries777.com/p' }] }, { role: 'bot', text: '열었어요.', ba: 1 }, cur], cur);
ok(ctx2.answer.startsWith('답입니다') && ctx2.question === '질문' && ctx2.urls.length === 3 && ctx2.urls[0] === 'https://frenchfries777.com/p', '직전 답과 링크(출처 먼저): ' + ctx2.urls);
const E = (o) => Object.assign({ theme: { theme: 'dark', resolved: 'dark' }, size: 'm', supports: { speech: true, notify: true, share: true, fullscreen: true }, origin: 'http://localhost:1', selfUrl: 'http://localhost:1/', notifyPerm: 'default', isFull: false, ctx: ctx2, now: new Date(2026, 10, 29, 9, 5) }, o);
const prep = (t, o) => B.prepare(B.parse(t), E(o));
ok(prep('다크 모드로 바꿔 줘').info && /이미/.test(prep('다크 모드로 바꿔 줘').info), '이미 그 모드면 카드 없이 알린다');
ok(prep('라이트 모드로 바꿔줘').card && prep('라이트 모드로 바꿔줘').plan.value === 'light' && /되돌리기/.test(prep('라이트 모드로 바꿔줘').card.desc), '테마 카드는 되돌리기를 알린다');
ok(prep('화면 반대로 바꿔줘 모드').plan && prep('화면 반대로 바꿔줘 모드').plan.value === 'light', '반대로');
ok(prep('글자 크게 해줘').plan.value === 'l' && prep('글자 크게 해줘', { size: 'xl' }).info && prep('글씨 작게 해줘', { size: 's' }).info && prep('글자 제일 크게 해줘').plan.value === 'xl', '글자 단계와 끝');
const lk = prep('이 링크 새 탭에서 열어 줘');
ok(lk.card && lk.card.choices.length === 3 && lk.plan.where === 'tab' && /새 탭/.test(lk.card.quote) && /다른 사이트/.test(lk.card.desc), '링크가 여럿이면 고르게 한다: ' + JSON.stringify(lk.card));
ok(prep('이 링크 새 탭에서 열어 줘', { ctx: B.contextOf([], null) }).info, '열 링크가 없으면 알린다');
ok(prep('https://evil.example.com/ 이 탭에서 열어줘').plan.where === 'tab' && /새 탭으로 열어요/.test(prep('https://evil.example.com/ 이 탭에서 열어줘').card.desc), '다른 사이트는 이 탭에서 열지 않고 새 탭으로');
ok(prep('http://localhost:1/x 이 탭에서 열어줘').plan.where === 'self', '이 사이트는 이 탭에서 열 수 있다');
ok(/xn--/.test(prep('https://xn--80ak6aa92e.com 열어줘').card.desc), '특수 문자 도메인 경고');
ok(prep('새 탭 열어줘').plan.url === 'http://localhost:1/', '새 탭만 말하면 이 사이트를 연다');
ok(prep('답 복사해줘').plan.text.startsWith('답입니다') && prep('내 질문 복사해줘').plan.text === '질문' && prep('링크 복사해줘').plan.text === 'https://frenchfries777.com/p', '복사 대상');
ok(prep('답 복사해줘', { ctx: B.contextOf([], null) }).info, '복사할 게 없으면 알린다');
const dl = prep('대화 전체 txt로 내려받아 줘');
ok(dl.plan.name === 'taloric-chat-20261129-0905.txt' && /## 나/.test(dl.plan.text) && !/열었어요/.test(dl.plan.text), '내려받기 파일 이름과 내용(동작 안내 제외): ' + dl.plan.name);
ok(prep('답변 소리 내서 읽어줘').plan.text.includes('답입니다') && !/https?:/.test(prep('답변 소리 내서 읽어줘').plan.text), '읽을 글에서 주소를 뺀다');
ok(prep('답변 소리 내서 읽어줘', { supports: {} }).info && prep('공유해줘', { supports: {} }).info && prep('전체 화면으로 해줘', { supports: {} }).info && prep('알림 허용해줘', { supports: {} }).info, '지원 안 하는 브라우저는 카드 없이 알린다');
ok(/차단/.test(prep('알림 허용해줘', { notifyPerm: 'denied' }).info), '알림이 차단돼 있으면 방법을 알린다');
ok(prep('전체 화면 꺼줘').info && prep('전체 화면으로 해줘', { isFull: true }).info && prep('전체 화면 꺼줘', { isFull: true }).card, '전체 화면 상태에 맞춤');
ok(prep('읽기 멈춰').immediate === true, '읽기 멈추기는 카드 없이');
// 허용 목록 밖의 동작은 카드가 되지 않는다
ok(B.prepare({ kind: 'act', type: 'eval', code: 'alert(1)' }, E()) === null && B.prepare({ kind: 'act', type: 'link', url: 'javascript:alert(1)', from: 'text' }, E()).info, '목록에 없는 동작과 위험한 주소는 카드가 되지 않는다');
ok(B.prepare(null, E()) === null, '빈 동작');

// ---------- 진짜 브라우저 ----------
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('browser-actions pure: ' + n + ' ok (Playwright 없음: 화면 시험은 건너뜀)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctxB = await browser.newContext({ viewport: { width: 1100, height: 800 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctxB.newPage();
  globalThis.__page = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });
  const say = async (text) => { await page.fill('#input', text); await page.click('#sendBtn'); };
  const theme = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const fs_ = () => page.evaluate(() => document.documentElement.getAttribute('data-fs'));
  const cards = () => page.locator('.bubble.intent[aria-label="동작 확인"]');

  // 카드가 먼저 뜨고, [실행]을 누르기 전에는 아무것도 바뀌지 않는다
  ok(await theme() === 'dark', '처음은 어두운 화면');
  await say('라이트 모드로 바꿔 줘');
  await page.waitForSelector('.bubble.intent[aria-label="동작 확인"]');
  ok(/화면 모양 바꾸기/.test(await cards().innerText()) && /밝게/.test(await cards().innerText()), '카드가 뜬다');
  ok(await theme() === 'dark', '[실행] 전에는 바뀌지 않는다');
  ok(await page.evaluate(() => document.activeElement.textContent === '바꾸기'), '실행 단추에 포커스');
  ok(await page.locator('.msg.bot .bubble:not(.intent)').count() === 0, 'AI 답은 시작되지 않는다');
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('.bubble.intent .ap-status.ok');
  ok(await theme() === 'light' && await page.locator('.bubble.intent button').count() === 0, '[실행] 뒤에 바뀐다');
  // 되돌리기(토스트)
  await page.waitForSelector('.act-toast:not([hidden]) button:has-text("되돌리기")');
  await page.click('.act-toast button:has-text("되돌리기")');
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
  ok(await theme() === 'dark', '되돌리기로 어두운 화면으로');
  // 활동 기록 탭에도 남는다
  const logged = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.actions') || '[]').map((e) => e.kind + ':' + e.undone));
  ok(logged.length === 1 && logged[0] === 'ui.theme:true', '활동 기록에 남고 되돌림 표시: ' + logged);
  // 새로고침해도 대화에 결과 줄이 남는다
  await page.reload();
  await page.evaluate(() => { window.TALORIC_CONFIG.knowledgeUrl = ''; });
  await page.click('#history .conv-open');
  ok((await page.locator('.msg.bot').allInnerTexts()).join('|').includes('바꿨어요'), '결과 줄이 대화에 저장된다');
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].messages.every((m) => m.role === 'user' || m.ba === 1)), '동작 답에는 표시가 붙는다(기억 후보에서 빠짐)');

  // 이미 그 상태면 카드 없이
  await page.click('#newBtn');
  await say('다크 모드로 바꿔줘');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('이미')));
  ok(await cards().count() === 0, '이미 그 모드면 카드가 없다');

  // 글자 크기 + 취소
  await page.click('#newBtn');
  await say('글자 크게 해줘');
  await page.waitForSelector('.bubble.intent[aria-label="동작 확인"]');
  await page.click('.bubble.intent button:has-text("취소")');
  ok(await fs_() === 'm' && /취소했어요/.test(await cards().innerText()), '취소하면 아무것도 안 바뀐다');
  await say('글자 크게 해줘');
  await page.waitForFunction(() => document.querySelectorAll('.bubble.intent[aria-label="동작 확인"] button.pri').length === 1);
  await page.click('.bubble.intent button.pri');
  await page.waitForFunction(() => document.documentElement.getAttribute('data-fs') === 'l');
  ok(await fs_() === 'l', '글자 크기가 바뀐다');
  await page.click('.act-toast button:has-text("되돌리기")');
  await page.waitForFunction(() => document.documentElement.getAttribute('data-fs') === 'm');
  ok(await fs_() === 'm', '글자 크기도 되돌려진다');

  // 다른 말을 보내면 떠 있던 카드는 닫힌다
  await page.click('#newBtn');
  await say('다크 모드로 바꿔줘 라이트로');   // 애매하면 카드 없음
  await say('라이트 모드로 바꿔줘');
  await page.waitForSelector('.bubble.intent[aria-label="동작 확인"]');
  await say('안녕하세요 반가워요');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('시제품')));
  ok(await cards().count() === 0 && await theme() === 'dark', '다른 말을 보내면 카드가 닫히고 아무것도 안 바뀐다');

  // 새 탭 열기: 위험한 주소는 카드가 안 뜨고, 좋은 주소는 [실행]을 눌러야 새 탭이 열린다
  await page.click('#newBtn');
  await say('javascript:alert(1) 열어줘');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('시제품')));
  ok(await cards().count() === 0, 'javascript: 주소는 카드가 되지 않는다');
  await page.click('#newBtn');
  await say('http://localhost:' + srv.address().port + '/css/app.css 새 탭에서 열어줘');
  await page.waitForSelector('.bubble.intent[aria-label="동작 확인"]');
  ok(/새 탭/.test(await cards().innerText()) && ctxB.pages().length === 1, '카드가 뜨고 아직 새 탭은 없다');
  const [tab] = await Promise.all([ctxB.waitForEvent('page'), page.click('.bubble.intent button.pri')]);
  await tab.waitForLoadState();
  ok(/app\.css$/.test(tab.url()) && ctxB.pages().length === 2, '[실행]을 누르면 새 탭이 열린다');
  await tab.close();

  // 복사와 내려받기: 먼저 답이 있어야 한다
  await page.click('#newBtn');
  await say('아재개그 하나 해줘');
  await page.waitForFunction(() => document.querySelectorAll('.msg.bot .bubble').length >= 1 && document.querySelector('.msg.bot .bubble').textContent.length > 3);
  await page.waitForTimeout(2500);
  await say('답 복사해줘');
  await page.waitForSelector('.bubble.intent[aria-label="동작 확인"]');
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('.bubble.intent .ap-status.ok');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok(clip.length > 3 && !/복사/.test(clip), '답이 클립보드에 복사된다: ' + clip.slice(0, 30));
  await say('대화 전체 txt로 내려받아 줘');
  await page.waitForFunction(() => document.querySelectorAll('.bubble.intent[aria-label="동작 확인"] button.pri').length === 1);
  const [dlw] = await Promise.all([page.waitForEvent('download'), page.click('.bubble.intent button.pri')]);
  ok(/^taloric-chat-\d{8}-\d{4}\.txt$/.test(dlw.suggestedFilename()), '파일이 내려받아진다: ' + dlw.suggestedFilename());

  // 스크롤, 설정 창, 새 대화
  await say('맨 위로 스크롤해줘');
  await page.waitForFunction(() => document.querySelectorAll('.bubble.intent[aria-label="동작 확인"] button.pri').length === 1);
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('.bubble.intent .ap-status.ok');
  await say('설정 열어줘');
  await page.waitForFunction(() => document.querySelectorAll('.bubble.intent[aria-label="동작 확인"] button.pri').length === 1);
  await page.click('.bubble.intent button.pri');
  await page.waitForSelector('#settingsModal:not([hidden])');
  ok(true, '설정 창이 열린다');
  // 설정: 브라우저 동작 탭, 끄면 보통 대화
  await page.click('#settingsTabs button:has-text("브라우저 동작")');
  ok(await page.getAttribute('#baSw', 'aria-checked') === 'true' && /켜져/.test(await page.textContent('#baNote')), '설정: 기본은 켜짐');
  await page.click('#baSw');
  ok(await page.getAttribute('#baSw', 'aria-checked') === 'false' && await page.evaluate(() => localStorage.getItem('taloric.v1.browseract')) === '0', '끄면 저장');
  await page.keyboard.press('Escape');
  await page.click('#newBtn');
  await say('라이트 모드로 바꿔 줘');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('시제품')));
  ok(await cards().count() === 0 && await theme() === 'dark', '끄면 보통 대화로 간다');
  await page.evaluate(() => localStorage.setItem('taloric.v1.browseract', '1'));

  // 못 하는 일은 못 한다고 답한다(카드 없음)
  await page.click('#newBtn');
  await say('다른 탭 다 닫아줘');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('웹 페이지가 할 수 없는')));
  ok(await cards().count() === 0 && await page.locator('.msg.bot').count() === 1, '탭 닫기는 못 한다고 안내');
  await say('브라우저에서 뭐 할 수 있어? 탭 닫기나 팝업 같은 거 할 수 있어?');
  await page.waitForFunction(() => [...document.querySelectorAll('.msg.bot .bubble')].some((b) => b.textContent.includes('[실행]')));
  ok(/다크·라이트 모드/.test((await page.locator('.msg.bot').allInnerTexts()).join('|')) && await page.locator('.msg.bot li').count() >= 5, '무엇을 할 수 있는지 목록');

  ok(errors.length === 0, '콘솔 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('browser-actions: ' + n + ' ok');
})().catch(async (e) => { console.error(e); try { console.error('--- 화면 ---\n' + (await globalThis.__page.locator('#thread').innerText())); } catch (x) { /* 화면 없음 */ } process.exit(1); });
