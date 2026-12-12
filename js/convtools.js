/* 대화 다루기 (TaloricConvTools): 사이드바 대화 검색, 이름 바꾸기, 내보내기(.md), 답 다시 만들기 단추.
   - 검색: 대화가 5개 이상일 때만 목록 위에 입력칸 하나가 보인다. 제목과 대화 안 글을 이 브라우저 안에서만 찾는다(서버·AI 없음).
   - 이름 바꾸기와 내보내기: 대화 줄을 두 번 누르면(또는 F2) 이름 바꾸기, 오른쪽 클릭이나 길게 누르기는 작은 메뉴(이름 바꾸기, 내보내기).
   - 다시 만들기: 답 아래 👍/👎 줄에 아이콘 하나. 마지막 답에만 붙는다(js/feedback.js 가 attach 를 부른다).
   새 설정 스위치와 설명 글은 없다. 화면에 넣는 글은 전부 textContent 로만 넣는다. 순수 함수(match, toMarkdown, fileName)는 Node 에서도 돈다(test/convtools.test.js). */
(function (root) {
  'use strict';

  var MIN_CONVOS = 5, TITLE_MAX = 60, LONG_MS = 550;

  // ---- 순수 함수 ----
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function oneLine(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  // 대화가 검색어에 맞는가. 안 맞으면 null, 맞으면 { snip }: 제목이 맞으면 snip 은 빈 글, 대화 안 글이 맞으면 그 둘레 한 줄.
  function match(conv, query) {
    var q = norm(query);
    if (!q || !conv) return null;
    if (norm(conv.title).indexOf(q) >= 0) return { snip: '' };
    var msgs = conv.messages || [];
    for (var i = 0; i < msgs.length; i++) {
      var t = oneLine(msgs[i] && msgs[i].text), at = t.toLowerCase().indexOf(q);
      if (at < 0) continue;
      var from = Math.max(0, at - 14), to = Math.min(t.length, at + q.length + 22);
      return { snip: (from > 0 ? '…' : '') + t.slice(from, to) + (to < t.length ? '…' : '') };
    }
    return null;
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function stamp(ts) {
    var d = new Date(ts);
    return isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  // 대화 하나를 마크다운 글로. 글이 없는 메시지(사진만 보낸 말)는 이름만 적는다.
  function toMarkdown(conv) {
    var out = ['# ' + (oneLine(conv && conv.title) || '대화'), ''];
    ((conv && conv.messages) || []).forEach(function (m) {
      if (!m) return;
      var text = String(m.text == null ? '' : m.text).replace(/\s+$/, '');
      var files = (m.files || []).map(function (f) { return f && f.name ? String(f.name) : ''; }).filter(Boolean);
      if (!text && !files.length) return;
      var when = stamp(m.ts);
      out.push('### ' + (m.role === 'bot' ? 'Taloric' : '나') + (when ? ' · ' + when : ''), '');
      if (files.length) out.push('(붙인 파일: ' + files.join(', ') + ')', '');
      if (text) out.push(text, '');
      if (m.role === 'bot' && m.sources && m.sources.length) {
        out.push('출처:');
        m.sources.forEach(function (s) { if (s && s.title) out.push('- ' + (s.url ? '[' + String(s.title).replace(/[\[\]]/g, '') + '](' + s.url + ')' : s.title)); });
        out.push('');
      }
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
  }

  function fileName(title, ts) {
    var d = new Date(ts == null ? Date.now() : ts), day = isNaN(d.getTime()) ? '' : d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate());
    var t = oneLine(title).replace(/[\\\/:*?"<>|\u0000-\u001f\u007f‮]+/g, ' ').replace(/\s+/g, ' ').trim();
    t = Array.from(t).slice(0, 40).join('').trim().replace(/[. ]+$/, '');
    return 'taloric-' + (t || '대화') + (day ? '-' + day : '') + '.md';
  }

  function cleanTitle(s) { return Array.from(oneLine(s).replace(/[\u0000-\u001f\u007f<>]/g, '')).slice(0, TITLE_MAX).join(''); }

  // ---- 화면 ----
  function doc() { return root.document; }
  function el(tag, cls, text) { var e = doc().createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // 검색칸: 대화가 5개 이상일 때만 보인다. 줄이면 검색어도 비운다.
  var box = null, onQuery = null, lastQuery = '';
  function query() { return box && !box.hidden ? box.value.trim() : ''; }
  function bindSearch(cb) {
    box = doc().getElementById('convSearch'); onQuery = cb;
    if (!box) return;
    box.addEventListener('input', function () { var q = box.value.trim(); if (q !== lastQuery) { lastQuery = q; if (onQuery) onQuery(); } });
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && box.value) { e.preventDefault(); box.value = ''; lastQuery = ''; if (onQuery) onQuery(); } });
    var sc = doc().getElementById('sideScroll');
    if (sc) sc.classList.toggle('searching', false);
  }
  function syncSearch(count) {
    if (!box) return;
    var show = count >= MIN_CONVOS;
    if (box.hidden === !show) return;
    box.hidden = !show;
    if (!show && box.value) { box.value = ''; lastQuery = ''; }
  }
  function markSearching(on) { var sc = doc().getElementById('sideScroll'); if (sc) sc.classList.toggle('searching', !!on); }

  // 작은 메뉴(오른쪽 클릭, 길게 누르기)
  var menuEl = null;
  function closeMenu() {
    if (!menuEl) return;
    if (menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
    menuEl = null;
    doc().removeEventListener('mousedown', outside, true); doc().removeEventListener('keydown', menuKey, true); doc().removeEventListener('scroll', closeMenu, true);
  }
  function outside(e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }
  function menuKey(e) {
    if (!menuEl) return;
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var items = Array.prototype.slice.call(menuEl.querySelectorAll('button')), i = items.indexOf(doc().activeElement);
    e.preventDefault();
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
  }
  // items: [{ label, fn }]. anchor: 줄 요소, at: { x, y }(없으면 줄 아래)
  function menu(items, anchor, at) {
    closeMenu();
    var m = el('div', 'cv-menu'); m.setAttribute('role', 'menu');
    items.forEach(function (it) {
      var b = el('button', 'cv-mi', it.label); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.addEventListener('click', function () { closeMenu(); it.fn(); });
      m.appendChild(b);
    });
    doc().body.appendChild(m);
    menuEl = m;
    var r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight, vw = root.innerWidth || 800, vh = root.innerHeight || 600;
    var x = at && typeof at.x === 'number' ? at.x : r.left + 24, y = at && typeof at.y === 'number' ? at.y : r.bottom;
    m.style.left = Math.max(8, Math.min(x, vw - w - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, vh - h - 8)) + 'px';
    doc().addEventListener('mousedown', outside, true); doc().addEventListener('keydown', menuKey, true); doc().addEventListener('scroll', closeMenu, true);
    var first = m.querySelector('button'); if (first) first.focus();
    return m;
  }

  // 줄 안에서 이름 바꾸기: 제목 단추 자리에 입력칸을 둔다. Enter(한글 조합 중이 아닐 때)나 칸을 떠나면 저장, Esc 는 취소.
  function rename(row, openBtn, title, commit) {
    if (!row || !openBtn || row.querySelector('.cv-rename')) return;
    var inp = el('input', 'cv-rename'); inp.type = 'text'; inp.maxLength = TITLE_MAX * 2; inp.value = title; inp.setAttribute('aria-label', '대화 이름');
    var done = false;
    function finish(save) {
      if (done) return; done = true;
      var t = cleanTitle(inp.value);
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      openBtn.hidden = false;
      if (save && t && t !== title) commit(t);
    }
    inp.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); openBtn.focus(); }
    });
    inp.addEventListener('blur', function () { finish(true); });
    openBtn.hidden = true;
    row.insertBefore(inp, openBtn.nextSibling);
    inp.focus(); inp.select();
  }

  // 길게 누르기(터치): 줄의 제목 단추에 건다. 눌렀다 떼는 클릭이 대화를 여는 일은 막는다.
  function longPress(btn, fn) {
    var timer = null, fired = false, sx = 0, sy = 0;
    function stop() { clearTimeout(timer); timer = null; }
    btn.addEventListener('touchstart', function (e) {
      fired = false; var t = e.touches && e.touches[0]; sx = t ? t.clientX : 0; sy = t ? t.clientY : 0;
      timer = setTimeout(function () { fired = true; fn({ x: sx, y: sy }); }, LONG_MS);
    }, { passive: true });
    btn.addEventListener('touchmove', function (e) { var t = e.touches && e.touches[0]; if (t && (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10)) stop(); }, { passive: true });
    btn.addEventListener('touchend', stop); btn.addEventListener('touchcancel', stop);
    btn.addEventListener('click', function (e) { if (fired) { fired = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }

  function download(name, text) {
    var blob = new root.Blob([text], { type: 'text/markdown;charset=utf-8' }), url = root.URL.createObjectURL(blob);
    var a = el('a'); a.href = url; a.download = name; a.hidden = true;
    doc().body.appendChild(a); a.click();
    setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); root.URL.revokeObjectURL(url); }, 1000);
  }

  // 답 다시 만들기 단추: 👍/👎 줄(boxEl)에 붙인다. ctx.canRegen(msg), ctx.regen(msg) 는 app.js 가 준다. 줄에는 마지막 답의 단추 하나만 남는다.
  function regenIcon() {
    var NS = 'http://www.w3.org/2000/svg', s = doc().createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'fb-svg'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    var p = doc().createElementNS(NS, 'path'); p.setAttribute('d', 'M19 12a7 7 0 1 1-2.1-5M19 4v4h-4');
    s.appendChild(p);
    return s;
  }
  function regenAttach(boxEl, msg, ctx) {
    if (!boxEl || !msg || !ctx || !ctx.canRegen || !ctx.regen || boxEl.querySelector('.fb-btn.regen') || !ctx.canRegen(msg)) return null;
    Array.prototype.forEach.call(doc().querySelectorAll('.fb-btn.regen'), function (b) { if (b.parentNode) b.parentNode.removeChild(b); });
    var btn = el('button', 'fb-btn regen'); btn.type = 'button'; btn.title = '다시 만들기'; btn.setAttribute('aria-label', '다시 만들기'); btn.appendChild(regenIcon());
    btn.onclick = function () {
      if (!ctx.canRegen(msg)) { if (btn.parentNode) btn.parentNode.removeChild(btn); return; }
      ctx.regen(msg);
    };
    boxEl.insertBefore(btn, boxEl.querySelector('.fb-note') || null);
    return btn;
  }

  var api = {
    MIN_CONVOS: MIN_CONVOS, match: match, toMarkdown: toMarkdown, fileName: fileName, cleanTitle: cleanTitle,
    query: query, bindSearch: bindSearch, syncSearch: syncSearch, markSearching: markSearching,
    menu: menu, closeMenu: closeMenu, rename: rename, longPress: longPress, download: download, regenAttach: regenAttach
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TaloricConvTools = api;
})(typeof window !== 'undefined' ? window : globalThis);
