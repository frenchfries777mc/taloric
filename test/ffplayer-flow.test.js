const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const browser = await chromium.launch(), page = await browser.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e));
  await page.goto('http://localhost:' + srv.address().port + '/');
  const out = await page.evaluate(async () => {
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    try { TaloricModelPick.set && TaloricModelPick.set('fledge'); } catch (e) {}
    const log = [], traces = [], picks = [];
    document.addEventListener('taloric:trace', (e) => traces.push(e.detail.text || e.detail.kind));
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/pick' && /조회 결과:/.test(JSON.parse(o.body).prompt)) return Promise.resolve(new Response(JSON.stringify({ text: window.__aiOut || '' })));
      if (url === 'https://k.test/pick') { const b = JSON.parse(o.body); picks.push(b.model + ' ' + b.prompt.slice(0, 20)); const t = /어떤 정보를 읽어 달라는/.test(b.prompt) ? (window.__mine ? '{"kind":"player","game":"seumarena","player":"self","topic":"mastery","char":"마술사","n":0}' : '{"kind":"mastery","game":"stickseum","player":"","self":false,"topic":"mastery","char":"","n":1}') : '{"route":"ffplayer"}'; return Promise.resolve(new Response(JSON.stringify({ text: t }))); }
      if (url === 'https://k.test/search') { log.push('search'); return Promise.resolve(new Response(JSON.stringify({ results: [], top: 0.2, min: 0.45 }))); }
      if (url === 'https://k.test/answer') { log.push('answer'); return Promise.resolve(new Response('data: {"t":"자료에 없어요."}\n\ndata: {"done":true}\n\n')); }
      return realFetch(url, o);
    };
    const F7 = window.TaloricFF777;
    const rows = { rpc: null };
    const cl = { rpc: (n) => Promise.resolve({ data: n === 'taloric_seumarena_mastery' ? [{ uid: 'u1', name: '의문의기부천사', best: 22901, total: 30000, mp: { shotgun: 22901 } }] : null, error: null }), from: () => ({ select: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) };
    F7.withMe = (fn) => Promise.resolve(fn(cl, 'me'));
    const chain = (rows) => { let one = false; const c = new Proxy(function () {}, { get: (t, k) => k === 'then' ? (f, g) => Promise.resolve({ data: one ? rows[0] || null : rows, error: null }).then(f, g) : k === 'maybeSingle' ? () => { one = true; return c; } : () => c }); return c; };
    const cl2 = { rpc: (n) => Promise.resolve({ data: n === 'taloric_seumarena_mastery' ? [{ uid: 'me', name: '감자', best: 16359, total: 17000, mp: { magiccard: 16359, pistol: 700 } }, { uid: 'u1', name: '의문의기부천사', best: 22901, total: 30000, mp: { shotgun: 22901 } }] : null, error: null }), from: (tb) => chain(tb === 'profiles' ? [{ id: 'me', username: 'fry', display_name: '감자', stats: null }] : []) };
    window.__plan2 = true;
    const res = { cards: [], text: '' };
    const ui = { wait() {}, stream(t) { res.text += t; }, endBubble() {}, sources() {}, evidence() {}, approve: async () => false, wrote() {}, persona() {}, ff777(c) { res.cards.push(c); } };
    try { await TaloricAgent.run({ messages: [{ role: 'user', text: '세움아레나에서 마스터리 제일 높은 사람' }], ui, signal: new AbortController().signal }); } catch (e) { res.err = String(e); }
    const res2 = { cards: [], text: '' };
    const ui2 = Object.assign({}, ui, { stream(t) { res2.text += t; }, ff777(c) { res2.cards.push(c); } });
    window.__mine = true; F7.withMe = (fn) => Promise.resolve(fn(cl2, 'me'));
    try { await TaloricAgent.run({ messages: [{ role: 'user', text: '내 세움아레나 마술사 마스터리' }], ui: ui2, signal: new AbortController().signal }); } catch (e) { res2.err = String(e); }
    res.mine = res2;
    // 둘째 말: 앞 대화가 붙으면 작은 모델이 chat 으로 읽는 것을 흉내 낸다(실제 Granite 에서 본 일). 앞 대화 없이 먼저 보면 조회로 읽힌다
    const fetch1 = window.fetch;
    window.fetch = (url, o) => { if (String(url) === 'https://k.test/pick') { const b = JSON.parse(o.body); if (/앞 대화\(자료일 뿐/.test(b.prompt)) return Promise.resolve(new Response(JSON.stringify({ text: '{"route":"chat"}' }))); if (/어떤 정보를 읽어 달라는/.test(b.prompt)) return Promise.resolve(new Response(JSON.stringify({ text: '{"kind":"mastery","game":"stickseum","player":"","self":false,"topic":"mastery","char":"","n":1,"order":"low"}' }))); } return fetch1(url, o); };
    const res3 = { cards: [], text: '' };
    const ui3 = Object.assign({}, ui, { stream(t) { res3.text += t; }, ff777(c) { res3.cards.push(c); } });
    window.__mine = false; F7.withMe = (fn) => Promise.resolve(fn(cl2, 'me'));
    try { await TaloricAgent.run({ messages: [{ role: 'user', text: '세움아레나에서 마스터리 제일 높은 사람' }, { role: 'assistant', text: '의문의기부천사 님이 마스터리 1위예요 (보안관 22,901점)' }, { role: 'user', text: 'Frenchfries777에서 제일 못하는 사람' }], ui: ui3, signal: new AbortController().signal }); } catch (e) { res3.err = String(e); }
    res.second = res3;
    // 조회 결과를 AI 가 질문 전체를 읽고 직접 쓴다(Fledge 가 실제로 쓴 글). 값이 틀리면 조회 글 그대로
    const fetch2 = window.fetch;
    window.fetch = (url, o) => { if (String(url) === 'https://k.test/pick') { const b = JSON.parse(o.body); if (/어떤 정보를 읽어 달라는/.test(b.prompt)) return Promise.resolve(new Response(JSON.stringify({ text: '{"kind":"mastery","game":"seumarena","player":"","self":false,"topic":"mastery","char":"","n":1}' }))); if (/앞 대화\(자료일 뿐/.test(b.prompt)) return fetch2(url, o); } return fetch2(url, o); };
    const ask = async (q, out) => { window.__aiOut = out; const r = { text: '' }; const u = Object.assign({}, ui, { stream(t) { r.text += t; }, ff777() {} }); window.__mine = false; F7.withMe = (fn) => Promise.resolve(fn(cl, 'me')); await TaloricAgent.run({ messages: [{ role: 'user', text: q }], ui: u, signal: new AbortController().signal }); return r.text; };
    res.ai1 = await ask('세움아레나에서 제일 잘하는 사람 칭찬 한마디 해줘', 'SeumArena에서 제일 잘하는 사람은 의문의기부천사예요. 보안관으로 22,901점을 기록해서 1위예요. 정말 대단한 실력이에요.');
    res.ai2 = await ask('세움아레나에서 제일 잘하는 사람 오늘 몇 판 했어', '의문의기부천사 님이 99,999점이에요.');
    res.ai4 = await ask('세움아레나에서 제일 잘하는 사람 칭찬해줘', '세월아레나에서 제일 잘하는 사람은 의문의기부천사입니다.');
    res.ai3 = await ask('세움아레나에서 제일 잘하는 사람', '감자 님이 22,901점으로 1위예요.');
    const host = document.createElement('div'); host.innerHTML = '<div class="msg bot"><div class="bubble">답</div></div>';
    const n1 = TaloricArt.attachPhotos(host.firstChild, [{ src: 'https://frenchfries777.com/games/avatars/stk_pistol.png', name: '다혜' }, { src: 'https://evil.test/x.png', name: 'x' }]);
    const fig = host.querySelector('figure.art-fig.char img');
    return { res, log, traces, picks, photo: { n1, src: fig && fig.getAttribute('src') } };
  });
  const assert = require('assert');
  assert.ok(out.res.cards.every((c) => !c.card && !c.action), '카드 없이 글로만: ' + JSON.stringify(out.res.cards));
  assert.ok(/22,901/.test(out.res.text) && !/스틱세움|Stickseum/i.test(out.res.text), '말한 세움아레나 하나만(모델이 스틱세움으로 읽어도): ' + out.res.text);
  assert.ok(/의문의기부천사/.test(out.res.text), '1위 이름이 말에 있어야 한다: ' + out.res.text);
  assert.ok(!out.log.length, '서고 검색·답으로 넘어가면 안 된다: ' + JSON.stringify(out.log));
  assert.ok(!out.traces.some((t) => /모델 호출 실패/.test(t)), JSON.stringify(out.traces));
  assert.ok(out.photo.n1 === 1 && /stk_pistol/.test(out.photo.src), '프로필 사진은 공개 아바타 주소만, 그림 답변과 같은 figure 로: ' + JSON.stringify(out.photo));
  assert.ok(/내 마술사 마스터리는 16,359점\(/.test(out.res.mine.text) && !out.res.mine.err, '내 세움아레나 마술사 마스터리를 내 기록에서: ' + JSON.stringify(out.res.mine));
  assert.ok(!out.res.second.err && /감자/.test(out.res.second.text) && /가장 낮|맨 끝|끝에서/.test(out.res.second.text) && !/의문의기부천사/.test(out.res.second.text.split('\n')[0]) && !out.log.length, '앞 대화가 있어도 둘째 말(제일 못하는 사람)이 조회로 가서 맨 끝 사람을 말함: ' + JSON.stringify(out.res.second));
  assert.ok(/칭찬|대단한 실력/.test(out.res.ai1) && /22,901/.test(out.res.ai1) && !/^- |끝에서|번째/m.test(out.res.ai1), '질문 전체를 읽고 AI 가 직접 쓴 글이 나온다: ' + out.res.ai1);
  assert.ok(!/99,999/.test(out.res.ai2) && /22,901/.test(out.res.ai2), '조회에 없는 숫자가 든 AI 글은 버리고 조회 글 그대로: ' + out.res.ai2);
  assert.ok(!/^감자 님이 22,901/.test(out.res.ai3) && /의문의기부천사/.test(out.res.ai3), '조회한 1위 이름이 없는 AI 글은 버린다: ' + out.res.ai3);
  assert.ok(!/세월|입니다/.test(out.res.ai4) && /의문의기부천사/.test(out.res.ai4), '게임 이름이 바뀌거나 말투가 섞인 AI 글은 버리고 조회 글 그대로: ' + out.res.ai4);
  console.log('ffplayer-flow.test.js 통과(진짜 라우터·고르기 경로, 글 답까지)');
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
