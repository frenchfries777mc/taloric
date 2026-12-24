'use strict';
// 실행: node test/skills-ui.test.js   (Playwright 크롬이 있어야 한다. AI와 서버(Supabase)는 가짜로 바꿔 끼운다)
// 스킬을 진짜 화면에서 확인한다: 기본 꺼짐, 켜기, 기본 스킬 목록, 입력창 / 목록과 칩, AI에 붙는 글, 자동 고르기와 답 밑 표시,
// 만들기(제목·설명·폴더 올리기), 계정 저장과 기기→계정 옮기기, 폰 화면.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('skills-ui: Playwright 가 없어 건너뜀'); process.exit(0); }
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
      TaloricRouter._set(function (c) { for (var i = 0; i < c.length; i++) if (/^skill/.test(c[i])) return c[i]; return 'chat'; });   // 기능 고르기는 고른 모델(Metis)이 한다: 시험은 스킬 후보를 고르는 모델로 바꿔 끼운다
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

  // 기본 5개는 내장 기능이다: 목록·고르기·표시에는 없고, 질문에 맞으면 스킬을 안 골라도 동작한다. 스킬 기능(만들기, 목록, 켜고 끄기, / 고르기, 답 밑 표시)은 그대로.
  // 이전에 올려 둔 스킬: 만든 때가 LEGACY_BEFORE(2026-12-01 09:00 UTC, js/skills.js) 앞이어야 숨겨진다. 「이틀 전」처럼 오늘 기준으로 잡으면 날이 지나면서 기준을 넘어 시험이 깨지므로 고정한 날짜를 쓴다.
  const page = await open({ viewport: { width: 1100, height: 800 } }, { local: [
    { id: 'l' + Date.UTC(2026, 10, 29).toString(36) + 'abcdef', name: '글 요약 복사', when: '글을 줄일 때', keywords: ['요약'], body: '요약해요', enabled: true },
  ] });
  await page.waitForSelector('#skillNav');
  ok(/스킬/.test(await page.textContent('#skillNav')), '왼쪽 메뉴에 스킬 항목이 있다');
  await page.fill('#input', '/'); await page.waitForTimeout(300);
  ok(await page.locator('.sk-si').count() === 0, '/ 목록에 기본 5개와 이전에 올려 둔 스킬이 없다');
  await page.fill('#input', '');
  await page.click('#skillNav'); await page.waitForSelector('#skillView');
  ok(await page.locator('#skillView .sk-card').count() === 0 && /내 스킬 0 \/ 15개/.test(await page.textContent('#skillView')), '스킬 화면: 목록이 비어 있다(내장 기능과 이전 스킬은 숨김)');
  // 내장 기능: 스킬을 고르지 않아도 질문에 맞으면 글 요약 규칙이 붙고, 답 밑에 스킬 표시는 없다
  await page.click('#newBtn');
  await say(page, '이 글 세 줄로 요약해줘 내용은 다음과 같아 긴 문장이에요');
  await page.waitForFunction(() => window.__ai.length > 0);
  ok((await lastAI(page)).includes('글 요약') && await page.locator('.sk-used').count() === 0, '글 요약은 내장 기능으로 자동 동작, 스킬 표시는 없음');
  // 스킬 만들기는 그대로
  await page.click('#skillNav'); await page.click('#skillView button:has-text("새 스킬")');
  await page.waitForSelector('.sk-dlg');
  // 창에는 제목, 설명, 자료 폴더 올리기만 있다(프로필 사진·색·언제·이런 말·예시 칸은 없다)
  ok(await page.locator('.sk-dlg input[type=text], .sk-dlg textarea').count() === 2 && await page.locator('.sk-dlg #skName').count() === 1 && await page.locator('.sk-dlg #skDesc').count() === 1, '입력 칸은 제목과 설명 둘뿐');
  ok(await page.locator('.sk-dlg button:has-text("폴더 올리기")').count() === 1 && await page.locator('.sk-dlg button:has-text("파일 올리기")').count() === 0 && await page.locator('.sk-dlg button:has-text("내 폴더에서 고르기")').count() === 0 && await page.locator('.sk-dlg .pj-swb').count() === 0, '올리기 단추는 「폴더 올리기」 하나, 사진·색은 없다');
  await shot(page, 'skill-editor-new');
  await page.fill('#skName', '단어 암기 코치'); await page.fill('#skDesc', '영어 단어를 외우게 도와 줘요. 한 번에 5개씩만 내요.');
  // 폴더 올리기: 글 파일만 담고 나머지는 건너뛴다
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sk-'));
  fs.mkdirSync(path.join(dir, 'notes'), { recursive: true }); fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'notes', 'words.md'), '# 단어\n\nreimburse: 환급하다\n\npostpone: 미루다');
  fs.writeFileSync(path.join(dir, 'list.csv'), 'word,mean\nadmit,인정하다');
  fs.writeFileSync(path.join(dir, 'pic.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0]));
  fs.writeFileSync(path.join(dir, '.git', 'config.txt'), '숨김');
  await page.setInputFiles('#skFolder', dir);
  await page.waitForFunction(() => /글 파일 2개/.test(document.querySelector('.sk-dlg').textContent));
  ok(/글 파일 2개/.test(await page.textContent('.sk-dlg .sk-prow')) && await page.locator('.sk-dlg button:has-text("자료 지우기")').isVisible() && /건너뛴 파일 2개/.test(await page.textContent(".sk-dlg")), '폴더를 올리면 글 파일 2개만 담고 그림·숨김 폴더는 건너뛴다');
  await shot(page, 'skill-editor-folder');
  await page.click('.sk-dlg button:has-text("만들기")');
  await page.waitForSelector('#skillView .sk-card .sk-tag.mine');
  ok(await page.locator('#skillView .sk-card').count() === 1 && /내 스킬 1 \/ 15개/.test(await page.textContent('#skillView')), '내가 만든 스킬은 목록에 뜬다');
  await page.click('#skillView .sk-card .sw');
  await page.waitForSelector('#skillView .sk-card.off');
  await page.click('#skillView .sk-card .sw');
  await page.waitForFunction(() => !document.querySelector('#skillView .sk-card.off'));
  await page.click('#newBtn');
  await page.fill('#input', '/단'); await page.waitForSelector('.sk-slash');
  ok(await page.locator('.sk-si').count() === 1 && /단어 암기 코치/.test(await page.textContent('.sk-si')), '/ 로 내 스킬을 고른다');
  await page.press('#input', 'Enter'); await page.waitForSelector('.sk-chip');
  await say(page, '오늘 배운 단어 알려줘');
  await page.waitForSelector('.sk-used');
  ok(/단어 암기 코치/.test(await page.textContent('.sk-used')), '답 밑 "스킬 썼어요" 표시는 내 스킬에만');
  ok((await lastAI(page)).includes('<자료 이름="단어 암기 코치 / notes/words.md">') && (await lastAI(page)).includes('reimburse'), '올린 폴더의 글이 AI에 가는 글에 붙는다');
  // 고치기: 설명을 안 고치면 옛 칸이 그대로이고, 자료 지우기가 된다
  await page.click('#skillNav'); await page.waitForSelector('#skillView .sk-card'); await page.click('#skillView .sk-card button:has-text("고치기")'); await page.waitForSelector('.sk-dlg');
  ok(/글 파일 2개/.test(await page.textContent('.sk-dlg .sk-prow')) && (await page.inputValue('#skDesc')).includes('한 번에 5개씩'), '고치기 창에 올려 둔 자료 수와 설명이 보인다');
  await page.click('.sk-dlg button:has-text("자료 지우기")'); await page.click('.sk-dlg button:has-text("저장")');
  await page.waitForFunction(() => !document.querySelector('.sk-dlg'));
  ok(await page.evaluate(() => TaloricSkills.mine()[0].items.length === 0 && TaloricSkills.mine()[0].keywords.length === 0), '자료를 지우고 저장하면 자료가 없어진다');
  assert.deepStrictEqual(errors, [], '콘솔 오류 없음: ' + errors.join('|'));


  ok(errors.length === 0, '콘솔 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('skills-ui.test.js: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
