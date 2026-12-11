'use strict';
// 실행: node test/browse-browser.test.js   (Playwright 크롬 필요. 서버와 확장은 가짜) 내 크롬 탭 조작: 라우터 후보·안내, 말 하나가 카드로 이어져 한 단계씩 돌고 결과를 보여 주는 흐름
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('browse-browser: Playwright 가 없어 건너뜀'); process.exit(0); }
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
  await page.goto('http://localhost:' + srv.address().port + '/');
  const out = await page.evaluate(async () => {
    const r = {}, ops = [];
    // 가짜 확장(다리): 같은 주소의 postMessage 로 오는 부탁에 답한다
    let extOn = false;
    window.addEventListener('message', (e) => {
      const d = e.data; if (e.source !== window || !d || d.taloricExt !== 1 || d.dir !== 'req' || !extOn) return;
      ops.push(d.op);
      const res = (o) => window.postMessage(Object.assign({ taloricExt: 1, dir: 'res', id: d.id }, o), location.origin);
      if (d.op === 'ping') res({ ok: true, v: '1.0.0', hosts: [] });
      else if (d.op === 'begin') res({ ok: true, sid: 'S' });
      else if (d.op === 'snap') res({ ok: true, snap: { sn: 1, url: 'https://shop.test/', title: '가게', y: 0, h: 900, vh: 800, text: '가게', els: [{ n: 0, k: 'button', t: '담기' }] } });
      else if (d.op === 'act') res({ ok: true });
      else res({ ok: true });
    });
    // 1. 확장이 안 보이면 후보가 아니고, 말하면 안내 한 줄
    TaloricBrowse._ready(false);
    r.candOff = TaloricRouter.candidates('https://shop.test 들어가서 담기 눌러 줘', { messages: [] }).indexOf('webact') >= 0;
    r.noteOff = /Taloric 손/.test(TaloricRouter.note());
    TaloricRouter._set(() => 'webact');
    const texts = [], infos = [];
    const ui = { wait() {}, stream: (t) => texts.push(t), endBubble() {}, sources() {}, evidence() {}, approve: async () => false, wrote() {}, persona() {}, webact: (i) => infos.push(i) };
    const run = async (t) => { texts.length = 0; infos.length = 0; TaloricRouter._forget(); const res = await TaloricAgent.run({ messages: [{ role: 'user', text: t }], ui, signal: new AbortController().signal }); return { text: res.text, info: infos[0] || null }; };
    r.off = { text: (await TaloricBrowse.answer('https://shop.test 들어가서 담기 눌러 줘', null, [])).lead };   // 후보일 때 확장이 사라졌다면 안내 한 줄
    // 2. 확장이 있으면 후보가 되고 안내 목록에도 나온다
    extOn = true; TaloricBrowse._ready(true);
    r.candOn = TaloricRouter.candidates('https://shop.test 들어가서 담기 눌러 줘', { messages: [] }).indexOf('webact') >= 0;
    r.candPlain = TaloricRouter.candidates('오늘 뭐 먹지', { messages: [] }).indexOf('webact') >= 0;
    r.noteOn = /Taloric 손/.test(TaloricRouter.note());
    r.on = await run('https://shop.test 들어가서 담기 눌러 줘');
    // 3. 라우터가 chat 이면 이 기능을 거치지 않는다
    TaloricRouter._set(() => 'chat');
    const realFetch = window.fetch; window.fetch = (u, o) => (String(u) === window.TALORIC_CONFIG.agentUrl ? Promise.resolve(new Response('data: {"t":"평소 답"}\n\ndata: {"done":true}\n', { status: 200 })) : realFetch(u, o));
    r.chat = await run('https://shop.test 들어가서 담기 눌러 줘');
    // 4. 카드: 계획 → 시작 → 한 단계 → 끝. AI 는 가짜
    const script = ['{"url":"https://shop.test/","goal":"담기 누르기"}', '{"do":"click","n":0,"say":"담기 누르기"}', '{"do":"done","text":"담았어요"}'];
    TaloricAgent.completeLong = async () => script.shift();
    const node = document.createElement('div'); node.innerHTML = '<div class="bubble">시작할게요</div>'; document.body.appendChild(node);
    ops.length = 0;
    const b = TaloricBrowse.attach(node, r.on.info.card);
    r.cardBefore = !!node.querySelector(':scope > .wa-card') && !!node.querySelector('.wa-card button');
    r.dup = TaloricBrowse.attach(node, r.on.info.card) === null;
    for (let i = 0; i < 60 && node.querySelector('.wa-card button'); i++) await new Promise((x) => setTimeout(x, 50));
    r.cardText = node.querySelector('.wa-card').textContent; r.ops = ops.join(); r.btn = !!node.querySelector('.wa-card button');
    return r;
  });
  ok(!out.candOff && !out.noteOff, '확장이 안 보이면 후보도 안내도 없다');
  ok(/확장이 안 보여요/.test(out.off.text), '확장이 없으면 안내 한 줄: ' + out.off.text);
  ok(out.candOn && !out.candPlain && out.noteOn, '확장이 있으면 사이트를 움직이라는 말만 후보, 안내 목록에도 나온다');
  ok(/해 볼게요/.test(out.on.text) && out.on.info && out.on.info.card && out.on.info.card.type === 'webact' && /담기 눌러/.test(out.on.info.card.goal), '라우터가 고르면 카드를 만든다: ' + JSON.stringify(out.on));
  ok(out.chat.text === '평소 답' && !out.chat.info, 'chat 이면 평소 답');
  ok(out.cardBefore && out.dup, '카드가 붙고 중복으로는 안 붙는다');
  ok(/담기 누르기/.test(out.cardText) && /담았어요/.test(out.cardText) && !out.btn, '단계 기록과 결과가 보이고 끝나면 중단 단추가 사라진다: ' + out.cardText);
  ok(out.ops === 'ping,begin,snap,act,snap,end', '확장에 보낸 순서: ' + out.ops);
  ok(errors.length === 0, errors.join('|'));
  await browser.close(); srv.close();
  console.log('browse-browser.test.js: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
