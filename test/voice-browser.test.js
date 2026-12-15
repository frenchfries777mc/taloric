'use strict';
// 실행: node test/voice-browser.test.js   (Playwright 크롬이 있어야 한다)
// 말로 묻기: 입력이 비면 보내기 자리가 마이크, 듣는 동안 입력창에 글이 차오름, 끝나면 보내짐, 답은 읽어 줌, 글로 친 질문은 안 읽음, 지원 안 하면 예전 그대로
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const V = require('../js/voice.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// 순수 함수
ok(V.speakable('주소는 https://a.b/c 예요 **굵게**') === '주소는 링크 예요 굵게', 'speakable ' + V.speakable('주소는 https://a.b/c 예요 **굵게**'));
ok(V.speakable('가나다. '.repeat(600)).length <= V.SPEAK_MAX, '길이 자름');
ok(V.chunks('하나입니다. 둘입니다! 셋인가요? ' + '가'.repeat(400)).every((c) => c.length <= 160), '조각 길이');
ok(V.chunks('').length === 0, '빈 글');

let chromium; try { chromium = require('playwright').chromium; } catch (e) { console.log('voice-browser: Playwright 가 없어 건너뜀'); console.log('voice.test ok ' + n); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
const FAKE = () => {
  window.__spoken = [];
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  Object.defineProperty(window, 'speechSynthesis', { value: { speak(u) { window.__spoken.push(u.text); if (u.onend) setTimeout(u.onend, 20); }, cancel() {}, getVoices() { return []; }, speaking: false, pending: false }, configurable: true });
  window.__rec = null;
  window.SpeechRecognition = function () { window.__rec = this; this.started = false; };
  window.SpeechRecognition.prototype.start = function () { this.started = true; };
  window.SpeechRecognition.prototype.stop = function () { this.onend && this.onend(); };
  window.SpeechRecognition.prototype.abort = function () { this.aborted = true; };
};
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const open = async (init) => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('https://kebsbuvuutilitwlvxzv.supabase.co/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
    await page.route(/workers\.dev|frenchfries777\.com\/(?!$)/, (r) => r.abort());
    if (init) await page.addInitScript(init);
    await page.goto(url); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForSelector('#sendBtn');
    return page;
  };
  // 1) 지원하는 브라우저
  let page = await open(FAKE);
  const cls = () => page.$eval('#sendBtn', (e) => e.className);
  const dis = () => page.$eval('#sendBtn', (e) => e.disabled);
  ok(/\bmic\b/.test(await cls()) && !(await dis()), '입력이 비면 마이크');
  const box = await page.$eval('#sendBtn', (e) => { const b = e.getBoundingClientRect(); return [b.width, b.height]; });
  ok(box[0] === 40 && box[1] === 40, '단추 크기 그대로 ' + box);
  await page.fill('#input', '안녕');
  ok(!/\bmic\b/.test(await cls()) && !(await dis()), '글이 있으면 보내기');
  await page.fill('#input', '');
  ok(/\bmic\b/.test(await cls()), '지우면 다시 마이크');
  await page.click('#sendBtn');
  ok(await page.evaluate(() => window.__rec && window.__rec.started && window.__rec.lang === 'ko-KR'), '듣기 시작, 한국어');
  ok(/\bstop\b/.test(await cls()) && /\blistening\b/.test(await cls()), '듣는 중에는 멈춤 모양');
  ok((await page.getAttribute('#input', 'placeholder')) === '듣고 있어요…', '듣는 중 안내');
  await page.evaluate(() => { const r = window.__rec; r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: '오늘 날씨 어때' }], { isFinal: false })] }); });
  ok((await page.inputValue('#input')) === '오늘 날씨 어때', '말하는 중 글이 차오름');
  await page.evaluate(() => { const r = window.__rec; r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: '오늘 날씨 어때' }], { isFinal: true })] }); r.onend(); });
  await page.waitForFunction(() => document.querySelector('.msg.user .bubble') && document.querySelector('.msg.user .bubble').textContent === '오늘 날씨 어때');
  ok(true, '말이 끝나면 보내짐');
  ok((await page.getAttribute('#input', 'placeholder')) !== '듣고 있어요…', '안내 원래대로');
  // 답이 달리면 읽어 준다(네트워크를 막아 둬서 앱이 만드는 '연결이 끊겼어요' 답이 실제 답 자리에 달린다)
  await page.waitForFunction(() => window.__spoken.length > 0, null, { timeout: 8000 });
  const sp = await page.evaluate(() => window.__spoken.join(' ')); ok(sp.includes('인터넷 연결이 끊겼어요'), '답을 읽어 줌: ' + sp);
  await page.waitForFunction(() => !/\bstop\b/.test(document.getElementById('sendBtn').className));
  ok(/\bmic\b/.test(await cls()), '읽기 끝나면 마이크로 돌아옴');
  // 2) 글로 친 질문은 읽지 않는다
  await page.evaluate(() => { window.__spoken.length = 0; });
  await page.fill('#input', '글로 묻기'); await page.press('#input', 'Enter');
  await page.evaluate(() => { const t = document.getElementById('thread'); const m = document.createElement('div'); m.className = 'msg bot'; m.innerHTML = '<div class="bubble">글로 답해요.</div>'; t.appendChild(m); });
  await page.waitForTimeout(2200);
  ok((await page.evaluate(() => window.__spoken.length)) === 0, '글로 친 질문은 안 읽음');
  // 3) 마이크가 거절되면
  await page.evaluate(() => { window.__rec = null; });
  await page.click('#sendBtn');
  await page.evaluate(() => window.__rec.onerror({ error: 'not-allowed' }));
  ok((await page.getAttribute('#input', 'placeholder')) === '마이크를 쓸 수 없어요', '거절 안내');
  ok(/\bmic\b/.test(await cls()) && !/\bstop\b/.test(await cls()), '거절 뒤 마이크로');
  await page.close();
  // 4) 지원하지 않는 브라우저는 예전 그대로
  page = await open(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
  ok(!/\bmic\b/.test(await page.$eval('#sendBtn', (e) => e.className)) && (await page.$eval('#sendBtn', (e) => e.disabled)), '지원 안 하면 보내기 비활성 그대로');
  ok(errors.length === 0, errors.join('\n'));
  await browser.close(); srv.close();
  console.log('voice-browser.test.js ok ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
