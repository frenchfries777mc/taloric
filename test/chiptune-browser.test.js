'use strict';
// 실행: node test/chiptune-browser.test.js   (Playwright 크롬이 있을 때만. 소리 부탁 → AI(가짜)가 소리 데이터를 씀 → 재생 카드 → 재생·정지·빠른 고치기·저장·다시 열기 → 고쳐 달라는 말에 점검 숫자가 붙는지)
// 화면 사진이 필요하면 SHOT_DIR=폴더 를 붙인다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('chiptune-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..'), SHOT = process.env.SHOT_DIR || '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(ROOT, u.replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 화면 사진용 곡: C 장조 8마디, 맑은 멜로디 + 화음 + 베이스 + 드럼
const bass = ['C3', 'G2', 'A2', 'F2', 'C3', 'G2', 'F2', 'C3'].map((x) => (x + ':4 ').repeat(4).trim()).join(' ');
const SONG = { v: 1, kind: 'song', title: '모험의 시작', bpm: 140, beats: 4, sub: 4, bars: 8, loop: true, channels: [
  { name: '멜로디', wave: 'pulse', duty: 0.25, vol: 0.8, vib: { rate: 6, depth: 0.12 }, notes: 'E5:2 G5:2 C6:4 B5:2 G5:2 A5:4 G5:2 E5:2 D5:4 C5:2 D5:2 E5:4 F5:2 A5:2 C6:4 B5:2 A5:2 G5:4 E5:2 D5:2 C5:4 R:4 G5:4 E5:2 G5:2 C6:4 D6:2 C6:2 B5:4 A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 F5:2 A5:2 G5:4 E5:2 G5:2 D5:4 C5:8 R:4 G4:2 C5:2' },
  { name: '화음', wave: 'pulse', duty: 0.125, vol: 0.4, notes: 'C4+E4+G4:16 B3+D4+G4:16 A3+C4+E4:16 F3+A3+C4:16 C4+E4+G4:16 B3+D4+G4:16 F3+A3+C4:16 C4+E4+G4:16' },
  { name: '베이스', wave: 'triangle', vol: 0.9, notes: bass },
  { name: '드럼', wave: 'noise', vol: 0.55, repeat: true, notes: 'K:4 H:2 H:2 S:4 H:2 H:2' }] };
