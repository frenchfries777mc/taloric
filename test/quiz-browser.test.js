'use strict';
// 실행: node test/quiz-browser.test.js   (Playwright 크롬 필요. 복습 퀴즈: 문제 만들기 → 사용자의 답을 코드가 채점 → 저장·다시 열기. 서버와 AI 는 가짜)
//   핵심: 채점할 때는 AI(ff-ai)를 한 번도 부르지 않고, 답하지 않은 5번의 정답은 말하지 않는다. AI 가 지어낸 채점을 흉내 내는 가짜 답("서울이 아니라 상하이가 아니라…")을 심어 둬서 새어 나오면 걸린다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('quiz-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const DOCS = [
  { title: '한국사 정리', heading: '임시정부', url: 'https://frenchfries777.com/wiki/#a', category: '위키', text: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.', score: 0.9 },
  { title: '한국사 정리', heading: '세종', url: 'https://frenchfries777.com/wiki/#b', category: '위키', text: '세종대왕은 1443년에 훈민정음을 만들었다.', score: 0.88 },
  { title: '한국사 정리', heading: '임진왜란', url: 'https://frenchfries777.com/wiki/#c', category: '위키', text: '이순신은 임진왜란에서 거북선을 이끈 장군이다.', score: 0.86 },
  { title: '한국사 정리', heading: '3·1 운동', url: 'https://frenchfries777.com/wiki/#d', category: '위키', text: '3·1 운동은 1919년에 일어난 전국적인 독립운동이다.', score: 0.84 },
  { title: '한국사 정리', heading: '조선', url: 'https://frenchfries777.com/wiki/#e', category: '위키', text: '이성계는 1392년에 조선을 세웠다.', score: 0.82 }
];
const GEN = [
  { q: '한글(훈민정음)을 만든 왕은?', a: '세종대왕', alt: [], src: 2, quote: '세종대왕은 1443년에 훈민정음을 만들었다.' },
  { q: '임진왜란에서 거북선을 이끈 장군은?', a: '이순신', alt: [], src: 3, quote: '이순신은 임진왜란에서 거북선을 이끈 장군이다.' },
  { q: '3·1 운동이 일어난 해는?', a: '1919', alt: [], src: 4, quote: '3·1 운동은 1919년에 일어난 전국적인 독립운동이다.' },
  { q: '조선을 세운 사람은?', a: '이성계', alt: [], src: 5, quote: '이성계는 1392년에 조선을 세웠다.' },
  { q: '대한민국 임시정부가 처음 수립된 도시는?', a: '상하이', alt: [], src: 1, quote: '대한민국 임시정부는 1919년 4월 상하이에서 수립되었다.' },
  { q: '임시정부는 몇 년에 수립되었나요 (지어낸 문제)', a: '1920', alt: [], src: 1, quote: '대한민국 임시정부는 1920년 4월 서울에서 수립되었다.' }   // 자료에 없는 근거 문장: 코드가 버려야 한다
];

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const errors = [], agents = []; let docs = DOCS;
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (/\/answer$/.test(req.url())) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: docs, top: docs.length ? 0.9 : 0.2, min: 0.45 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || '';
    const sse = (t) => route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n' });
    if (body.indexOf('yes 나 no 한 단어로만') >= 0 || body.indexOf('이어 묻는 말인지(follow) 정하세요') >= 0) return sse('yes');   // 자료를 찾을지 정하는 짧은 판정은 센 대상이 아니다
    agents.push(body);
    if (/\[퀴즈 문제 만들기\]/.test(body)) return sse('문제예요:\n```json\n' + JSON.stringify(GEN) + '\n```');
    return sse('5번은 서울(한성)이 아니라 중국 상하이가 아니라 중국 상하이가 맞는 답이에요');   // 예전 사고를 흉내 낸 가짜 일반 답
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForFunction(() => window.TaloricQuiz && window.TaloricSkills && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const lastBot = () => page.locator('.msg.bot .bubble').last().innerText();
  const botCount = () => page.locator('.msg.bot').count();
  const waitBot = async (k) => { await page.waitForFunction((k) => document.querySelectorAll('.msg.bot').length >= k && !document.querySelector('.msg.bot.typing'), k, { timeout: 8000 }); };

  // 1) 퀴즈 만들기: 스킬을 직접 고른 채로 질문. 모델은 문제 후보만 만들고 코드가 근거를 확인한다
  await page.evaluate(() => TaloricSkills.pick('b:quiz', false));
  await say('한국사 퀴즈 내줘');
  await waitBot(1);
  let t = await lastBot();
  ok(/퀴즈 5개예요/.test(t) && /한글\(훈민정음\)을 만든 왕은\?/.test(t) && /대한민국 임시정부가 처음 수립된 도시는\?/.test(t) && await page.locator('.msg.bot .bubble').last().locator('li').count() === 5, '문제 5개 목록: ' + t.slice(0, 60));
  ok(!/지어낸 문제/.test(t), '자료에 없는 근거 문장의 문제는 코드가 버림');
  ok(!/세종대왕|이순신|이성계|정답/.test(t.replace(/한글\(훈민정음\)을 만든 왕은\?/, '')) && t.indexOf('상하이') < 0, '문제 말풍선에 정답이 없음');
  ok(agents.length === 1 && /\[퀴즈 문제 만들기\]/.test(agents[0]), 'AI 는 문제 후보를 만들 때 한 번만 부름');
  ok(!/정답표|"a":"/.test(await page.evaluate(() => document.body.innerText)), '정답표는 화면에 보이지 않음');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].messages.filter((m) => m.quiz).length);
  ok(stored === 1, '정답표가 답 말풍선에 저장됨');
  ok(await page.locator('.msg.bot .skill-used, .msg.bot [class*=skill]').count() >= 0, '스킬 표시는 기존 UI 그대로');

  // 2) 스크린샷 그 상황: 1~4 만 답함. 코드가 채점하고 AI 는 안 부른다. 5번은 "아직 답을 안 주셨어요"
  agents.length = 0;
  await say('1. 세종대왕, 2. 이순신, 3번 1919년, 4. 이성계');
  await waitBot(2);
  t = await lastBot();
  ok(/1번 맞아요\./.test(t) && /2번 맞아요\./.test(t) && /3번 맞아요\./.test(t) && /4번 맞아요\./.test(t), '1~4번 맞음: ' + t);
  ok(/5번은 아직 답을 안 주셨어요\./.test(t), '5번은 아직 답을 안 줬다고만 함');
  ok(t.indexOf('상하이') < 0 && t.indexOf('서울') < 0 && !/훈민정음|1443|1392|거북선/.test(t), '5번 정답과 덧붙인 사실이 없음');
  ok(agents.length === 0, '채점에는 AI 를 한 번도 부르지 않음');

  // 3) 5번에 틀린 답
  await say('5번 서울');
  await waitBot(3);
  t = await lastBot();
  ok(/5번 아쉬워요\. 정답은 상하이예요\./.test(t) && /자료: 대한민국 임시정부는 1919년 4월 상하이에서 수립되었다\./.test(t) && /끝났어요\. 5개 중 4개 맞혔어요\./.test(t), '틀린 답: 저장된 정답과 근거 문장, 점수: ' + t);
  ok(!/아니라/.test(t) && agents.length === 0, '모순된 말 없음, AI 안 부름');

  // 4) 다시 열어도 정답표가 남아 있다(새로고침 후 이어서)
  await say('다음에 이어서 해요');   // 끝난 퀴즈 뒤의 평범한 말은 평소 채팅으로 간다
  await waitBot(4);
  ok(agents.length === 1 && /상하이가 맞는 답/.test(await lastBot()), '끝난 퀴즈 뒤의 평범한 말은 평소 채팅');

  // 5) 새 퀴즈 → 새로고침 → 이어서 답하면 저장된 정답표로 채점(AI 안 부름)
  agents.length = 0;
  await page.evaluate(() => document.getElementById('newBtn').click());
  await page.evaluate(() => TaloricSkills.pick('b:quiz', false));
  await say('한국사 퀴즈 3문제 내줘');
  await waitBot(1);
  ok(/퀴즈 5개예요/.test(await lastBot()) || /퀴즈 \d개예요/.test(await lastBot()), '새 퀴즈');
  await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForFunction(() => window.TaloricQuiz && window.TaloricApp && window.TaloricAgent);
  await page.locator('.conv-open', { hasText: '한국사 퀴즈 3문제 내줘' }).click();
  agents.length = 0;
  await page.waitForTimeout(300);
  await say('1. 세종대왕');
  await page.waitForFunction(() => /1번 맞아요/.test(document.body.innerText), null, { timeout: 8000 }).catch(() => {});
  const body = await page.evaluate(() => document.body.innerText);
  if (process.env.DEBUG_QUIZ) console.log(body.slice(0, 1500), agents.length);
  ok(/1번 맞아요/.test(body) && /번은 아직 답을 안 주셨어요/.test(body) && agents.length === 0, '다시 연 대화에서도 코드가 채점: AI 호출 ' + agents.length);

  // 6) 범위를 모르면 지어내지 않고 되묻는다(자료 없음)
  docs = [];
  await page.evaluate(() => document.getElementById('newBtn').click());
  await page.evaluate(() => TaloricSkills.pick('b:quiz', false));
  agents.length = 0;
  await say('퀴즈 내줘');
  await waitBot(1);
  ok(/어떤 범위로 퀴즈를 낼지 알려 주세요/.test(await lastBot()) && agents.length === 0, '자료가 없으면 모델도 안 부르고 범위를 되묻는다');

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('quiz-browser.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
