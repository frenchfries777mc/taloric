/* 답 복사 꼬리 (TaloricCopyTail)
   Taloric 의 답을 드래그해서 복사(Ctrl+C, 길게 눌러 복사)한 뒤 디스코드나 카톡에 붙이면, 본문 끝에 한두 줄이 따라 붙는다.
     — Taloric 서고 · 근거 글 제목 1~2개
     https://taloric.frenchfries777.com
   - 근거가 없는(자료 없이 답한) 답에는 사이트 주소 줄만 붙고, 근거 글을 지어내지 않는다. 제목은 답 아래 근거 보기 목록에 실제로 있는 것만 쓴다.
   - 글마다 따로 열리는 공개 주소는 만들지 않는다. 링크는 로그인 없이 열리는 사이트 주소 하나다.
   - 안 붙는 경우: 짧게 고른 글(30자 미만), 코드 블록과 표가 들어 있는 선택, 답 말풍선 밖(내 말, 계산 카드, 입력창)까지 걸친 선택. 이때는 브라우저 기본 복사 그대로다.
   - 붙는 것은 복사한 글(클립보드)에만이다. 화면과 저장된 대화는 바뀌지 않는다. 설정 스위치는 없다(config.js 의 copyTail.enabled=false 로만 끈다).
   순수 함수(pick, tail, wanted)는 Node 에서도 돈다(test/copytail.test.js). */
(function (root) {
  'use strict';
  var SITE = 'https://taloric.frenchfries777.com', MIN_CHARS = 30, MAX_TITLES = 2, MAX_TITLE = 40;

  function oneLine(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function cfgOn() { var c = root.TALORIC_CONFIG; return !(c && c.copyTail && c.copyTail.enabled === false); }

  // 근거 글 제목 고르기. 서고 근거(기준선 위) 먼저, 다음에 답 아래 출처 카드. "제목 › 소제목"은 제목만. 같은 제목은 한 번만.
  // from: { evidence: [{ title, weak }], sources: [제목] } (둘 다 화면에 이미 있는 글자)
  function pick(from) {
    var out = [], seen = {};
    function add(t) {
      var s = oneLine(String(t || '').split(' › ')[0], MAX_TITLE), k = s.toLowerCase();
      if (s.length < 2 || seen[k] || out.length >= MAX_TITLES) return;
      seen[k] = 1; out.push(s);
    }
    ((from && from.evidence) || []).forEach(function (e) { if (e && !e.weak) add(e.title); });
    ((from && from.sources) || []).forEach(add);
    return out;
  }

  // 붙일 글. 앞에 빈 줄 하나, 끝줄은 주소.
  function tail(titles) {
    var ts = (titles || []).filter(Boolean);
    return '\n\n— Taloric' + (ts.length ? ' 서고 · ' + ts.join(', ') : '') + '\n' + SITE;
  }

  // 붙일지 판단: 고른 글 길이와 코드/표 포함 여부만 본다(내용의 뜻을 따지지 않는다)
  function wanted(text, hasBlock) {
    return !hasBlock && String(text || '').replace(/\s+/g, '').length >= MIN_CHARS;
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function tailHtml(titles) {
    var ts = (titles || []).filter(Boolean);
    return '<p>— Taloric' + (ts.length ? ' 서고 · ' + ts.map(esc).join(', ') : '') + '<br><a href="' + SITE + '">' + SITE + '</a></p>';
  }

  // ---- 화면 쪽 ----
  function closest(n, sel) { while (n && n.nodeType !== 1) n = n.parentNode; return n && n.closest ? n.closest(sel) : null; }

  function onCopy(e) {
    if (!cfgOn() || !e.clipboardData) return;
    var doc = root.document, sel = root.getSelection && root.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    var range = sel.getRangeAt(0), bubble = closest(range.commonAncestorContainer, '.msg.bot > .bubble');
    if (!bubble) return;   // 답 말풍선 하나 안의 선택만
    var holder = doc.createElement('div'); holder.appendChild(range.cloneContents());
    var text = sel.toString();
    if (!wanted(text, !!holder.querySelector('pre, table') || !!closest(range.commonAncestorContainer, 'pre, table'))) return;
    var msg = bubble.parentNode, ev = [], src = [];
    Array.prototype.forEach.call(msg.querySelectorAll(':scope > .evidence .ev-list .ev-item'), function (li) {
      var t = li.querySelector('.ev-ttl'); ev.push({ title: t ? t.textContent : '', weak: li.classList.contains('weak') });
    });
    Array.prototype.forEach.call(msg.querySelectorAll(':scope > .sources .source-chip .ttl'), function (t) { src.push(t.textContent); });
    var titles = pick({ evidence: ev, sources: src });
    e.clipboardData.setData('text/plain', text.replace(/\s+$/, '') + tail(titles));
    e.clipboardData.setData('text/html', holder.innerHTML + tailHtml(titles));
    e.preventDefault();
  }

  function init() { if (root.document && root.document.addEventListener) root.document.addEventListener('copy', onCopy); }

  var api = { pick: pick, tail: tail, tailHtml: tailHtml, wanted: wanted, SITE: SITE, MIN_CHARS: MIN_CHARS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.TaloricCopyTail = api; init(); }
})(typeof window !== 'undefined' ? window : globalThis);