const FASTER = Object.assign({}, SONG, { bpm: 126 });
const SFX = { v: 1, kind: 'sfx', title: '점프', layers: [{ wave: 'pulse', duty: 0.25, f0: 280, f1: 760, curve: 'exp', dur: 0.16, vol: 0.8, shape: 'exp' }] };
const tag = (o) => '<taloric-sound>' + JSON.stringify(o) + '</taloric-sound>';
const sse = (parts) => parts.map((t) => 'data: ' + JSON.stringify({ t })).join('\n\n') + '\n\ndata: {"done":true}\n';

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: SHOT ? 2 : 1 });
  const errors = [], agents = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(String(e))));
  await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0, min: 0.79 }) }));
  await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
    const body = JSON.parse(route.request().postData() || '{}'); agents.push(body);
    const last = body.messages.slice(-1)[0], c = typeof last.content === 'string' ? last.content : last.content.map((x) => x.text || '').join('\n');
    const ask = c.slice(c.lastIndexOf('\n\n') + 2);
    let parts;
    if (/깨진/.test(ask)) parts = ['소리를 만들었어요. ', '<taloric-sound>{"v":1,"kind":"song","bpm":9999,"channels":[]}</taloric-sound>'];
    else if (/점프 효과음/.test(ask)) parts = ['짧게 올라가는 점프 소리예요.\n', tag(SFX)];
    else if (/박자/.test(ask)) parts = ['조금 늦췄어요. 126 BPM 으로 낮췄어요.\n', tag(FASTER)];
    else if (/배경음악/.test(ask)) { const j = tag(SONG), h = Math.floor(j.length / 2); parts = ['C 장조의 밝은 모험 곡이에요. 140 BPM 이에요.\n', j.slice(0, h), j.slice(h)]; }
    else parts = ['방향키로 움직여요.'];
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(parts) });
  });
  await ctx.addInitScript(() => { try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '0'); } catch (e) { /* 무시 */ } });
  await ctx.addInitScript(() => { window.__dl = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); return c.apply(this, arguments); }; });   // 내려받기 이름을 직접 본다(헤드리스 크롬은 한글 이름을 download 로 줄인다)
  const page = await ctx.newPage();
  const sent = (t) => page.fill('#input', t).then(() => page.click('#sendBtn'));
  const lastReq = () => { const l = agents[agents.length - 1].messages.slice(-1)[0]; return typeof l.content === 'string' ? l.content : l.content.map((x) => x.text || '').join('\n'); };
  await page.goto(base + '/');
  ok(await page.evaluate(() => !!window.TaloricChiptune && !!window.TaloricSoundUI), '소리 모듈이 실려 있음');
  ok(await page.evaluate(() => document.getElementById('soundSw').getAttribute('aria-checked')) === 'true', '설정 스위치 기본은 켜짐');

  // 1) 소리가 아닌 질문에는 소리 안내가 안 붙는다
  await sent('스틱시움 조작법 알려줘'); await page.waitForFunction(() => /방향키로 움직여요/.test(document.body.textContent), null, { timeout: 8000 });
  ok(!/소리 만들기 켜짐/.test(lastReq()), '보통 질문에는 소리 안내가 안 붙음'); ok(await page.locator('.snd-card').count() === 0, '카드 없음');

  // 2) 배경음악 부탁: 안내가 붙고, 답이 오면 카드가 뜨고 숫자 점검이 보인다
  await sent('8비트 모험 배경음악 하나 만들어줘');
  await page.waitForSelector('.snd-card .sc-line', { timeout: 10000 });
  await page.waitForFunction(() => /♩140/.test(document.querySelector('.snd-card .sc-line').textContent), null, { timeout: 10000 });
  ok(/소리 만들기 켜짐/.test(lastReq()) && /<taloric-sound>/.test(lastReq()), '소리 부탁에는 안내가 붙음');
  const card = page.locator('.snd-card').first();
  const line = await card.locator('.sc-line').innerText(); ok(/^✓ ♩140 · 8마디 · 13\.7초 · 최고 -?\d/.test(line) && /클리핑 없음/.test(line) && /이음새 이상 없음/.test(line), '숫자 점검 줄: ' + line);
  ok(await page.locator('.msg.bot .bubble').last().innerText().then((t) => !/taloric-sound|"kind"/.test(t) && /C 장조/.test(t)), '답 글에는 데이터가 안 보이고 설명만');
  ok((await card.locator('.sc-name').innerText()) === '모험의 시작' && /140 BPM · 8마디 · 파트 4개/.test(await card.locator('.sc-meta').innerText()), '제목과 정보');
  ok(await card.locator('.sc-stop').isDisabled(), '재생 전에는 정지가 비활성');
  ok(await page.evaluate(() => window.Chiptune.playing()) === false, '누르기 전에는 소리가 안 남');
  await card.locator('.sc-det summary').click(); ok((await card.locator('.sc-tab tr').count()) >= 8, '점검 숫자 표');

  // 3) 재생과 정지(사용자가 누를 때만)
  await card.locator('.sc-play').click();
  await page.waitForFunction(() => window.Chiptune.playing(), null, { timeout: 5000 });
  ok(await card.locator('.sc-stop').isEnabled(), '재생 중에는 정지가 켜짐'); ok(await card.evaluate((e) => e.classList.contains('playing')), '재생 중 표시');
  await page.waitForTimeout(500); ok(await card.locator('.sc-prog').evaluate((p) => p.value > 0), '재생 위치가 움직임');
  await card.locator('.sc-stop').click(); await page.waitForFunction(() => !window.Chiptune.playing(), null, { timeout: 3000 });
  ok(await card.locator('.sc-stop').isDisabled() && !(await card.evaluate((e) => e.classList.contains('playing'))), '정지하면 원래대로');

  // 4) 빠른 고치기: 데이터만 바뀌고 AI 요청은 안 간다. 저장된다
  const reqs = agents.length;
  await card.locator('.sc-quick button', { hasText: '더 느리게' }).click();
  await page.waitForFunction(() => /127 BPM|128 BPM/.test(document.querySelector('.snd-card .sc-meta').textContent), null, { timeout: 5000 });
  const meta = await card.locator('.sc-meta').innerText(); ok(/ · 고쳤어요/.test(meta), '고쳤다는 표시: ' + meta);
  ok(/♩12[78]/.test(await card.locator('.sc-line').innerText()), '점검 숫자도 다시 계산됨'); ok(agents.length === reqs, '빠른 고치기는 AI 를 부르지 않음');
  await card.locator('.sc-quick button', { hasText: '더 높게' }).click();
  await page.waitForFunction(() => /F#5/.test(JSON.stringify(JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].messages.slice(-1)[0].snd[0].channels[0].notes)), null, { timeout: 5000 });
  ok(await card.locator('.sc-quick button', { hasText: '처음으로' }).isEnabled(), '처음으로 단추가 켜짐');
  // 템포 슬라이더
  await card.locator('.sc-s input[aria-label="템포"]').evaluate((i) => { i.value = 100; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('taloric.v1.convos'))[0].messages.slice(-1)[0].snd[0].bpm === 100, null, { timeout: 5000 });
  ok(/100 BPM/.test(await card.locator('.sc-meta').innerText()), '슬라이더로 100 BPM');
  // 재생 중에 고쳐도 이어서 재생
  await card.locator('.sc-play').click(); await page.waitForFunction(() => window.Chiptune.playing());
  await card.locator('.sc-quick button', { hasText: '더 빠르게' }).click(); await page.waitForTimeout(400);
  ok(await page.evaluate(() => window.Chiptune.playing()), '재생 중 고치면 이어서 재생'); await card.locator('.sc-stop').click();
  await card.locator('.sc-quick button', { hasText: '처음으로' }).click();
  await page.waitForFunction(() => /140 BPM/.test(document.querySelector('.snd-card .sc-meta').textContent) && !/고쳤어요/.test(document.querySelector('.snd-card .sc-meta').textContent), null, { timeout: 5000 });
  ok(true, '처음으로');
  // 볼륨
  await card.locator('.sc-s input[aria-label="볼륨"]').evaluate((i) => { i.value = 30; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  ok(await page.evaluate(() => localStorage.getItem('taloric.v1.sound.vol')) === '0.3', '볼륨은 이 기기에 기억');
  // 받기와 복사
  const [dl] = await Promise.all([page.waitForEvent('download'), card.locator('button', { hasText: 'WAV 받기' }).click()]);
  const dlName = await page.evaluate(() => window.__dl[window.__dl.length - 1]); ok(dlName === '모험의_시작.wav', 'WAV 이름: ' + dlName);
  const wavBuf = fs.readFileSync(await dl.path()); ok(wavBuf.slice(0, 4).toString() === 'RIFF' && wavBuf.length > 100000, 'WAV 내용(' + wavBuf.length + '바이트)');
  const [dj] = await Promise.all([page.waitForEvent('download'), card.locator('button', { hasText: 'JSON 받기' }).click()]);
  ok(JSON.parse(fs.readFileSync(await dj.path(), 'utf8')).kind === 'song', 'JSON 받기');

  // 5) 다시 열어도 카드가 그대로(저장된 데이터를 다시 검사해서 그린다)
  await page.reload(); await page.click('.conv-open'); await page.waitForSelector('.snd-card .sc-line', { timeout: 10000 });
  await page.waitForFunction(() => /♩140/.test(document.querySelector('.snd-card .sc-line').textContent), null, { timeout: 10000 });
  ok(await page.locator('.snd-card').count() === 1, '다시 열어도 카드가 있음'); ok(!(await page.evaluate(() => window.Chiptune.playing())), '다시 열어도 저절로 소리가 안 남');

  // 6) 고쳐 달라는 말: 앞 데이터와 점검 숫자가 붙는다
  await sent('이 박자는 조금 빨라');
  await page.waitForFunction(() => document.querySelectorAll('.snd-card').length === 2, null, { timeout: 10000 });
  const c6 = agents[agents.length - 1].messages.map((m) => typeof m.content === 'string' ? m.content : m.content.map((x) => x.text || '').join('\n')).join('\n---\n'); ok(/\[소리 점검: ♩140/.test(c6) && /"bpm":140/.test(c6) && /소리 만들기 켜짐/.test(c6), '앞 데이터와 점검 숫자가 AI 에게 감');
  await page.waitForFunction(() => /126 BPM/.test(document.querySelectorAll('.snd-card .sc-meta')[1].textContent), null, { timeout: 5000 });
  // 카드 둘: 하나를 재생하면 다른 하나는 멈춤
  const cards = page.locator('.snd-card');
  await cards.nth(0).locator('.sc-play').click(); await page.waitForFunction(() => window.Chiptune.playing());
  await cards.nth(1).locator('.sc-play').click(); await page.waitForTimeout(300);
  ok(await cards.nth(0).locator('.sc-stop').isDisabled() && await cards.nth(1).locator('.sc-stop').isEnabled(), '한 번에 한 카드만 재생');
  // 대화를 옮기면 소리가 멈춘다
  await page.click('#newBtn'); await page.waitForFunction(() => !window.Chiptune.playing(), null, { timeout: 3000 }); ok(true, '대화를 옮기면 소리가 멈춤');

  // 7) 효과음
  await sent('점프 효과음 만들어 줘'); await page.waitForSelector('.snd-card .sc-line', { timeout: 10000 });
  const sc = page.locator('.snd-card').last(); await page.waitForFunction(() => /ms/.test(document.querySelector('.snd-card .sc-line').textContent), null, { timeout: 5000 });
  ok(/효과음/.test(await sc.locator('.sc-meta').innerText()) && await sc.locator('.sc-s').first().isHidden() && await sc.locator('.sc-loop').isHidden(), '효과음 카드에는 템포와 반복이 없음');
  await sc.locator('.sc-quick button', { hasText: '더 높게' }).click(); await page.waitForTimeout(300); ok(await sc.locator('.sc-line').innerText().then((t) => /ms/.test(t)), '효과음도 고쳐짐');
  await sc.locator('.sc-play').click(); await page.waitForFunction(() => window.Chiptune.playing() || true); await page.waitForFunction(() => !window.Chiptune.playing(), null, { timeout: 4000 }); ok(true, '효과음은 한 번 재생하고 저절로 끝남');

  // 8) 틀린 데이터: 카드 대신 이유
  await sent('깨진 데이터 배경음악 만들어줘'); await page.waitForFunction(() => /소리 카드를 만들지 못했어요/.test(document.body.textContent), null, { timeout: 10000 });
  ok(await page.locator('.snd-card').count() === 1 && /bpm/.test(await page.locator('.msg.bot .bubble').last().innerText()), '틀린 데이터는 카드가 안 생기고 이유가 보임');

  // 9) 설정에서 끄면 안내가 안 붙는다
  await page.click('#settingsBtn'); await page.locator('#settingsTabs button', { hasText: '소리 만들기' }).click(); await page.click('#soundSw');
  ok(await page.evaluate(() => document.getElementById('soundSw').getAttribute('aria-checked')) === 'false' && await page.evaluate(() => localStorage.getItem('taloric.v1.sound')) === '0', '스위치를 끔');
  await page.keyboard.press('Escape'); const n9 = agents.length; await sent('전투 배경음악 만들어줘'); for (let i = 0; i < 100 && agents.length === n9; i++) await page.waitForTimeout(100); ok(agents.length === n9 + 1, '요청이 감');
  ok(!/소리 만들기 켜짐/.test(lastReq()), '끄면 AI 에게 소리 안내를 안 붙임');

  // 10) 화면 사진(SHOT_DIR 가 있을 때만): 깨끗한 대화 하나를 심어서 컴퓨터(어두운 테마, 재생 중)와 폰(밝은 테마)으로 찍는다
  if (SHOT) {
    const conv = [{ id: 'c1', title: '모험 배경음악', updated: Date.now(), messages: [{ role: 'user', text: '8비트 모험 배경음악 하나 만들어줘', ts: 1 }, { role: 'bot', text: 'C 장조의 밝은 모험 곡이에요. 140 BPM 이에요. 들어 보고 박자가 빠르면 템포를 줄여 보세요.', ts: 2, snd: [SONG] }] }];
    for (const v of [{ f: 'player-card-desktop.png', w: 1000, h: 760, t: 'dark', play: true }, { f: 'player-card-phone.png', w: 390, h: 844, t: 'light', play: false }]) {
      const cx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 2, colorScheme: v.t });
      const pp = await cx.newPage(); pp.on('pageerror', (e) => errors.push(String(e)));
      await cx.route('https://**/*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
      await pp.addInitScript((a) => { localStorage.setItem('taloric.v1.convos', JSON.stringify(a.c)); localStorage.setItem('taloric.v1.theme', a.t); }, { c: conv, t: v.t });
      await pp.goto(base + '/'); if (v.w < 700) await pp.click('#burger');
      await pp.click('.conv-open');
      await pp.waitForFunction(() => document.querySelector('.snd-card .sc-line') && /♩140/.test(document.querySelector('.snd-card .sc-line').textContent), null, { timeout: 10000 });
      if (v.play) { await pp.click('.sc-play'); await pp.waitForTimeout(2200); }
      await pp.screenshot({ path: path.join(SHOT, v.f) });
      if (v.play) await pp.click('.sc-stop');
      await cx.close();
    }
  }

  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('chiptune-browser OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
