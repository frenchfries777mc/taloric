/* 답변의 마크다운을 화면에 그린다. innerHTML 은 쓰지 않고 DOM 노드만 만들어서(글자는 전부 textNode) HTML 이 섞여도 실행되지 않는다.
   지원: 문단, # 제목, **굵게**, *기울임*, `코드`, ``` 코드 블록, - / 1. 목록, > 인용, --- 줄, [글](https 주소), | 표 |(숫자 열은 칸 안 막대, 머리글을 누르면 정렬).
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

  // ── 표: | 머리 | 머리 | 줄 아래에 |---|---| 줄이 있어야 표로 본다(없으면 그냥 글자). 닫는 | 가 없는 줄도 받는다.
  var SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
  function splitRow(ln) {
    var t = ln.trim().replace(/^\|/, ''), cells = [], cur = '', code = false, k, c;
    for (k = 0; k < t.length; k++) {
      c = t.charAt(k);
      if (c === '\\' && t.charAt(k + 1) === '|') { cur += '|'; k++; }
      else if (c === '`') { code = !code; cur += c; }
      else if (c === '|' && !code) { cells.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    if (cur.trim() || !/\|\s*$/.test(ln)) cells.push(cur.trim());
    return cells;
  }
  function isTableStart(lines, i) {
    return i + 1 < lines.length && lines[i].indexOf('|') >= 0 && lines[i + 1].indexOf('|') >= 0 && lines[i + 1].indexOf('-') >= 0 && SEP.test(lines[i + 1]) &&
      splitRow(lines[i]).length === splitRow(lines[i + 1]).length && splitRow(lines[i]).length >= 2;
  }
  // 칸 글자에서 숫자 하나와 단위를 뗀다. "1,200원" → {v:1200,u:'원'}. 범위·문장은 숫자로 안 본다.
  function plain(s) { return String(s).replace(/`|\*\*|\*|\[([^\]]*)\]\([^)]*\)/g, '$1').trim(); }
  function parseNum(s) {
    var m = /^([+\-−]?)\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*([^\d\s.,~\-–][^\d\s]{0,3}|%)?$/.exec(plain(s));
    if (!m) return null;
    var v = parseFloat(m[2].replace(/,/g, ''));
    if (!isFinite(v)) return null;
    return { v: m[1] && m[1] !== '+' ? -v : v, u: m[3] || '' };
  }
  function on(el, ev, fn) { if (el.addEventListener) el.addEventListener(ev, fn); }
  function attr(el, k, v) { if (el.setAttribute) el.setAttribute(k, v); else el[k] = v; }

  function buildTable(parent, head, align, rows) {
    var nc = head.length, wrap = mk('div'), table = mk('table'), thead = mk('thead'), tbody = mk('tbody'), hr = mk('tr'), c, r;
    wrap.className = 'md-tbl';
    rows = rows.map(function (cells, idx) { var o = cells.slice(0, nc); while (o.length < nc) o.push(''); return { cells: o, idx: idx }; });
    // 숫자 열: 칸의 80% 이상이 숫자이고 단위가 하나로 같을 때만(원·% 가 섞인 열에 막대를 그으면 거짓 비교가 된다)
    var cols = [];
    for (c = 0; c < nc; c++) {
      var nums = rows.map(function (row) { return parseNum(row.cells[c]); }), good = nums.filter(Boolean), units = {}, nu = 0;
      good.forEach(function (g) { if (!units[g.u]) { units[g.u] = 1; nu++; } });
      var isNum = rows.length >= 2 && good.length >= 2 && good.length >= rows.length * 0.8 && nu === 1;
      var max = 0, neg = false; if (isNum) good.forEach(function (g) { if (g.v < 0) neg = true; if (g.v > max) max = g.v; });
      cols.push({ num: isNum, nums: nums, max: max, bars: isNum && !neg && max > 0 });
    }
    head.forEach(function (h, k) { var th = mk('th'); inline(th, h, 0); if (cols[k].num || align[k] === 'r') th.className = 'num'; else if (align[k] === 'c') th.className = 'ctr'; hr.appendChild(th); });
    thead.appendChild(hr);
    rows.forEach(function (row) {
      var tr = mk('tr'); row.tr = tr;
      row.cells.forEach(function (txt, k) {
        var td = mk('td'), col = cols[k], nm = col.nums[rows.indexOf(row)];
        if (col.num || align[k] === 'r') td.className = 'num'; else if (align[k] === 'c') td.className = 'ctr';
        if (col.bars && nm && nm.v >= 0) {
          var bar = mk('span'); bar.className = 'md-bar' + (nm.v === col.max ? ' top' : ''); bar.style.width = Math.max(2, Math.round(nm.v / col.max * 100)) + '%'; td.appendChild(bar);
          var tx = mk('span'); tx.className = 'md-bt'; inline(tx, txt, 0); td.appendChild(tx);
        } else inline(td, txt, 0);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    // 머리글을 누르면 그 열로 정렬: 한 번 내림차순(숫자) / 오름차순(글자), 두 번 반대, 세 번 원래 순서
    if (rows.length >= 3) {
      var ths = hr.children, state = { c: -1, dir: 0 };
      var sortBy = function (k) {
        var first = cols[k].num ? -1 : 1;
        if (state.c !== k) { state.c = k; state.dir = first; } else if (state.dir === first) state.dir = -first; else { state.c = -1; state.dir = 0; }
        var list = rows.slice();
        if (state.dir) list.sort(function (a, b) {
          var x, y;
          if (cols[k].num) { x = cols[k].nums[rows.indexOf(a)]; y = cols[k].nums[rows.indexOf(b)]; x = x ? x.v : null; y = y ? y.v : null; if (x == null || y == null) return x == null ? (y == null ? a.idx - b.idx : 1) : -1; return (x - y) * state.dir || a.idx - b.idx; }
          return String(a.cells[k]).localeCompare(String(b.cells[k]), 'ko', { numeric: true }) * state.dir || a.idx - b.idx;
        }); else list.sort(function (a, b) { return a.idx - b.idx; });
        list.forEach(function (row) { tbody.appendChild(row.tr); });
        for (var q = 0; q < ths.length; q++) attr(ths[q], 'aria-sort', q === state.c ? (state.dir > 0 ? 'ascending' : 'descending') : 'none');
      };
      for (c = 0; c < nc; c++) (function (k) {
        var th = ths[k]; th.className = (th.className ? th.className + ' ' : '') + 'sortable'; attr(th, 'tabindex', '0'); attr(th, 'aria-sort', 'none');
        on(th, 'click', function () { sortBy(k); });
        on(th, 'keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { if (e.preventDefault) e.preventDefault(); sortBy(k); } });
      })(c);
    }
    table.appendChild(thead); table.appendChild(tbody); wrap.appendChild(table); parent.appendChild(wrap);
  }

  function block(parent, lines) {
    var i = 0, n = lines.length;
    while (i < n) {
      var ln = lines[i], m;
      if (!ln.trim()) { i++; continue; }
      if ((m = FENCE.exec(ln))) {                       // 코드 블록: 닫는 줄이 없으면 끝까지(스트리밍 중에도 깨지지 않게)
        var buf = []; i++;
        while (i < n && !new RegExp('^\\s{0,3}' + m[1]).test(lines[i])) buf.push(lines[i++]);
        i++;
        var pre = mk('pre'), code = mk('code', buf.join('\n')); if (m[2]) pre.setAttribute('data-lang', m[2].toLowerCase()); pre.appendChild(code); parent.appendChild(pre);
        continue;
      }
      if (isTableStart(lines, i)) {
        var head = splitRow(ln), align = splitRow(lines[i + 1]).map(function (a) { return /^:-*:$/.test(a) ? 'c' : /-:$/.test(a) ? 'r' : ''; }), trs = []; i += 2;
        while (i < n && lines[i].trim() && lines[i].indexOf('|') >= 0 && !FENCE.test(lines[i])) trs.push(splitRow(lines[i++]));
        buildTable(parent, head, align, trs); continue;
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
      while (i < n && lines[i].trim() && !FENCE.test(lines[i]) && !HEAD.test(lines[i]) && !HR.test(lines[i]) && !QUOTE.test(lines[i]) && !UL.test(lines[i]) && !OL.test(lines[i]) && !(para.length && isTableStart(lines, i))) para.push(lines[i++]);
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
