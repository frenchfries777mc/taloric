'use strict';
// 실행: node test/refine-browser.test.js   (Playwright 크롬 필요. 서버는 가짜. 약한 검색 → 다른 표기로 다시 찾기 → 맞는 자료만 골라 답에 보내기)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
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
  await page.goto('http://localhost:' + srv.address().port + '/'); await page.evaluate(() => { window.TaloricFFPlayer = null; if (window.TaloricRouter) TaloricRouter._legacy(); });   // 플레이어 조회 후보(게임 이름 말)는 이 시험의 길이 아니다
  const out = await page.evaluate(async () => {
    window.TALORIC_CONFIG.knowledgeUrl = 'https://k.test';
    const doc = (t, s) => ({ id: t, title: t, heading: '', url: 'https://frenchfries777.com/wiki/#' + t, category: '게임', text: t + ' 설명 글이에요.', score: s });
    let searches = [], picks = [], webreads = [], webChoose = [], webAsk = [], webGate = [], answer = null, mode = 'good', lastLong = false;
    const sse = (s) => new Response(s, { status: 200 });
    const realFetch = window.fetch;
    window.fetch = (url, o) => {
      url = String(url);
      if (url === 'https://k.test/search') {
        const q = JSON.parse(o.body).q; searches.push(q);
        if (/지금 버전에서 새로 추가된 것$/.test(q)) return Promise.resolve(new Response(JSON.stringify({ results: [doc('지금 버전 새 캐릭터', 0.9), doc('옛 기록', 0.85), doc('변천사', 0.84), doc('다른 글', 0.8)], top: 0.9, min: 0.79 })));
        if (q === 'Harald' && mode !== 'nohit' && mode !== 'reject' && mode !== 'webjunk' && mode !== 'site' && mode !== 'chat' && mode !== 'blank' && mode !== 'gatefail') return Promise.resolve(new Response(JSON.stringify({ results: [doc('하랄드', 0.91), doc('하랄드 스킬', 0.88), doc('스틱세움 시작', 0.84), doc('광고', 0.8)], top: 0.91, min: 0.79 })));
        return Promise.resolve(new Response(JSON.stringify({ results: q === 'Harald' ? [] : [doc('스틱세움 시작', 0.8)], top: 0.8, min: 0.79 })));
      }
      if (url === 'https://k.test/pick') {
        const pb = JSON.parse(o.body), p = pb.prompt; picks.push(p); lastLong = pb.long === true;
        if (p === '긴 글 하나') return Promise.resolve(new Response(JSON.stringify({ text: '고른 모델 답' })));
        if (p.indexOf('가장 최근에 나온·새로 추가된') >= 0) return Promise.resolve(new Response(JSON.stringify({ text: mode === 'fresh' ? '{"fresh":true,"q":"스틱세움 신캐"}' : '{"fresh":false}' })));
        if (p.indexOf('인터넷 검색 결과예요') >= 0) { webChoose.push(p); return Promise.resolve(new Response(JSON.stringify({ text: mode === 'webjunk' ? '0' : '1' }))); }
        if (p.indexOf('인터넷에서 찾아볼 사실') >= 0) { webGate.push(p); return Promise.resolve(new Response(JSON.stringify({ text: mode === 'chat' ? 'chat' : mode === 'gatefail' ? '' : 'search' }))); }
        if (p.indexOf('인터넷 검색창에 넣을') >= 0) { webAsk.push(p); return Promise.resolve(new Response(JSON.stringify({ text: mode === 'site' ? 'SITE' : mode === 'blank' ? '' : '하랄드 스틱세움' }))); }
        const t = p.indexOf('다른 표기') >= 0 ? '{"q":["Harald"]}' : p.indexOf('번호만 고르세요') >= 0 ? (mode === 'nopick' ? 'ㅇㅇ' : mode === 'reject' || mode === 'webjunk' || mode === 'site' || mode === 'chat' || mode === 'blank' || mode === 'gatefail' ? '0' : '1,2') : 'yes';
        return Promise.resolve(new Response(JSON.stringify({ text: t })));
      }
      if (url === 'https://k.test/webread') { webreads.push(JSON.parse(o.body)); return Promise.resolve(new Response(JSON.stringify({ status: 'ok', results: [{ title: '웹 글', url: 'https://news.example.com/h', text: '하랄드 소식', mode: 'search' }], notes: [] }))); }
      if (url === 'https://k.test/answer') { answer = JSON.parse(o.body); return Promise.resolve(sse('data: {"t":"하랄드는 캐릭터예요."}\n\ndata: {"done":true,"stop":"end_turn"}\n\n')); }
      return realFetch(url, o);
    };
    const own = async () => { const t = await TaloricAgent.complete('긴 글 하나'); return { t, long: picks[picks.length - 1] }; };
    const run = async (m) => {
      mode = m; searches = []; picks = []; webreads = []; webChoose = []; webAsk = []; webGate = []; answer = null; const ev = [];
      const ui = { wait() {}, stream() {}, endBubble() {}, sources() {}, evidence: (f) => ev.push(f), approve: async () => false, wrote() {}, persona() {} };
      const res = await TaloricAgent.run({ messages: [{ role: 'user', text: '스틱세움 하랄드 알려줘' }], ui, signal: new AbortController().signal });
      return { searches: searches.slice(), webreads: webreads.slice(), webChoose: webChoose.length, webAsk: webAsk.length, webGate: webGate.length, webq: webreads[0] && webreads[0].q, picks: picks.length, answer: answer && answer.results.map((r) => r.title), text: res.text, ev: ev[0] && ev[0].results.map((r) => r.title) };
    };
    const good = await run('good'), nopick = await run('nopick'), nohit = await run('nohit'), fresh = await run('fresh'), reject = await run('reject'), webjunk = await run('webjunk'), site = await run('site'), chat = await run('chat'), blank = await run('blank'), gatefail = await run('gatefail'), o2 = await own();
    return { good, nopick, nohit, fresh, reject, webjunk, site, chat, blank, gatefail, own: o2.t, ownLong: lastLong };
  });
  const g = out.good;
  ok(g.searches[0] === '스틱세움 하랄드 알려줘' && g.searches.indexOf('Harald') > 0, '약하면 다른 표기로도 찾음: ' + JSON.stringify(g.searches));
  ok(JSON.stringify(g.answer) === '["하랄드","하랄드 스킬"]', '고른 자료만 답에 보냄: ' + JSON.stringify(g.answer));
  ok(JSON.stringify(g.ev) === '["하랄드","하랄드 스킬"]', '근거 보기도 같은 자료');
  ok(JSON.stringify(out.nopick.answer) === '["하랄드","하랄드 스킬","스틱세움 시작"]', '모델이 번호를 못 말하면 점수 높은 앞 3개: ' + JSON.stringify(out.nopick.answer));
  ok(out.nohit.searches.length >= 2 && out.nohit.answer && out.nohit.answer.length === 1, '다른 표기로도 못 찾으면 있는 그대로');
  ok(out.fresh.searches.some((q) => /^스틱세움 신캐 지금 버전에서 새로 추가된 것$/.test(q)) && JSON.stringify(out.fresh.answer) === '["최신 기준","지금 버전 새 캐릭터","옛 기록","변천사"]' && JSON.stringify(out.fresh.ev) === '["지금 버전 새 캐릭터","옛 기록","변천사"]', '새것을 묻는 말은 지금 버전 말로 다시 찾아 앞 3개를 보냄: ' + JSON.stringify(out.fresh));
  ok(!out.good.searches.some((q) => /지금 버전에서 새로 추가된 것$/.test(q)), '새것을 묻는 게 아니면 평소처럼');
  ok(out.good.webreads.length === 0 && out.nohit.webreads.length === 0, '맞는 자료가 있으면 웹에 안 감');
  ok(out.reject.webreads.length === 1 && out.reject.answer && out.reject.answer.indexOf('웹 글') >= 0, '자료가 한 개뿐이고 약한데 안 맞다고 하면 웹 검색으로 넘어감: ' + JSON.stringify(out.reject));
  ok(out.reject.webChoose === 1 && out.reject.webq === '하랄드 스틱세움', '웹 글이 질문에 맞는지 모델이 보고, 검색어는 모델이 쓴 것: ' + JSON.stringify(out.reject));
  ok(out.webjunk.webreads.length === 1 && out.webjunk.answer && out.webjunk.answer.indexOf('웹 글') < 0 && out.webjunk.ev.indexOf('웹 글') < 0, '웹 글이 하나도 안 맞으면 카드로도 답에도 안 붙임: ' + JSON.stringify(out.webjunk));
  ok(out.site.webAsk === 1 && out.site.webreads.length === 0 && out.site.webChoose === 0, '사이트 사용자·플레이어 질문(모델이 SITE)은 웹 검색을 안 함: ' + JSON.stringify(out.site));
  ok(out.chat.webGate === 1 && out.chat.webAsk === 0 && out.chat.webreads.length === 0 && out.chat.webChoose === 0, '잡담·앞 대화에 이어지는 말(모델이 chat)은 웹 검색을 안 함: ' + JSON.stringify(out.chat));
  ok(out.gatefail.webGate === 1 && out.gatefail.webAsk === 0 && out.gatefail.webreads.length === 0, '잡담인지 판단을 못 읽으면 웹에 안 물음: ' + JSON.stringify(out.gatefail));
  ok(out.reject.webGate === 1 && out.reject.webreads.length === 1, '찾아볼 사실이면(search) 웹으로 감');
  ok(out.blank.webAsk === 1 && out.blank.webreads.length === 0, '검색어를 못 받으면(모델 실패) 서고에서 못 찾았다고 아무 말이나 웹에 안 묻음: ' + JSON.stringify(out.blank));
  ok(out.own === '고른 모델 답' && out.ownLong === true, '보조 작업(complete)은 고른 모델 /pick 에 긴 글로 감(Haiku 아님): ' + out.own);
  ok(!errors.length, errors.join('\n'));
  await browser.close(); srv.close(); console.log('refine-browser: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
