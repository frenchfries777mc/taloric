/* 통합 로그인 창. 사이드바(와 폰 위쪽)의 "로그인" 버튼과, 로그인해야 쓰는 기능을 눌렀을 때 뜬다.
   창 하나에서 방법(Google, Frenchfries777 계정)을 고른다. 계정과 세션이 만들어지는 방식은 그대로고(js/auth.js), 여기는 들어가는 화면만 맡는다.
   - 화면 가득 찬 어두운 바탕 위의 창(폰에서는 전체 화면). 포커스는 창 안에서만 돌고, Esc 와 바깥 누르기와 [나중에 할게요]로 닫는다.
   - 위쪽 한 줄 이유(예: "프로젝트는 로그인하면 쓸 수 있어요.")는 open({ reason }) 으로 받고, 로그인 뒤 이어서 할 일은 open({ resume }) 으로 받는다.
   - Frenchfries777 계정: 설정 TALORIC_CONFIG.login.ffNewTab 이 켜져 있으면 새 탭에서 frenchfries777.com 로그인 페이지로 가고, 끝나면 이 창이 저절로 닫힌다.
     꺼져 있으면(games 의 ff-auth.js 에 Taloric 주소가 더해지기 전) 이 창 안에서 아이디와 비밀번호를 입력하는 예전 방식으로 로그인한다. */
