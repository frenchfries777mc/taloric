/* 로그인 전에도 로그인해야 쓰는 메뉴를 보여 준다: 자물쇠 표시가 붙고, 누르면 통합 로그인 창(js/login-ui.js)이 한 줄 이유와 함께 뜬다.
   로그인하면 그 일을 이어서 한다(프로젝트를 눌렀으면 프로젝트 화면으로). 각 기능의 원래 코드(projects-ui, meeting-ui, watch)는 건드리지 않는다:
   그쪽이 로그아웃 상태에서 메뉴를 숨기려 해도 여기서 다시 보이게 하고, 로그인하면 그쪽이 정한 숨김 상태를 그대로 돌려준다. */
(function () {
  'use strict';
  var A = window.TaloricAuth, L = window.TaloricLogin;
  if (!A || !L) return;
  var $ = function (id) { return document.getElementById(id); };
  var LOCK = '<svg class="lk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  var ITEMS = [
    { id: 'projNav', label: '프로젝트', resume: 'projects', reason: '프로젝트는 로그인하면 쓸 수 있어요.' },
    { id: 'meetNav', label: 'AI 회의', resume: 'meeting', reason: 'AI 회의는 로그인하면 쓸 수 있어요.', need: function () { return !!(window.TaloricPanel && TaloricPanel.enabled()); } },
    { id: 'watchBtn', label: '감시와 예약', resume: 'watch', reason: '감시와 예약은 로그인하면 쓸 수 있어요.' }
  ];
  var want = {}, forcing = false, locked = false;

  function signedIn() { return !!A.state().signedIn; }
  function active(it) { return !it.need || it.need(); }

  function lock(it, el) {
    if (!el.classList.contains('locked')) {
      el.classList.add('locked');
      el.setAttribute('data-label', el.getAttribute('aria-label') || '');
      el.setAttribute('aria-label', it.label + ' (로그인하면 쓸 수 있어요)');
      var s = document.createElement('span'); s.className = 'lk-wrap'; s.innerHTML = LOCK;   // 위의 고정 그림 문자열만 넣는다
      el.appendChild(s);
    }
    if (el.hidden) { want[it.id] = true; forcing = true; el.hidden = false; forcing = false; }
  }
  function unlock(it, el) {
    if (!el.classList.contains('locked')) return;
    el.classList.remove('locked');
    var old = el.getAttribute('data-label'); el.removeAttribute('data-label');
    if (old) el.setAttribute('aria-label', old); else el.removeAttribute('aria-label');
    var w = el.querySelector(':scope > .lk-wrap'); if (w) w.remove();
    if (want[it.id] != null) { forcing = true; el.hidden = want[it.id]; forcing = false; }
    delete want[it.id];
  }

  function sync() {
    locked = !signedIn();
    ITEMS.forEach(function (it) {
      var el = $(it.id); if (!el) return;
      if (locked && active(it)) lock(it, el); else unlock(it, el);
    });
  }

  ITEMS.forEach(function (it) {
    var el = $(it.id); if (!el) return;
    // 로그아웃 상태에서 원래 코드가 다시 숨기면 다시 보이게 한다(원래 코드가 정한 숨김은 기억해 둔다)
    new MutationObserver(function () {
      if (forcing || !el.classList.contains('locked')) return;
      want[it.id] = el.hidden;
      if (signedIn()) { sync(); return; }   // 로그인 알림이 아직 안 왔어도 상태가 이미 로그인이면 잠금을 푼다
      if (el.hidden) { forcing = true; el.hidden = false; forcing = false; }
    }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
    el.addEventListener('click', function (e) {
      if (!el.classList.contains('locked')) return;
      if (signedIn()) { sync(); return; }
      e.preventDefault(); e.stopImmediatePropagation();
      L.open({ reason: it.reason, resume: it.resume });
    }, true);
  });

  A.onChange(sync);
  document.addEventListener('DOMContentLoaded', sync);
  sync();

  // ---- 로그인 뒤에 이어서 하기. 그 기능이 로그인 뒤에 준비되기까지 잠깐 기다린다(설정에서 꺼 둔 기능은 설정의 그 항목으로 안내) ----
  function resumeNav(id, settingsTitle) {
    var n = 0;
    (function tick() {
      var el = $(id);
      if (el && !el.hidden && !el.classList.contains('locked')) { el.click(); return; }
      if (++n < 12) { setTimeout(tick, 300); return; }
      if (settingsTitle && window.TaloricSettings && TaloricSettings.go) TaloricSettings.go(settingsTitle);
    })();
  }
  L.onResume('projects', function () { resumeNav('projNav', '프로젝트'); });
  L.onResume('meeting', function () { resumeNav('meetNav'); });
  L.onResume('watch', function () { resumeNav('watchBtn'); });
  L.onResume('memory', function () { if (window.TaloricMemoryUI && TaloricMemoryUI.open) TaloricMemoryUI.open(); });

  window.TaloricLocked = { sync: sync };
})();
