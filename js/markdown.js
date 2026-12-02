/* 답변의 마크다운을 화면에 그린다. innerHTML 은 쓰지 않고 DOM 노드만 만들어서(글자는 전부 textNode) HTML 이 섞여도 실행되지 않는다.
   지원: 문단, # 제목, **굵게**, *기울임*, `코드`, ``` 코드 블록, - / 1. 목록, > 인용, --- 줄, [글](https 주소).
   링크는 https:// 주소만 살린다(javascript: 등은 글자로만 남긴다). 모르는 문법은 그냥 글자로 둔다. */
(function (root) {
  'use strict';
  var DOC = function () { return root.document; };

  // 없는 주소는 링크로 안 만든다: frenchfries.com("777" 빠진 오타, AI 가 지어낸 주소)과 사이트에 없는 /ai/ 아래 경로
  var FAKE_HOST = /^https:\/\/(www\.)?(frenchfries\.com|frenchfries777\.com\/ai\/)/i;
  function safeHref(u) { return /^https:\/\/[^\s<>"']+$/i.test(String(u || '')) && !FAKE_HOST.test(String(u)) ? (root.TaloricHost ? root.TaloricHost.map(u) : String(u)) : ''; }

  function mk(tag, text) { var e = DOC().createElement(tag); if (text != null) e.textContent = text; return e; }

  // 한 줄 안의 서식. 코드(`…`)를 먼저 떼어 두고 그 안은 건드리지 않는다.
  function inline(parent, s, depth) {
    s = String(s);
    var re = /`([^`\n]+)`|\[([^\]\n]{1,200})\]\(([^()\s]{1,500})\)|\*\*([^*\n]+?)\*\*|(^|[\s(])\*([^*\s][^*\n]*?)\*(?=$|[\s).,!?:;])|(https:\/\/[^\s<>"'`)\]]+)/g;
    var last = 0, m;
    while ((m = re.exec(s))) {
      var start = m.index + (m[5] != null ? m[5].length : 0);   // 기울임 앞의 공백/괄호는 글자로 남긴다
      if (start > last) parent.appendChild(DOC().createTextNode(s.slice(last, start)));
      if (m[1] != null) parent.appendChild(mk('code', m[1]));
      else if (m[2] != null) {
        var h = safeHref(m[3]);
        if (h) { var a = mk('a'); a.href = h; a.target = '_blank'; a.rel = 'noopener noreferrer'; inline(a, m[2], 9); parent.appendChild(a); }
        else parent.appendChild(DOC().createTextNode(m[0]));
      } else if (m[4] != null) { var b = mk('strong'); if (depth < 3) inline(b, m[4], depth + 1); else b.textContent = m[4]; parent.appendChild(b); }
      else if (m[6] != null) { var i = mk('em'); if (depth < 3) inline(i, m[6], depth + 1); else i.textContent = m[6]; parent.appendChild(i); }
      else if (m[7] != null) {
        var url = m[7].replace(/[.,!?:;]+$/, ''), tail = m[7].slice(url.length);
        if (!safeHref(url)) parent.appendChild(DOC().createTextNode(url));
        else { var al = mk('a', url); al.href = safeHref(url); al.target = '_blank'; al.rel = 'noopener noreferrer'; parent.appendChild(al); }
        if (tail) parent.appendChild(DOC().createTextNode(tail));
      }
      last = m.index + m[0].length;
    }
    if (last < s.length) parent.appendChild(DOC().createTextNode(s.slice(last)));
  }

  var UL = /^\s{0,3}[-*+•]\s+(.*)$/, OL = /^\s{0,3}(\d{1,3})[.)]\s+(.*)$/, HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/, QUOTE = /^\s{0,3}>\s?(.*)$/, HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/, FENCE = /^\s{0,3}(```|~~~)\s*([\w+-]*)\s*$/;

  function block(parent, lines) {
    var i = 0, n = lines.length;
    while (i < n) {
      var ln = lines[i], m;
      if (!ln.trim()) { i++; continue; }
      if ((m = FENCE.exec(ln))) {                       // 코드 블록: 닫는 줄이 없으면 끝까지(스트리밍 중에도 깨지지 않게)
        var buf = []; i++;
        while (i < n && !new RegExp('^\\s{0,3}' + m[1]).test(lines[i])) buf.push(lines[i++]);
        i++;
        var pre = mk('pre'), code = mk('code', buf.join('\n')); pre.appendChild(code); parent.appendChild(pre);
        continue;
      }
      if (HR.test(ln)) { parent.appendChild(mk('hr')); i++; continue; }
      if ((m = HEAD.exec(ln))) { var hd = mk('div'); hd.className = 'md-h md-h' + Math.min(m[1].length, 3); inline(hd, m[2], 0); parent.appendChild(hd); i++; continue; }
      if (QUOTE.test(ln)) {
        var q = []; while (i < n && QUOTE.test(lines[i])) q.push(QUOTE.exec(lines[i++])[1]);
        var bq = mk('blockquote'); block(bq, q); parent.appendChild(bq); continue;
      }
      if (UL.test(ln) || OL.test(ln)) {
        var ordered = !UL.test(ln), list = mk(ordered ? 'ol' : 'ul'), li = null;
        if (ordered) { var st = parseInt(OL.exec(ln)[1], 10); if (st > 1) list.start = st; }
        while (i < n) {
          var cur = lines[i], u = UL.exec(cur), o = OL.exec(cur);
          if (ordered ? o : u) { li = mk('li'); inline(li, ordered ? o[2] : u[1], 0); list.appendChild(li); i++; }
          else if (li && /^\s{2,}\S/.test(cur) && !UL.test(cur) && !OL.test(cur)) { li.appendChild(mk('br')); inline(li, cur.trim(), 0); i++; }   // 목록 항목 아래 이어지는 줄
          else break;
        }
        parent.appendChild(list); continue;
      }
      var para = [];                                     // 문단: 빈 줄이나 다른 블록이 나올 때까지(줄바꿈은 살린다)
      while (i < n && lines[i].trim() && !FENCE.test(lines[i]) && !HEAD.test(lines[i]) && !HR.test(lines[i]) && !QUOTE.test(lines[i]) && !UL.test(lines[i]) && !OL.test(lines[i])) para.push(lines[i++]);
      if (!para.length) { para.push(lines[i++]); }
      var p = mk('p');
      para.forEach(function (t, k) { if (k) p.appendChild(mk('br')); inline(p, t, 0); });
      parent.appendChild(p);
    }
  }

  // container 안을 비우고 text 를 그린다.
  function render(container, text) {
    container.textContent = '';
    block(container, String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n'));
    container.classList.add('md');
    return container;
  }

  var api = { render: render, safeHref: safeHref };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricMarkdown = api;
})(typeof window !== 'undefined' ? window : globalThis);
