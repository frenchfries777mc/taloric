/* 설정 창: 사이드바의 톱니 버튼을 누르면 화면 위에 따로 뜨는 창(대화상자).
   닫기 버튼, Esc, 바깥(어두운 바탕) 누르기로 닫고, 열려 있는 동안 Tab 이 창 안에서만 돌며 뒤 화면은 스크롤되지 않는다.
   폰에서는 화면 가득 차는 시트가 된다.
   항목을 더하려면: TaloricSettings.addSection('제목') 이 돌려주는 상자에 요소를 넣는다. 구역은 "화면 → 계정 → (더해진 구역) → 대화" 순서로 보인다. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var modal = $('settingsModal'), card = $('settingsCard'), openBtn = $('settingsBtn'), closeBtn = $('settingsClose'),
      app = $('app'), extra = $('settingsExtra'), burger = $('burger');
  if (!modal || !card || !openBtn) return;

  var lastFocus = null, downOnBack = false;

  function isOpen() { return !modal.hidden; }

  function focusables() {
    var all = card.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(all, function (el) {
      if (el.disabled || el.getClientRects().length === 0) return false;
      // 같은 묶음의 라디오는 Tab 으로 고른 것 하나만 들른다
      if (el.type === 'radio' && !el.checked && card.querySelector('input[type="radio"][name="' + el.name + '"]:checked')) return false;
      return true;
    });
  }

  function open() {
    if (isOpen()) return;
    lastFocus = document.activeElement;
    document.dispatchEvent(new CustomEvent('settings:open'));
    modal.hidden = false;
    document.documentElement.classList.add('modal-open');
    app.setAttribute('inert', '');
    openBtn.setAttribute('aria-expanded', 'true');
    card.scrollTop = 0;
    card.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen()) return;
    modal.hidden = true;
    document.documentElement.classList.remove('modal-open');
    app.removeAttribute('inert');
    openBtn.setAttribute('aria-expanded', 'false');
    document.dispatchEvent(new CustomEvent('settings:close'));
    // 폰에서는 톱니가 들어 있는 서랍이 닫혀 있으니 햄버거로 포커스를 돌려준다
    var back = lastFocus && document.contains(lastFocus) ? lastFocus : openBtn;
    var phone = window.matchMedia && window.matchMedia('(max-width: 760px)').matches;
    if (phone && burger && back.closest && back.closest('#sidebar')) back = burger;
    back.focus({ preventScroll: true });
    lastFocus = null;
  }

  openBtn.addEventListener('click', function () { if (isOpen()) close(); else open(); });
  closeBtn.addEventListener('click', close);

  // 바깥 누르기: 글을 끌어 고르다가 바깥에서 손을 뗀 경우는 닫지 않는다
  modal.addEventListener('mousedown', function (e) { downOnBack = e.target === modal; });
  modal.addEventListener('click', function (e) { if (e.target === modal && downOnBack) close(); downOnBack = false; });

  document.addEventListener('keydown', function (e) {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    var f = focusables();
    if (!f.length) { e.preventDefault(); card.focus(); return; }
    var first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (e.shiftKey && (cur === first || cur === card)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    else if (!card.contains(cur)) { e.preventDefault(); first.focus(); }
  }, true);

  // ---- 화면 구역: 테마와 글자 크기 ----
  var T = window.TaloricTheme;
  function paintLook() {
    if (!T) return;
    var s = T.state();
    [['theme', s.theme], ['fontsize', s.size]].forEach(function (p) {
      var el = card.querySelector('input[name="' + p[0] + '"][value="' + p[1] + '"]');
      if (el) el.checked = true;
    });
  }
  if (T) {
    card.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || t.type !== 'radio') return;
      if (t.name === 'theme') T.setTheme(t.value);
      else if (t.name === 'fontsize') T.setSize(t.value);
    });
    T.onChange(paintLook);
  } else {
    var look = $('settingsLook');
    if (look) look.hidden = true;
  }
  paintLook();

  // 다른 곳(실험 기능, 기억 등)이 구역을 더하는 창구
  function addSection(title) {
    var sec = document.createElement('section'), h = document.createElement('h3'), body = document.createElement('div');
    sec.className = 'set-sec';
    h.className = 'set-h';
    h.textContent = title;
    body.className = 'set-body';
    sec.appendChild(h); sec.appendChild(body);
    if (extra) extra.appendChild(sec); else card.appendChild(sec);
    return body;
  }

  window.TaloricSettings = { open: open, close: close, isOpen: isOpen, addSection: addSection };
})();
