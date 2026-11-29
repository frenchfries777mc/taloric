/* 설정 창: 사이드바의 톱니 버튼을 누르면 화면 위에 따로 뜨는 창(대화상자).
   닫기 버튼, Esc, 바깥(어두운 바탕) 누르기로 닫고, 열려 있는 동안 Tab 이 창 안에서만 돌며 뒤 화면은 스크롤되지 않는다.
   폰에서는 화면 가득 차는 시트가 된다.
   모양은 시안 6-A: 왼쪽 탭(폰에서는 위쪽 탭) + 오른쪽 내용. 탭은 #settingsPanes 안의 .pane(data-title 이 탭 이름)에서 자동으로 만든다.
   항목을 더하려면: TaloricSettings.addSection('제목') 이 새 탭의 내용 상자를 돌려준다(치울 때는 removeSection(상자)). 거기에 .row(제목과 설명 + 오른쪽 버튼이나 .sw 스위치)를 넣는다. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var modal = $('settingsModal'), card = $('settingsCard'), openBtn = $('settingsBtn'), closeBtn = $('settingsClose'),
      app = $('app'), tabsEl = $('settingsTabs'), panesEl = $('settingsPanes'), burger = $('burger');
  if (!modal || !card || !openBtn) return;

  var lastFocus = null, downOnBack = false;

  function isOpen() { return !modal.hidden; }

  function focusables() {
    var all = card.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(all, function (el) {
      if (el.disabled || el.tabIndex < 0 || el.getClientRects().length === 0) return false;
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
    if (document.querySelector('.act-back')) return;   // 승인 창(js/actions.js)이 떠 있으면 Esc 와 Tab 은 그 창이 처리한다
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    var f = focusables();
    if (!f.length) { e.preventDefault(); card.focus(); return; }
    var first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (e.shiftKey && (cur === first || cur === card)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    else if (!card.contains(cur)) { e.preventDefault(); first.focus(); }
  }, true);

  // ---- 왼쪽 탭 ----
  var paneSeq = 0;
  function panes() { return Array.prototype.slice.call(panesEl.querySelectorAll('.pane')); }
  function tabOf(p) { return document.getElementById('tab-' + p.id); }
  function select(p, focus) {
    panes().forEach(function (q) {
      var on = q === p, t = tabOf(q);
      q.hidden = !on;
      if (t) { t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }
    });
    if (focus && tabOf(p)) tabOf(p).focus();
  }
  function buildTabs() {
    var cur = panes().filter(function (q) { return !q.hidden; })[0] || panes()[0];
    tabsEl.textContent = '';
    panes().forEach(function (p) {
      if (!p.id) p.id = 'setPane' + (++paneSeq);
      var t = document.createElement('button');
      t.type = 'button'; t.id = 'tab-' + p.id; t.setAttribute('role', 'tab'); t.setAttribute('aria-controls', p.id);
      t.textContent = p.getAttribute('data-title') || '설정';
      t.addEventListener('click', function () { select(p, false); });
      tabsEl.appendChild(t);
      p.setAttribute('aria-labelledby', t.id);
    });
    if (cur) select(cur, false);
  }
  tabsEl.addEventListener('keydown', function (e) {
    var keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    var list = panes(), i = list.indexOf(list.filter(function (q) { return !q.hidden; })[0]), n = i;
    if (e.key in keys) n = (i + keys[e.key] + list.length) % list.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = list.length - 1;
    else return;
    e.preventDefault();
    select(list[n], true);
  });

  // ---- 화면 탭: 테마와 글자 크기 ----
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
    var look = $('paneLook');
    if (look) look.parentNode.removeChild(look);
  }
  paintLook();

  // 다른 곳(실험 기능 등)이 탭을 더하는 창구. 돌려주는 상자에 .row 를 넣는다.
  function addSection(title) {
    var pane = document.createElement('section'), h = document.createElement('h4');
    pane.className = 'pane'; pane.setAttribute('role', 'tabpanel'); pane.setAttribute('data-title', title); pane.hidden = true;
    h.textContent = title;
    pane.appendChild(h);
    panesEl.appendChild(pane);
    buildTabs();
    return pane;
  }

  // addSection 이 돌려준 상자를 탭째로 치운다(로그아웃하면 사라져야 하는 탭용).
  function removeSection(pane) {
    if (!pane || pane.parentNode !== panesEl) return;
    panesEl.removeChild(pane);
    buildTabs();
  }

  buildTabs();

  window.TaloricSettings = { open: open, close: close, isOpen: isOpen, addSection: addSection, removeSection: removeSection };
})();