(function () {
  'use strict';
  var A = window.TaloricAuth;
  if (!A) return;

  var G_SVG = '<svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.9-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.8 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
  var FF_SVG = '<svg viewBox="0 0 120 120" width="40" height="40" aria-hidden="true" focusable="false"><defs><linearGradient id="lgFfG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc93c"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient></defs><rect width="120" height="120" rx="30" fill="url(#lgFfG)"/><text x="60" y="64" font-size="72" text-anchor="middle" dominant-baseline="central">🍟</text></svg>';

  var back = null, lastFocus = null, inerted = [], view = 'pick', opts = {}, pollTimer = 0, onStore = null;
  var RKEY = 'taloric.v1.resume', resumers = {};   // 로그인 뒤에 이어서 할 일: 이름 → 함수. Google 은 페이지가 새로 열려서 이름을 sessionStorage 에 잠깐 둔다

  function cfg() { return (window.TALORIC_CONFIG && window.TALORIC_CONFIG.login) || {}; }
  function newTab() { return !!cfg().ffNewTab; }
  function isOpen() { return !!back; }

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function focusables() {
    if (!back) return [];
    var all = back.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(all, function (e) { return !e.disabled && e.tabIndex >= 0 && e.getClientRects().length > 0; });
  }

  function method(icon, title, onClick, id) {
    var b = el('button', 'lg-m'); b.type = 'button'; if (id) b.id = id;
    var ic = el('span', 'lg-ic'); ic.innerHTML = icon;   // 위의 고정 그림 문자열만 넣는다
    b.appendChild(ic); b.appendChild(el('span', 'lg-nm', title));
    b.addEventListener('click', onClick);
    return b;
  }

  function stopWait() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
    if (onStore) { window.removeEventListener('storage', onStore); onStore = null; }
  }

  function render() {
    stopWait();
    var sheet = back.querySelector('.lg-sheet'), body = sheet.querySelector('.lg-body');
    body.textContent = '';
    var msg = el('p', 'lg-msg'); msg.setAttribute('role', 'alert');

    if (view === 'wait') {
      var w = el('div', 'lg-wait');
      w.appendChild(el('div', 'lg-spin'));
      w.appendChild(el('p', 'lg-wt', '새 탭에서 로그인하는 중이에요'));
      w.appendChild(el('p', 'lg-ws', '로그인이 끝나면 이 창이 자동으로 닫혀요. 탭이 안 열렸으면 아래 버튼을 눌러 주세요.'));
      body.appendChild(w);
      body.appendChild(method(FF_SVG, '새 탭 다시 열기', function () { if (!A.loginFFTab()) { msg.textContent = '새 탭을 열지 못했어요. 브라우저의 팝업 차단을 풀어 주세요.'; } }, 'lgReopen'));
      var cancel = el('button', 'lg-btn', '취소'); cancel.type = 'button';
      cancel.addEventListener('click', function () { view = 'pick'; render(); focusFirst(); });
      body.appendChild(cancel);
      body.appendChild(msg);
      // 다른 탭에서 로그인이 끝나면 저장소 값이 바뀐다. 못 받는 경우를 위해 가끔 직접 본다.
      onStore = function () { A.recheck(); };
      window.addEventListener('storage', onStore);
      pollTimer = setInterval(function () { if (!document.hidden) A.recheck(); }, 2000);
      return;
    }

    if (view === 'ff') {   // 예전 방식(새 탭 로그인이 꺼져 있는 동안): 이 창 안에서 아이디와 비밀번호
      body.appendChild(el('p', 'lg-ws', '아이디와 비밀번호를 입력해 로그인해요.'));
      var f = el('div', 'lg-form');
      var l1 = el('label', null, '아이디'); l1.setAttribute('for', 'lgId');
      var id = el('input', 'lg-in'); id.id = 'lgId'; id.type = 'text'; id.autocomplete = 'username'; id.setAttribute('autocapitalize', 'none'); id.spellcheck = false; id.maxLength = 40;
      var l2 = el('label', null, '비밀번호'); l2.setAttribute('for', 'lgPw');
      var pw = el('input', 'lg-in'); pw.id = 'lgPw'; pw.type = 'password'; pw.autocomplete = 'current-password'; pw.maxLength = 200;
      var acts = el('div', 'lg-acts');
      var go = el('button', 'lg-btn pri', '로그인'); go.type = 'button'; go.id = 'lgGo';
      var bk = el('button', 'lg-btn', '뒤로'); bk.type = 'button';
      var mk = el('a', 'lg-new', '계정 만들기'); mk.href = window.TaloricHost ? window.TaloricHost.map('https://frenchfries777.com/log-in/?m=up') : 'https://frenchfries777.com/log-in/?m=up'; mk.target = '_blank'; mk.rel = 'noopener';
      acts.appendChild(go); acts.appendChild(bk); acts.appendChild(mk);
      f.appendChild(l1); f.appendChild(id); f.appendChild(l2); f.appendChild(pw); f.appendChild(msg); f.appendChild(acts);
      body.appendChild(f);
      function submit() {
        if (!A.loginFF) return;
        go.disabled = true; msg.textContent = '확인하는 중이에요…';
        A.loginFF(id.value, pw.value).then(function () { pw.value = ''; id.value = ''; msg.textContent = ''; }, function (e) { msg.textContent = (e && e.message) || '로그인하지 못했어요.'; }).then(function () { go.disabled = false; });
      }
      go.addEventListener('click', submit);
      [id, pw].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } }); });
      bk.addEventListener('click', function () { view = 'pick'; render(); focusFirst(); });
      id.focus({ preventScroll: true });
      return;
    }

    // 방법 고르기
    body.appendChild(method(G_SVG, 'Google로 계속하기', function () {
      msg.textContent = '';
      try { if (opts.resume) sessionStorage.setItem(RKEY, opts.resume); } catch (e) { /* 이어하기만 못 한다 */ }
      A.login().catch(function () { try { sessionStorage.removeItem(RKEY); } catch (e) { /* 무시 */ } msg.textContent = '로그인을 시작하지 못했어요. 잠시 뒤에 다시 해 주세요.'; });
    }, 'lgGoogle'));
    body.appendChild(method(FF_SVG, 'Frenchfries777 계정으로 계속하기', function () {
      msg.textContent = '';
      if (newTab()) {
        if (A.loginFFTab()) { view = 'wait'; render(); var r = back && back.querySelector('#lgReopen'); if (r) r.focus(); }
        else msg.textContent = '새 탭을 열지 못했어요. 브라우저의 팝업 차단을 풀어 주세요.';
      } else { view = 'ff'; render(); }
    }, 'lgFF'));
    body.appendChild(msg);
    var later = el('div', 'lg-later'), lb = el('button', null, '나중에 할게요'); lb.type = 'button';
    lb.addEventListener('click', close);
    later.appendChild(lb); body.appendChild(later);
  }

  function focusFirst() { var f = focusables(); var t = back && back.querySelector('.lg-m'); (t || f[0] || back).focus({ preventScroll: true }); }

  function inertOthers() {
    inerted = [];
    ['app', 'settingsModal'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n && !n.hasAttribute('inert')) { n.setAttribute('inert', ''); inerted.push(n); }
    });
  }

  function open(o) {
    if (A.state().signedIn) return;
    opts = o || {};
    if (isOpen()) { return; }
    lastFocus = document.activeElement;
    view = 'pick';
    back = el('div', 'lg-back');
    var sheet = el('div', 'lg-sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-labelledby', 'lgTitle'); sheet.tabIndex = -1;
    var top = el('div', 'lg-top'), h = el('h2', null, '로그인'); h.id = 'lgTitle';
    var x = el('button', 'lg-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '로그인 창 닫기');
    x.addEventListener('click', close);
    top.appendChild(h); top.appendChild(x); sheet.appendChild(top);
    if (opts.reason) { var r = el('p', 'lg-reason', String(opts.reason)); r.id = 'lgReason'; sheet.appendChild(r); sheet.setAttribute('aria-describedby', 'lgReason'); }
    sheet.appendChild(el('div', 'lg-body'));
    back.appendChild(sheet);
    // 바깥 누르기: 글을 끌어 고르다 바깥에서 손을 뗀 경우는 닫지 않는다
    var downOnBack = false;
    back.addEventListener('mousedown', function (e) { downOnBack = e.target === back; });
    back.addEventListener('click', function (e) { if (e.target === back && downOnBack) close(); downOnBack = false; });
    document.body.appendChild(back);
    document.documentElement.classList.add('modal-open');
    inertOthers();
    render();
    focusFirst();
    document.dispatchEvent(new CustomEvent('login:open'));
  }

  function close(done) {
    if (!back) return;
    stopWait();
    var b = back; back = null;
    if (done !== true) { try { sessionStorage.removeItem(RKEY); } catch (e) { /* 무시 */ } }
    b.parentNode.removeChild(b);
    inerted.forEach(function (n) { n.removeAttribute('inert'); }); inerted = [];
    // 설정 창이 아직 열려 있으면 모달 고정은 그대로 둔다
    var sm = document.getElementById('settingsModal');
    if (!sm || sm.hidden) document.documentElement.classList.remove('modal-open');
    var f = lastFocus && document.contains(lastFocus) ? lastFocus : null;
    lastFocus = null;
    if (f && f.focus && !f.hidden) f.focus({ preventScroll: true });
    document.dispatchEvent(new CustomEvent('login:close', { detail: { signedIn: done === true } }));
  }

  document.addEventListener('keydown', function (e) {
    if (!back) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    var f = focusables(), sheet = back.querySelector('.lg-sheet');
    if (!f.length) { e.preventDefault(); sheet.focus(); return; }
    var first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (e.shiftKey && (cur === first || cur === sheet)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    else if (!back.contains(cur)) { e.preventDefault(); first.focus(); }
  }, true);

  // 로그인이 되면 창을 닫고, 하려던 일이 있으면 이어서 한다.
  // 이어서 할 일은 이름으로 정한다: open({ resume: '이름' }) 과 TaloricLogin.onResume('이름', 함수).
  // Google 로 들어가면 페이지가 새로 열리므로, 그때는 페이지가 열린 뒤 처음 로그인 상태가 될 때 이어서 한다.
  A.onChange(function (s) {
    if (!s.signedIn) return;
    var key = '', done = null;
    if (back) { key = opts.resume || ''; done = opts.onDone; opts = {}; close(true); }
    else { try { key = sessionStorage.getItem(RKEY) || ''; } catch (e) { key = ''; } }
    try { sessionStorage.removeItem(RKEY); } catch (e) { /* 무시 */ }
    if (typeof done === 'function') { try { done(); } catch (e) { /* 이어서 하기 실패는 무시 */ } }
    if (key) setTimeout(function () { var f = resumers[key]; if (typeof f === 'function') { try { f(); } catch (e) { /* 무시 */ } } }, 300);
  });

  function onResume(key, fn) { resumers[String(key)] = fn; }

  window.TaloricLogin = { open: open, close: close, isOpen: isOpen, onResume: onResume };
})();
