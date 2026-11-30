/* 설정 창: 사이드바의 톱니 버튼을 누르면 화면 위에 따로 뜨는 창(대화상자).
   닫기 버튼, Esc, 바깥(어두운 바탕) 누르기로 닫고, 열려 있는 동안 Tab 이 창 안에서만 돌며 뒤 화면은 스크롤되지 않는다.
   폰에서는 화면 가득 차는 시트가 된다.
   모양은 시안 6-A: 왼쪽 탭(폰에서는 위쪽 탭) + 오른쪽 내용. 탭은 몇 개의 묶음(화면, 답변, 도구, 기억·활동, 감시·알림, 계정, 관리자)이고, #settingsPanes 안의 .pane(data-title 이 항목 이름)들이 묶음 안에 이어서 보인다.
   항목을 더하려면: TaloricSettings.addSection('제목'[, '묶음']) 이 새 항목의 내용 상자를 돌려준다(묶음은 아래 표에 제목이 있으면 생략)(치울 때는 removeSection(상자)). 거기에 .row(제목과 설명 + 오른쪽 버튼이나 .sw 스위치)를 넣는다. */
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
    if (document.querySelector('.lg-back')) return;   // 로그인 창(js/login-ui.js)이 떠 있으면 그 창이 처리한다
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

  // ---- 왼쪽 탭: 묶음(그룹) ----
  // 설정 항목(.pane)은 많아도 탭은 몇 개만 둔다. 각 항목이 어느 묶음에 들어가는지는 아래 표(제목 → 묶음)와 항목의 data-group 이 정한다.
  // 묶음을 고르면 그 묶음의 항목들이 아래로 이어서 보인다. 표에 없는 제목은 '기타' 묶음으로 간다.
  var GROUPS = [
    ['account', '계정'], ['look', '화면'], ['answer', '답변'], ['tools', '도구'], ['memory', '기억·활동'], ['watch', '감시·알림'], ['etc', '기타'], ['admin', '관리자']
  ];
  var SECTION_GROUP = [   // [제목, 묶음]. 순서가 묶음 안에서 보이는 순서다
    ['화면', 'look'],
    ['근거 보기', 'answer'], ['답변 방식', 'answer'], ['답변 평가', 'answer'], ['AI 회의', 'answer'],
    ['파일 만들기', 'tools'], ['코드 계산', 'tools'], ['폴더', 'tools'], ['브라우저 동작', 'tools'], ['선택한 글 묻기', 'tools'], ['큰 작업 확인', 'tools'],
    ['기억', 'memory'], ['목표', 'memory'], ['프로젝트', 'memory'], ['내 활동', 'memory'], ['활동 기록', 'memory'],
    ['알림 감시', 'watch'], ['사이트 소식', 'watch'],
    ['계정과 대화', 'account'],
    ['관리자', 'admin']
  ];
  var curGroup = '', paneSeq = 0;
  function panes() { return Array.prototype.slice.call(panesEl.querySelectorAll('.pane')); }
  function titleOf(p) { return p.getAttribute('data-title') || '설정'; }
  function groupOf(p) {
    var g = p.getAttribute('data-group');
    if (g) return g;
    for (var i = 0; i < SECTION_GROUP.length; i++) if (SECTION_GROUP[i][0] === titleOf(p)) return SECTION_GROUP[i][1];
    return 'etc';
  }
  function rankOf(p) {
    for (var i = 0; i < SECTION_GROUP.length; i++) if (SECTION_GROUP[i][0] === titleOf(p)) return i;
    return SECTION_GROUP.length;
  }
  function tabOf(g) { return document.getElementById('tab-g-' + g); }
  function activeGroups() {
    var have = {};
    panes().forEach(function (p) { have[groupOf(p)] = 1; });
    return GROUPS.filter(function (g) { return have[g[0]]; }).map(function (g) { return g[0]; });
  }
  function select(g, focus) {
    var list = activeGroups();
    if (list.indexOf(g) < 0) g = list[0] || '';
    curGroup = g;
    var first = true;
    panes().forEach(function (p) {
      var on = groupOf(p) === g;
      p.hidden = !on;
      p.classList.toggle('sub', on && !first);
      if (on) first = false;
    });
    list.forEach(function (id) {
      var t = tabOf(id), on = id === g;
      if (t) { t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }
    });
    if (tabOf(g)) panesEl.setAttribute('aria-labelledby', 'tab-g-' + g);
    panesEl.scrollTop = 0;
    if (focus && tabOf(g)) tabOf(g).focus();
  }
  function buildTabs() {
    var hadFocus = tabsEl.contains(document.activeElement);
    // 묶음 안에서 정해 둔 순서대로 항목을 놓는다(이미 제자리인 것은 건드리지 않는다)
    var order = panes();
    order.forEach(function (p) { if (!p.id) p.id = 'setPane' + (++paneSeq); });
    order.sort(function (a, b) {
      var ga = GROUPS.map(function (x) { return x[0]; }).indexOf(groupOf(a)), gb = GROUPS.map(function (x) { return x[0]; }).indexOf(groupOf(b));
      return ga - gb || rankOf(a) - rankOf(b) || (a.compareDocumentPosition(b) & 4 ? -1 : 1);
    });
    order.forEach(function (p, i) {
      if (panesEl.children[i] !== p) panesEl.insertBefore(p, panesEl.children[i] || null);
      p.setAttribute('role', 'group');
      var h = p.querySelector('h4');
      if (h) { if (!h.id) h.id = p.id + '-h'; p.setAttribute('aria-labelledby', h.id); }
    });
    tabsEl.textContent = '';
    activeGroups().forEach(function (id) {
      var def = GROUPS.filter(function (x) { return x[0] === id; })[0];
      var t = document.createElement('button');
      t.type = 'button'; t.id = 'tab-g-' + id; t.setAttribute('role', 'tab'); t.setAttribute('aria-controls', 'settingsPanes');
      t.textContent = def[1];
      t.addEventListener('click', function () { select(id, false); });
      tabsEl.appendChild(t);
    });
    panesEl.setAttribute('role', 'tabpanel');
    select(curGroup || (activeGroups().indexOf('look') >= 0 ? 'look' : activeGroups()[0]) || '', hadFocus);   // 계정이 맨 위 탭이어도 처음 열리는 탭은 화면이다
  }
  tabsEl.addEventListener('keydown', function (e) {
    var keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    var list = activeGroups(), from = e.target && e.target.id ? e.target.id.replace('tab-g-', '') : curGroup, i = Math.max(0, list.indexOf(from)), n = i;
    if (e.key in keys) n = (i + keys[e.key] + list.length) % list.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = list.length - 1;
    else return;
    e.preventDefault();
    select(list[n], true);
  });

  // 제목(또는 항목 상자)으로 그 항목이 든 묶음을 열고 그 자리로 간다. 설정 창이 닫혀 있으면 연다.
  function go(target) {
    var p = typeof target === 'string' ? panes().filter(function (q) { return titleOf(q) === target; })[0] : target;
    if (!p || p.parentNode !== panesEl) return false;
    open();
    select(groupOf(p), false);
    if (p.scrollIntoView) p.scrollIntoView({ block: 'start' });
    return true;
  }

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
  function addSection(title, group) {
    var pane = document.createElement('section'), h = document.createElement('h4');
    pane.className = 'pane'; pane.setAttribute('data-title', title); if (group) pane.setAttribute('data-group', group); pane.hidden = true;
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

  window.TaloricSettings = { open: open, close: close, isOpen: isOpen, addSection: addSection, removeSection: removeSection, go: go };
})();
