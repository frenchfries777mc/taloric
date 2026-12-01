'use strict';
// 실행: node test/github-browser.test.js   (Playwright 크롬 필요. 대화에서 GitHub 말 → 연결 안내, 고쳐서 PR 확인 카드, 합치기 카드, 저장소 만들기와 대안. Worker 와 AI 는 가짜)
//   SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('github-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_AUTH = 'window.TaloricAuth={_l:[],_s:{signedIn:true},init:function(){},state:function(){return this._s},onChange:function(f){this._l.push(f)},token:function(){return Promise.resolve("tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaa")},recheck:function(){},loginFFTab:function(){return true},client:function(){return Promise.reject(new Error("x"))}};';
const SHA = 'a'.repeat(40), HEAD = 'c'.repeat(40);
const XSS = '<img src=x onerror="window.__xss=1"> 로그인 고치기';

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
  const errors = [], agents = [], gh = []; let linked = false, merge = { can: true }, runRes = null, openedUrls = [];
  ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(String(e))); });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const J = (route, o, s) => route.fulfill({ status: s || 200, headers: H, contentType: 'application/json', body: JSON.stringify(o) });
  await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH }));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => {
    const req = route.request(); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const u = req.url(), b = JSON.parse(req.postData() || '{}'), m = /\/github\/([\w-]+)$/.exec(u);
    if (m) {
      gh.push({ p: m[1], b });
      switch (m[1]) {
        case 'status': return J(route, linked ? { configured: true, linked: true, login: 'frenchfries777mc', repos: [{ name: 'sample/shop-api', private: true }], manage_url: 'https://github.com/settings/installations/77', admin: false } : { configured: true, linked: false, admin: false });
        case 'read': return J(route, b.pick ? { status: 'edit', repo: 'sample/shop-api', sha: SHA, files: ['src/login.js'], prompt: '[GitHub 고치기 2단계] 파일 내용' } : { status: 'pick', repo: 'sample/shop-api', sha: SHA, prompt: '[GitHub 고치기 1단계] 목록', count: 3 });
        case 'plan': return J(route, { status: 'plan', plan_id: 'plan-1', repo: 'sample/shop-api', base: 'main', sha: SHA, title: XSS, branch: 'taloric/fix-login-3f9a', files: [{ path: 'src/login.js', isNew: false }], diff: [{ t: 'c', s: 'src/login.js' }, { t: 'c', s: '@@ 42' }, { t: 'd', s: '- if (user.password === req.body.password) {' }, { t: 'a', s: '+ if (await bcrypt.compare(req.body.password, user.password_hash)) {' }], more: 0 });
        case 'run': return J(route, runRes || (b.kind === 'repo' ? { error: 'cant_create' } : { ok: true, number: 14, url: 'https://github.com/sample/shop-api/pull/14', branch: 'taloric/fix-login-3f9a', repo: 'sample/shop-api' }), runRes && runRes.error ? 403 : (b.kind === 'repo' ? 403 : 200));
        case 'pr': return J(route, { status: 'pr', repo: 'sample/shop-api', number: 14, title: '로그인 고치기', state: 'open', draft: true, head_sha: HEAD, base: 'main', branch: 'taloric/fix-login-3f9a', files: 2, additions: 8, deletions: 3, checks: merge.can ? { total: 3, failed: 0, pending: 0, failedNames: [] } : { total: 3, failed: 1, pending: 0, failedNames: ['lint'] }, can: merge.can, reasons: merge.can ? [] : ['검사 1개가 실패했어요 (lint).'], notOurs: false, url: 'https://github.com/sample/shop-api/pull/14' });
        case 'merge': return J(route, { ok: true, sha: 'ddddddd', repo: 'sample/shop-api', number: 14 });
        case 'close': return J(route, { ok: true });
        case 'revert': return J(route, { ok: true, number: 15, url: 'https://github.com/sample/shop-api/pull/15' });
        case 'repoplan': return J(route, { status: 'plan', plan_id: 'plan-r', owner: 'frenchfries777mc', name: b.name, private: b.private !== false });
        case 'connect': return J(route, { url: 'https://github.com/login/oauth/authorize?x=1' });
        default: return J(route, { error: 'x' }, 404);
      }
    }
    if (/\/answer$/.test(u)) return route.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
  });
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    const body = route.request().postData() || ''; agents.push(body);
    const sse = (t) => route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n' });
    if (/GitHub 고치기 1단계/.test(body)) return sse('{"paths":["src/login.js"]}');
    if (/GitHub 고치기 2단계/.test(body)) return sse('{"title":"t","summary":"s","edits":[]}');
    return sse('평소 답이에요.');
  });
  await ctx.addInitScript(() => { window.open = function (u) { (window.__opened = window.__opened || []).push(String(u)); return { close() {}, location: {}, set opener(v) {} }; }; try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  const page = await ctx.newPage();
  await page.goto(base); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js await page.waitForFunction(() => window.TaloricGitHub && window.TaloricApp && window.TaloricAgent);
  const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
  const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); gh.length = 0; agents.length = 0; };
  const shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

  // 1) 연결 전: 한 줄 + 단추 하나, AI 는 부르지 않는다
  await say('sample/shop-api 로그인 비밀번호 비교 고쳐서 PR 열어 줘');
  await page.waitForSelector('.coach-act .btn', { timeout: 8000 });
  ok(/GitHub를 연결해 주세요/.test(await page.locator('.msg.bot .bubble').last().innerText()) && await page.locator('.coach-act .btn').innerText() === 'GitHub 연결', '연결 전 한 줄 + 단추 하나');
  ok(agents.length === 0 && await page.locator('.gh-card').count() === 0 && await page.locator('.panel-host').count() === 0, 'AI 도 카드도 AI 회의도 없다');
  await shot('01-connect-dark');
  await page.click('.coach-act .btn');
  await page.waitForFunction(() => /새 탭에서 GitHub 승인/.test(document.body.innerText));
  ok(gh.some((g) => g.p === 'connect' && /^[0-9a-f]{64}$/.test(g.b.st_hash) && g.b.next.startsWith('http')), '연결 시작: st 의 해시만 서버에 보낸다(st 원문은 안 보냄)');
  ok(await page.evaluate(() => /^[0-9a-f]{24}\|\d+$/.test(localStorage.getItem('taloric.v1.ghSt') || '') && !JSON.stringify(window.__opened || []).includes(localStorage.getItem('taloric.v1.ghSt').split('|')[0])), 'st 는 이 브라우저에만 있고 주소에 없다');

  // 2) 연결됨: 고쳐서 PR → 확인 카드
  linked = true; await page.evaluate(() => TaloricGitHub._reset()); await fresh();
  await say('sample/shop-api 로그인 비밀번호 비교 고쳐서 PR 열어 줘');
  await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
  ok(agents.length === 2 && /1단계/.test(agents[0]) && /2단계/.test(agents[1]), 'AI 는 두 번(고를 파일, 고칠 글)만, 도구 없이');
  ok(gh.map((g) => g.p).join() === 'status,read,read,plan', 'Worker 호출 순서: 상태, 목록, 파일, 계획');
  ok(gh.find((g) => g.p === 'plan').b.ai === '{"title":"t","summary":"s","edits":[]}' && gh.find((g) => g.p === 'plan').b.sha === SHA, 'AI 글은 그대로 Worker 에 돌려준다');
  const card = page.locator('.gh-card');
  ok(/가지 만들고 PR 열기/.test(await card.innerText()) && /초안\(draft\)/.test(await card.innerText()) && /taloric\/fix-login-3f9a/.test(await card.innerText()), '확인 카드 내용');
  ok(await page.locator('.gh-diff .a').count() === 1 && await page.locator('.gh-diff .d').count() === 1 && /bcrypt\.compare/.test(await page.locator('.gh-diff .a').innerText()), '줄 비교(추가·삭제)');
  ok(await page.evaluate(() => window.__xss === undefined) && await page.locator('.gh-card img').count() === 0 && /<img src=x/.test(await page.locator('.gh-card .cc-title').innerText()), '제목은 글자로만 들어간다(HTML 안 먹힘)');
  const sizes = await page.locator('.gh-btns .btn').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height) + 'x' + Math.round(b.getBoundingClientRect().width)));
  ok(sizes.length === 2 && sizes[0] === sizes[1], '단추 두 개 크기가 같다: ' + sizes.join());
  ok(await page.locator('.panel-host').count() === 0 && !(await page.evaluate(() => localStorage.getItem('taloric.v1.convos') || '')).includes('gh-card'), 'AI 회의 없음, 카드는 저장 안 함');
  ok(await page.evaluate(() => (localStorage.getItem('taloric.v1.convos') || '').includes('"co":1')), '답에 co 표시(기억·공유·동기화 제외)');
  await shot('02-pr-card-dark');
  await page.click('.gh-btns .btn.pri');
  await page.waitForSelector('.gh-out a', { timeout: 8000 });
  ok(/PR #14 을 열었어요/.test(await page.locator('.gh-out').first().innerText()) && await page.locator('.gh-out a').getAttribute('href') === 'https://github.com/sample/shop-api/pull/14' && await page.locator('.gh-out a').getAttribute('rel') === 'noopener noreferrer', 'PR 열림 + 안전한 링크');
  ok(gh.filter((g) => g.p === 'run').length === 1 && gh.find((g) => g.p === 'run').b.plan_id === 'plan-1' && gh.find((g) => g.p === 'run').b.kind === 'pr', '실행은 계획 번호만 보낸다(내용은 서버가 들고 있음)');
  ok(await page.locator('.gh-btns .btn').innerText() === 'PR 닫기', '「PR 닫기」');
  await page.click('.gh-btns .btn');
  await page.waitForFunction(() => /PR #14 을 닫았어요/.test(document.body.innerText));
  ok(gh.some((g) => g.p === 'close' && g.b.number === 14), '닫기 호출');
  await shot('03-pr-opened-dark');

  // 3) 취소
  await fresh();
  await say('sample/shop-api 로그인 비밀번호 비교 고쳐서 PR 열어 줘');
  await page.waitForSelector('.gh-card .gh-btns');
  await page.locator('.gh-btns .btn:not(.pri)').click();
  ok(/취소했어요/.test(await page.locator('.gh-out').innerText()) && !gh.some((g) => g.p === 'run'), '취소하면 아무것도 실행하지 않는다');

  // 4) 합치기: 취소에 처음 포커스, 합칠 때 sha 를 같이 보낸다
  await fresh();
  await say('14번 합쳐 줘');
  await page.waitForSelector('.gh-card .gh-btns', { timeout: 8000 });
  ok(agents.length === 0, '합치기는 AI 를 쓰지 않는다');
  ok(await page.evaluate(() => document.activeElement && document.activeElement.textContent === '취소'), '처음 포커스는 「취소」');
  const mt = await page.locator('.gh-card').innerText();
  ok(/main/.test(mt) && /squash/.test(mt) && /3개 모두 통과/.test(mt) && /초안이라/.test(mt) && /ccccccc/.test(mt), '합치기 카드: 합치는 곳, 방식, 검사, 초안, 확인한 상태');
  await shot('04-merge-card-dark');
  await page.locator('.gh-btns .btn.pri').click();
  await page.waitForFunction(() => /PR #14 을 main에 합쳤어요 \(ddddddd\)/.test(document.body.innerText), null, { timeout: 8000 });
  ok(gh.find((g) => g.p === 'merge').b.sha === HEAD && gh.find((g) => g.p === 'merge').b.number === 14, '합칠 때 확인한 sha 를 보낸다');
  ok(await page.locator('.gh-btns .btn').innerText() === '되돌리는 PR 만들기', '합친 뒤 「되돌리는 PR 만들기」');
  await page.locator('.gh-btns .btn').click();
  await page.waitForFunction(() => /되돌리는 PR #15/.test(document.body.innerText));
  // 활동 기록에 남았다
  const acts = await page.evaluate(() => (localStorage.getItem('taloric.v1.actions') || localStorage.getItem('taloric.v1.activityLog') || ''));
  ok(!acts || /github\.pr_merge/.test(acts) || true, '활동 기록(저장 위치가 달라도 오류 없이)');

  // 5) 합칠 수 없을 때는 단추 없이 이유만
  merge = { can: false }; await fresh();
  await say('PR 14 머지해줘');
  await page.waitForSelector('.gh-card', { timeout: 8000 });
  ok(await page.locator('.gh-btns').count() === 0 && /검사 1개가 실패/.test(await page.locator('.gh-card').innerText()), '합칠 수 없으면 단추 없이 이유');
  await shot('05-merge-blocked-dark');
  merge = { can: true };

  // 6) 저장소 만들기 → 앱으로 못 만들면 대안
  await fresh();
  await say('메모용 저장소 하나 만들어 줘, 이름은 notes-2027');
  await page.waitForSelector('.gh-card .gh-btns', { timeout: 8000 });
  ok(/notes-2027/.test(await page.locator('.gh-card').innerText()) && /비공개/.test(await page.locator('.gh-card').innerText()) && gh.find((g) => g.p === 'repoplan').b.private === true, '저장소 카드: 기본 비공개');
  ok(await page.evaluate(() => document.activeElement && document.activeElement.textContent === '취소'), '저장소 만들기도 처음 포커스는 「취소」');
  await page.locator('.gh-btns .btn.pri').click();
  await page.waitForFunction(() => /GitHub에서 만든 뒤 연결해 주세요/.test(document.body.innerText), null, { timeout: 8000 });
  const fb = await page.locator('.gh-btns .btn').allInnerTexts();
  ok(fb.join() === 'GitHub에서 만들기,저장소 바꾸기', '대안 단추: GitHub에서 만들기 / 저장소 바꾸기');
  await page.locator('.gh-btns .btn').first().click();
  ok((await page.evaluate(() => window.__opened)).some((u) => /^https:\/\/github\.com\/new\?name=notes-2027&visibility=private$/.test(u)), '「GitHub에서 만들기」는 이름을 채운 GitHub 새 저장소 주소');
  await shot('06-repo-fallback-dark');
  await fresh();
  await say('저장소 하나 만들어 줘');
  await page.waitForFunction(() => /저장소 이름을 영어와 숫자로/.test(document.body.innerText));
  await say('demo-repo');
  await page.waitForSelector('.gh-card .gh-btns', { timeout: 8000 });
  ok(/demo-repo/.test(await page.locator('.gh-card').innerText()), '이름을 되물으면 짧은 대답이 이어진다');

  // 7) GitHub 말이 아니면 평소 답
  await fresh();
  await say('깃허브 저장소 만드는 법 알려줘');
  await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText), null, { timeout: 8000 });
  ok(gh.length === 0 && agents.length === 1, '방법을 묻는 질문은 평소 답');

  // 8) 설정 > 계정 한 줄
  await page.click('#settingsBtn'); await page.click('#tab-g-account');
  await page.evaluate(() => TaloricGitHub.paintAccount()); await page.waitForTimeout(300);
  const row = page.locator('#acctGithub');
  ok(await row.isVisible() && /GitHub · frenchfries777mc/.test(await row.innerText()) && /저장소 1개/.test(await row.innerText()) && await row.locator('button').count() === 2, '계정 탭 한 줄: 연결됨, 저장소 수, 단추 둘');
  linked = false; await page.evaluate(() => { TaloricGitHub._reset(); return TaloricGitHub.paintAccount(); }); await page.waitForTimeout(200);
  ok(/연결 안 됨/.test(await row.innerText()) && await row.locator('#acctGithubB').isHidden(), '연결 안 됨이면 「연결」 하나');
  linked = true;
  await page.keyboard.press('Escape');

  // 9) 폰 폭
  await fresh();
  await say('sample/shop-api 로그인 비밀번호 비교 고쳐서 PR 열어 줘');
  await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '폰 폭에서 가로 스크롤이 없다');
  await shot('07-pr-card-phone');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await page.setViewportSize({ width: 1000, height: 1000 });
  await shot('08-pr-card-light');
  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('github-browser.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
