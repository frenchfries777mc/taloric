'use strict';
// 실행: node test/imagegen-browser.test.js   (Playwright 크롬 필요. 서버는 가짜) 그림 만들기: 하이쿠가 영어 설명을 쓰고 서버가 그림을 주면 카드가 나오고, 이미지 저장 단추가 있고, 지운 그림은 다시 만들기 단추로 같은 설명을 다시 보낸다
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('imagegen-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.__TALORIC_OWN_LEGACY = true; }); await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
  const PIXEL = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const out = await page.evaluate(async (PIXEL) => {
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    window.TaloricAuth.token = () => Promise.resolve('tok');
    const seen = []; let mode = 'ok';
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/image') {
        seen.push(JSON.parse(o.body).prompt);
        if (mode === 'limit') return Promise.resolve(new Response(JSON.stringify({ error: 'limit', reason: 'user' }), { status: 429 }));
        return Promise.resolve(new Response(JSON.stringify({ ok: true, image: PIXEL, mime: 'image/jpeg', left: 4 }), { status: 200 }));
      }
      if (url === window.TALORIC_CONFIG.agentUrl) {
        const t = '{"ok":true,"prompt":"A cat in a space suit on the moon, clean digital illustration","caption":"우주복 고양이"}';
        return Promise.resolve(new Response('data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n', { status: 200 }));
      }
      return realFetch(url, o);
    };
    const r = {};
    const c = { messages: [{ role: 'user', text: '고양이 우주복 그림 그려 줘' }] };
    const res = await TaloricImage.run(c, '고양이 우주복 그림 그려 줘');
    r.res = res; r.seen = seen.slice();
    const node = document.createElement('div'); node.className = 'msg bot'; node.innerHTML = '<div class="bubble">그림을 그렸어요.</div>';
    document.body.appendChild(node);
    TaloricImage.attach(node, res.im);
    await new Promise((f) => setTimeout(f, 300));
    const img = node.querySelector('.gen-img'), btn = node.querySelector('.gen-btn');
    r.img = !!img && /^blob:/.test(img.src); r.btn = btn && btn.textContent; r.cap = node.querySelector('.gen-cap').textContent;
    r.dup = TaloricImage.attach(node, res.im) === null;
    // 지워진 그림: 없는 번호로 카드를 만들면 다시 만들기가 나오고, 누르면 같은 영어 설명이 서버로 간다
    const n2 = document.createElement('div'); n2.className = 'msg bot'; n2.innerHTML = '<div class="bubble">x</div>'; document.body.appendChild(n2);
    TaloricImage.attach(n2, { id: 'gzzzzzzzz', p: res.im.p, cap: '옛 그림' });
    await new Promise((f) => setTimeout(f, 300));
    const b2 = n2.querySelector('.gen-btn'); r.regenLabel = b2 && b2.textContent; r.regenShown = b2 && !b2.hidden;
    seen.length = 0; b2.click();
    await new Promise((f) => setTimeout(f, 500));
    r.regenSeen = seen.slice(); r.regenImg = !!n2.querySelector('.gen-img');
    // 한도
    mode = 'limit';
    r.limit = await TaloricImage.run(c, '또 그려 줘');
    // 앞 그림 설명이 고치기 부탁에 들어간다
    c.messages.push({ role: 'bot', text: '그림을 그렸어요.', im: res.im });
    r.prev = TaloricImage.writePrompt('더 밝게', TaloricImage.prevPrompt(c.messages)).indexOf('A cat in a space suit') > 0;
    // 라우터: 후보가 되고 하이쿠 고르기가 image 면 image
    TaloricRouter._set((cands) => (cands.indexOf('image') >= 0 ? 'image' : 'chat'));
    r.route = await TaloricRouter.route('고양이 그림 그려 줘', [{ role: 'user', text: '고양이 그림 그려 줘' }], null, { mode: 'new', conv: { messages: [] } });
    r.noroute = await TaloricRouter.route('오늘 기분 어때', [{ role: 'user', text: '오늘 기분 어때' }], null, { mode: 'new', conv: { messages: [] } });
    return r;
  }, PIXEL);
  ok(out.res.im && out.res.im.p.indexOf('A cat in a space suit') === 0 && out.res.im.cap === '우주복 고양이' && out.res.text === '그림을 그렸어요.', '그림 결과와 번호: ' + JSON.stringify(out.res));
  ok(out.seen.length === 1 && /moon/.test(out.seen[0]), '서버에는 영어 설명만 간다');
  ok(out.img && out.btn === '이미지 저장' && out.cap === '우주복 고양이' && out.dup, '카드: 그림, 저장 단추, 제목, 중복 안 붙음');
  ok(out.regenLabel === '다시 만들기' && out.regenShown && out.regenSeen.length === 1 && /moon/.test(out.regenSeen[0]) && out.regenImg, '지운 그림은 다시 만들기로 같은 설명을 다시 보냄');
  ok(/다 썼어요/.test(out.limit.text) && !out.limit.im, '한도가 차면 안내 한 줄');
  ok(out.prev, '고치기 부탁에는 앞 그림 설명이 들어감');
  ok(out.route === 'image' && out.noroute === 'chat', '그림 말만 후보: ' + out.route + '/' + out.noroute);
  ok(errors.length === 0, errors.join('|'));
  await browser.close(); srv.close();
  console.log('imagegen-browser.test.js: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
