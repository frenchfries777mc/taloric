'use strict';
// 실행: node test/copytail-browser.test.js   (Playwright 크롬 필요. 가짜 대화 화면에 실제 js/copytail.js 를 붙여 복사 이벤트의 클립보드 내용을 본다)
const fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const PAGE = '<!doctype html><meta charset="utf-8"><body><div id="thread">' +
  '<div class="msg user"><div class="bubble" id="u">제 질문은 이것입니다 길게 적은 질문 글자 수를 채웁니다 아주 길게</div></div>' +
  '<div class="msg bot" id="a"><div class="bubble" id="ab"><p id="p1">스틱시움은 방향키로 움직이고 스페이스바로 점프하는 게임이에요. 처음에는 쉬운 판부터 시작해요.</p><p id="p2">두 번째 문단도 충분히 길게 써서 복사할 만한 글이 되게 합니다 정말로요.</p><pre id="code"><code>const a = 1;\nconst b = 2;\nconsole.log(a + b);</code></pre></div>' +
  '<div class="sources cards"><a class="source-chip"><span class="ttl">Wikipedia 스틱</span></a></div>' +
  '<div class="evidence"><div class="ev-panel"><ol class="ev-list"><li class="ev-item"><div class="ev-head"><a class="ev-ttl">스틱시움 시작하기 › 조작</a></div></li><li class="ev-item weak"><span class="ev-ttl">약한 글</span></li></ol></div></div></div>' +
  '<div class="msg bot" id="b"><div class="bubble" id="bb"><p id="p3">자료 없이 답한 글인데 이것도 충분히 길어서 복사하면 주소 줄만 붙어야 합니다.</p></div></div></div></body>';
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setContent(PAGE);
  await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, '../js/copytail.js'), 'utf8') });
  // 선택하고 copy 이벤트를 일으켜 clipboardData 를 읽는다
  const grab = (sel, endSel) => page.evaluate(([a, b]) => {
    const r = document.createRange(), s = document.getSelection();
    if (b) { r.setStartBefore(document.querySelector(a)); r.setEndAfter(document.querySelector(b)); } else r.selectNodeContents(document.querySelector(a));
    s.removeAllRanges(); s.addRange(r);
    const dt = new DataTransfer(), ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, plain: dt.getData('text/plain'), html: dt.getData('text/html') };
  }, [sel, endSel]);

  let r = await grab('#p1');
  ok(r.prevented && r.plain.endsWith('\n\n— Taloric 서고 · 스틱시움 시작하기, Wikipedia 스틱\nhttps://taloric.frenchfries777.com'), '근거 있는 답: ' + JSON.stringify(r.plain));
  ok(r.plain.startsWith('스틱시움은 방향키로') && !r.plain.includes('약한 글'), '본문 그대로, 약한 근거 제외');
  ok(r.html.includes('href="https://taloric.frenchfries777.com"') && r.html.includes('스틱시움은'), 'html 에도 붙음');

  r = await grab('#p1', '#p2');
  ok(r.prevented && (r.plain.match(/— Taloric/g) || []).length === 1 && r.plain.includes('두 번째 문단'), '문단 둘 선택해도 꼬리는 한 번');

  r = await grab('#p3');
  ok(r.prevented && r.plain.endsWith('\n\n— Taloric\nhttps://taloric.frenchfries777.com'), '근거 없는 답은 주소만: ' + JSON.stringify(r.plain));

  r = await grab('#code');
  ok(!r.prevented && r.plain === '', '코드 블록만 선택하면 기본 복사 그대로');
  r = await grab('#p2', '#code');
  ok(!r.prevented, '코드가 섞인 선택은 기본 복사');
  r = await grab('#u');
  ok(!r.prevented, '내 말 복사는 그대로');
  r = await grab('#p1', '#p3');
  ok(!r.prevented, '두 답에 걸친 선택은 그대로');
  r = await page.evaluate(() => { const s = document.getSelection(), x = document.querySelector('#p1'); s.removeAllRanges(); const rg = document.createRange(); rg.setStart(x.firstChild, 0); rg.setEnd(x.firstChild, 8); s.addRange(rg);
    const dt = new DataTransfer(), ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }); document.dispatchEvent(ev); return ev.defaultPrevented; });
  ok(r === false, '짧게 고르면 그대로');
  ok(errors.length === 0, '페이지 오류 없음: ' + errors.join('|'));
  await browser.close();
  console.log('copytail-browser OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
