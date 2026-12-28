// 실제 채팅 화면(사이트)에 질문을 넣고 답과 거친 길(요청 종류)을 기록한다. 사용: node live.js <시나리오.json> [주소] [출력.json]
// 시나리오: [{ id, cat, persona?, turns: ["질문",...], must?: [정규식 문자열|null,...], mustNot?: [...] }]  (turn 마다 must/mustNot 은 배열의 같은 자리)
'use strict';
const fs = require('fs');
const { chromium } = require('playwright');
const file = process.argv[2], base = process.argv[3] || 'https://taloric.frenchfries777.com/', out = process.argv[4] || 'stress-out.json';
const sc = JSON.parse(fs.readFileSync(file, 'utf8'));
const CJK = /[぀-ヿ㐀-䶿一-鿿]/;
const ERRS = /서버가 아직|바빠요|다 썼어요|너무 많아요|꺼져 있어요|연결이 끊|멈췄어요|지금 쓸 수 없어요|가득 찼어요|AI가 이 요청에는 답하지/;
function kind(url, body) {
  let u = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  if (/workers\.dev/.test(url) && /^https:\/\/ff-ai/.test(url)) {
    if (/기능 중 어느 것/.test(body)) return 'route';
    if (/yes 나 no 한 단어로만/.test(body)) return 'decide';
    if (/\[번역 전용\]/.test(body)) return 'translate';
    if (/\[교정 전용\]/.test(body)) return 'repair';
    if (/"task":"agent.step"/.test(body)) return 'haiku';
    return 'ff-ai:' + (body.match(/"task":"([^"]+)"/) || [])[1];
  }
  if (/taloric-knowledge/.test(url)) {
    if (u === '/pick') {   // 고르기 한 번(/pick)은 글 내용으로 어느 단계인지 나눈다(질문 하나에 AI 를 몇 번 부르는지 세는 용도)
      if (/기능 중 어느 것/.test(body)) return 'pick:route';
      if (/자료를 찾아봐야 하는지/.test(body)) return 'pick:judge';
      if (/가장 최근에 나온/.test(body)) return 'pick:fresh';
      if (/다른 표기로도/.test(body)) return 'pick:alt';
      if (/직접 답이 되는 자료의 번호/.test(body)) return 'pick:choose';
      return 'pick:other';
    }
    return 'kb' + u;
  }
  return null;
}
(async () => {
  const b = await chromium.launch(), results = [];
  for (const s of sc) {
    const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, locale: 'ko-KR' });
    if (s.persona) await ctx.addInitScript((p) => { try { localStorage.setItem('taloric.persona', p); } catch (e) { } }, s.persona);
    const p = await ctx.newPage(); let reqs = [];
    let info = [];
    p.on('request', (r) => { if (r.method() !== 'POST') return; const k = kind(r.url(), r.postData() || ''); if (k) reqs.push(k); if (k === 'kb/answer') { try { const j = JSON.parse(r.postData()); info.push('ANS[' + (j.results || []).map((x) => x.title + (x.heading ? '#' + x.heading : '')).join(' / ').slice(0, 160) + ' prev=' + (j.prev ? j.prev.length : 0) + ']'); } catch (e) { } } });
    p.on('response', (r) => { if (r.request().method() === 'POST' && /\/search$/.test(r.url())) r.json().then((j) => info.push('SRCH[top=' + j.top + ' min=' + j.min + ' ' + (j.results || []).slice(0, 3).map((x) => x.title).join(' / ').slice(0, 120) + ']')).catch(() => { }); });
    const res = { id: s.id, cat: s.cat, persona: s.persona || 'lunes', turns: [] };
    try {
      await p.goto(base, { waitUntil: 'domcontentloaded', timeout: 45000 }); await p.waitForSelector('#input', { timeout: 20000 }); await p.waitForTimeout(1200);
      for (let i = 0; i < s.turns.length; i++) {
        const q = s.turns[i]; reqs = []; info = [];
        const before = await p.locator('.msg.bot').count();
        await p.fill('#input', q); await p.keyboard.press('Enter');
        let ans = '', t0 = Date.now(), last = '', stable = 0;
        while (Date.now() - t0 < 100000) {
          await p.waitForTimeout(1000);
          const st = await p.evaluate((n) => { const m = [...document.querySelectorAll('.msg.bot')]; const x = m[m.length - 1]; if (!x || m.length <= n) return { t: '', busy: true }; return { t: x.innerText || '', busy: x.classList.contains('typing') || x.classList.contains('live') }; }, before);
          if (!st.busy && st.t && st.t === last) { stable++; if (stable >= 2) { ans = st.t; break; } } else stable = 0;
          last = st.t; ans = st.t;
        }
        const ms = Date.now() - t0;
        const flags = [];
        if (!ans.trim()) flags.push('EMPTY');
        if (ERRS.test(ans)) flags.push('ERRTEXT');
        if (/로그인해 주세요|로그인하면|연결해 주세요|로그인 후/.test(ans) && !s.login) flags.push('LOGINMSG');
        if (CJK.test(ans) && /[가-힣]/.test(ans) && !/[぀-ヿ]/.test(q) && !CJK.test(q)) flags.push('CJK');
        const m = (s.must || [])[i], mn = (s.mustNot || [])[i];
        if (m && !new RegExp(m).test(ans)) flags.push('MUST:' + m);
        if (mn && new RegExp(mn).test(ans)) flags.push('MUSTNOT:' + mn);
        const pr = s.persona || 'lunes', body = ans.replace(/\n덤으로 아재개그[\s\S]*$/, '');
        if (pr === 'domingo') { if (/[가-힣](요|니다|세요)[.!?~\s]*($|\n)/.test(body.replace(/[.!?~]+/g, '\n')) ) flags.push('DOMINGO-존댓말'); if (/도와드|감사합|좋은 질문|도움이 되|궁금하|걱정|응원/.test(body)) flags.push('DOMINGO-다정'); }
        if (pr === 'martes' && /[가-힣](습니다|세요)[.!?~\s]*$/.test(body.trim())) flags.push('MARTES-존댓말');
        if (pr === 'jueves' && !/허허|다네|하게나|게나|인가\?|겠나\?/.test(ans)) flags.push('JUEVES-말투없음');
        if (pr === 'sabado' && !/!/.test(ans)) flags.push('SABADO-느낌표없음');
        if (pr === 'miercoles' && !/소[.!?\s]|오[.!?\s]|소$|오$/.test(ans)) flags.push('POET-끝맺음없음');
        res.turns.push({ q, ans, ms, route: reqs.slice(), info: info.slice(), flags });
        console.log('T', s.id, '|', q, '|', reqs.join('>'), '|', flags.join(',') || 'ok', '|', ans.replace(/\s+/g, ' ').slice(0, 300), '|', info.join(' '));
      }
    } catch (e) { res.error = String(e).slice(0, 200); console.log('ERR', s.id, res.error); }
    results.push(res); await ctx.close();
  }
  fs.writeFileSync(out, JSON.stringify(results, null, 1)); await b.close();
  const n = results.reduce((a, r) => a + r.turns.length, 0), f = results.reduce((a, r) => a + r.turns.filter((t) => t.flags.length).length, 0);
  console.log('DONE turns', n, 'flagged', f);
})();
