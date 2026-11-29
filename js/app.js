(function () {
  'use strict';

  var KEY = 'taloric.v1.convos';
  var MAX_CONVOS = 100;
  var MAX_MSGS = 200;
  var MAX_TEXT = 4000;

  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), history = $('history'), settingsBtn = $('settingsBtn'),
      settingsMenu = $('settingsMenu'), clearAll = $('clearAll'), scrim = $('scrim'),
      burger = $('burger'), stage = $('stage'), empty = $('empty'), thread = $('thread'),
      composer = $('composer'), newBtn = $('newBtn'), input = $('input'), sendBtn = $('sendBtn');

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- 저장소 (localStorage가 막혀 있어도 이 탭에서는 동작) ----
  var convos = [];
  var activeId = null;
  var memoryOnly = false;

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (!Array.isArray(data)) return;
      convos = data.filter(function (c) {
        return c && typeof c.id === 'string' && Array.isArray(c.messages);
      }).map(function (c) {
        return {
          id: c.id,
          title: typeof c.title === 'string' ? c.title : '새 대화',
          updated: Number(c.updated) || 0,
          messages: c.messages.filter(function (m) {
            return m && (m.role === 'user' || m.role === 'bot') && typeof m.text === 'string';
          }).map(function (m) { return { role: m.role, text: m.text.slice(0, MAX_TEXT), ts: Number(m.ts) || 0 }; })
        };
      });
    } catch (e) { memoryOnly = true; }
  }

  function save() {
    convos.sort(function (a, b) { return b.updated - a.updated; });
    if (convos.length > MAX_CONVOS) convos.length = MAX_CONVOS;
    try { localStorage.setItem(KEY, JSON.stringify(convos)); }
    catch (e) { memoryOnly = true; }
  }

  function uid() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function find(id) {
    for (var i = 0; i < convos.length; i++) if (convos[i].id === id) return convos[i];
    return null;
  }

  // ---- 사이드바 ----
  function dayStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }

  function groupOf(t) {
    var today = dayStart(Date.now());
    if (t >= today) return '오늘';
    if (t >= today - 86400000) return '어제';
    return '이전';
  }

  var confirmTimer = null;

  function renderHistory() {
    history.textContent = '';
    var list = convos.filter(function (c) { return c.messages.length > 0; })
      .sort(function (a, b) { return b.updated - a.updated; });
    if (!list.length) {
      var p = document.createElement('p');
      p.className = 'none';
      p.textContent = '아직 지난 대화가 없어요.';
      history.appendChild(p);
      return;
    }
    var last = null;
    list.forEach(function (c) {
      var g = groupOf(c.updated);
      if (g !== last) {
        var h = document.createElement('h2');
        h.textContent = g;
        history.appendChild(h);
        last = g;
      }
      var row = document.createElement('div');
      row.className = 'conv' + (c.id === activeId ? ' active' : '');

      var open = document.createElement('button');
      open.type = 'button';
      open.className = 'conv-open';
      open.textContent = c.title;
      open.title = c.title;
      if (c.id === activeId) open.setAttribute('aria-current', 'true');
      open.addEventListener('click', function () { openConvo(c.id); closeDrawer(); });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'conv-del';
      del.setAttribute('aria-label', '대화 삭제: ' + c.title);
      del.textContent = '×';
      del.addEventListener('click', function () {
        if (del.classList.contains('confirm')) {
          removeConvo(c.id);
          return;
        }
        resetConfirms();
        del.classList.add('confirm');
        del.textContent = '삭제?';
        confirmTimer = setTimeout(resetConfirms, 3000);
      });

      row.appendChild(open);
      row.appendChild(del);
      history.appendChild(row);
    });
  }

  function resetConfirms() {
    clearTimeout(confirmTimer);
    var btns = history.querySelectorAll('.conv-del.confirm');
    for (var i = 0; i < btns.length; i++) { btns[i].classList.remove('confirm'); btns[i].textContent = '×'; }
    clearAll.classList.remove('confirm');
    clearAll.textContent = '지난 대화 모두 지우기';
  }

  function removeConvo(id) {
    convos = convos.filter(function (c) { return c.id !== id; });
    save();
    if (activeId === id) { activeId = null; showThread(); }
    renderHistory();
  }

  // ---- 대화 화면 ----
  var timers = [];
  function cancelTyping() { timers.forEach(clearTimeout); timers = []; }

  function addBubble(role, text) {
    var m = document.createElement('div');
    m.className = 'msg ' + role;
    var b = document.createElement('div');
    b.className = 'bubble';
    b.textContent = text;
    m.appendChild(b);
    thread.appendChild(m);
    return m;
  }

  function scrollDown() { stage.scrollTop = stage.scrollHeight; }

  function showThread() {
    cancelTyping();
    if (window.TaloricFolderUI) TaloricFolderUI.cancel();   // 진행 중이던 폴더 작업과 승인 카드는 대화를 옮기면 닫는다
    thread.textContent = '';
    var c = activeId && find(activeId);
    if (!c || !c.messages.length) {
      empty.hidden = false;
      thread.hidden = true;
      return;
    }
    empty.hidden = true;
    thread.hidden = false;
    c.messages.forEach(function (m) { addBubble(m.role, m.text); });
    scrollDown();
  }

  function openConvo(id) {
    activeId = id;
    showThread();
    renderHistory();
    input.focus({ preventScroll: true });
  }

  function newConvo() {
    activeId = null;
    showThread();
    renderHistory();
    input.focus({ preventScroll: true });
  }

  var REPLY = '시제품이라 아직 진짜 답변은 연결되지 않았어요. 화면과 대화 기록 저장이 잘 되는지만 확인할 수 있어요.';

  // segs 의 조각을 차례로 타자처럼 보여 주고 저장한다. 조각마다 wait(ms)만큼 쉰 뒤 이어 쓴다(아재개그의 답 공개 뜸 들이기).
  // 개그도 일반 답변과 같은 속도로 흘러나오게 한다. 문자열 하나를 줘도 된다.
  function typeReply(c, segs) {
    if (!segs || typeof segs === 'string') segs = [{ t: segs || REPLY, wait: 0 }];
    var full = segs.map(function (x) { return x.t; }).join('');
    var node = addBubble('bot', '');
    var bubble = node.firstChild;
    var finish = function () {
      node.classList.remove('typing');
      bubble.textContent = full;
      c.messages.push({ role: 'bot', text: full, ts: Date.now() });
      c.updated = Date.now();
      save();
      renderHistory();
      scrollDown();
    };
    if (reduceMotion) { finish(); return; }
    node.classList.add('typing');
    var shown = '', k = 0;
    (function next() {
      if (k >= segs.length) { timers.push(setTimeout(finish, 80)); return; }
      var seg = segs[k++], i = 0;
      var run = function () {
        (function step() {
          i = Math.min(seg.t.length, i + 2);
          bubble.textContent = shown + seg.t.slice(0, i);
          scrollDown();
          if (i >= seg.t.length) { shown += seg.t; next(); return; }
          timers.push(setTimeout(step, 28));
        })();
      };
      if (seg.wait) timers.push(setTimeout(run, seg.wait)); else run();
    })();
  }

  // 개그 은행에서 한 개를 꺼내 답한다. 개그 부탁은 모델을 부르지 않는다.
  var replySeq = 0;
  function replyWithJoke(c, asked) {
    var seq = ++replySeq;
    var J = window.TaloricJokes;
    var go = function (j) {
      if (seq !== replySeq || activeId !== c.id) return;
      if (asked) {
        if (j) typeReply(c, [{ t: j.q }, { t: '\n\n답: ' + j.a, wait: 1400 }]);
        else typeReply(c, '오늘은 준비된 개그가 없어요. 다음에 다시 불러 주세요.');
      } else {
        typeReply(c, j ? [{ t: REPLY }, { t: '\n\n덤으로 아재개그 하나!\n' + j.q, wait: 500 }, { t: '\n답: ' + j.a, wait: 1400 }] : REPLY);
      }
    };
    if (!J) { go(null); return; }
    if (!asked && Math.random() >= J.rate) { go(null); return; }
    J.load().then(function () { go(J.pick(!asked)); });
  }

  var busyNow = false;   // 폴더 도구를 쓰는 AI가 일하는 중이면 다음 말은 기다린다

  function send() {
    var text = input.value.replace(/\s+$/, '');
    if (!text.trim() || busyNow) return;
    text = text.slice(0, MAX_TEXT);
    var c = activeId && find(activeId);
    if (!c) {
      c = { id: uid(), title: '', updated: Date.now(), messages: [] };
      convos.unshift(c);
      activeId = c.id;
    }
    cancelTyping();
    if (c.messages.length >= MAX_MSGS) c.messages.splice(0, 2);
    if (!c.title) {
      var t = text.replace(/\s+/g, ' ').trim();
      c.title = t.length > 30 ? t.slice(0, 30) + '…' : t;
    }
    c.messages.push({ role: 'user', text: text, ts: Date.now() });
    c.updated = Date.now();
    save();
    input.value = '';
    autosize();
    empty.hidden = true;
    thread.hidden = false;
    // 진행 중이던 답변 버블이 있으면 다시 그린 뒤 이어 붙인다
    thread.textContent = '';
    c.messages.forEach(function (m) { addBubble(m.role, m.text); });
    scrollDown();
    renderHistory();
    if (window.TaloricFolderUI && TaloricFolderUI.active()) { TaloricFolderUI.handle(c); return; }
    replyWithJoke(c, !!(window.TaloricJokes && TaloricJokes.isRequest(text)));
  }

  // ---- 입력창 ----
  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 168) + 'px';
    sendBtn.disabled = !input.value.trim() || busyNow;
  }

  input.addEventListener('input', autosize);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      send();
    }
  });
  composer.addEventListener('submit', function (e) { e.preventDefault(); send(); });
  newBtn.addEventListener('click', function () { newConvo(); });

  // ---- 설정 메뉴 ----
  function closeMenu() {
    settingsMenu.hidden = true;
    settingsBtn.setAttribute('aria-expanded', 'false');
    resetConfirms();
  }
  settingsBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = settingsMenu.hidden;
    settingsMenu.hidden = !open;
    settingsBtn.setAttribute('aria-expanded', String(open));
    if (!open) resetConfirms();
  });
  settingsMenu.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { if (!settingsMenu.hidden) closeMenu(); });
  clearAll.addEventListener('click', function () {
    if (!clearAll.classList.contains('confirm')) {
      resetConfirms();
      clearAll.classList.add('confirm');
      clearAll.textContent = '정말 지울까요? 한 번 더 누르세요';
      confirmTimer = setTimeout(resetConfirms, 3000);
      return;
    }
    convos = [];
    activeId = null;
    save();
    showThread();
    renderHistory();
    closeMenu();
  });

  // ---- 구글 로그인 (로그인 여부만 쓴다) ----
  var loginBtn = $('loginBtn'), acctNote = $('acctNote');
  var NOTE_DEFAULT = acctNote.textContent;
  function paintAcct() {
    var A = window.TaloricAuth;
    var on = !!(A && A.state().signedIn);
    loginBtn.textContent = on ? '로그아웃' : 'Google로 로그인';
    acctNote.textContent = on ? '로그인됨' : NOTE_DEFAULT;
  }
  loginBtn.addEventListener('click', function () {
    var A = window.TaloricAuth;
    if (!A) return;
    var go = A.state().signedIn ? A.logout() : A.login();
    go.catch(function () { acctNote.textContent = '로그인을 시작하지 못했어요. 잠시 뒤에 다시 해 주세요.'; });
  });
  if (window.TaloricAuth) { TaloricAuth.onChange(paintAcct); TaloricAuth.init(); }
  paintAcct();

  // ---- 모바일 서랍 ----
  function openDrawer() {
    app.classList.add('drawer');
    scrim.hidden = false;
    burger.setAttribute('aria-expanded', 'true');
  }
  function closeDrawer() {
    app.classList.remove('drawer');
    scrim.hidden = true;
    burger.setAttribute('aria-expanded', 'false');
  }
  burger.addEventListener('click', openDrawer);
  scrim.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!settingsMenu.hidden) { closeMenu(); settingsBtn.focus(); return; }
    if (app.classList.contains('drawer')) { closeDrawer(); burger.focus(); }
  });

  // 다른 탭에서 바뀐 기록 반영
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    load();
    if (activeId && !find(activeId)) activeId = null;
    showThread();
    renderHistory();
  });

  // 폴더 도구(folder-ui.js)가 쓰는 창구
  function persist(c, role, text) {
    if (c.messages.length >= MAX_MSGS) c.messages.splice(0, 2);
    c.messages.push({ role: role, text: String(text).slice(0, MAX_TEXT), ts: Date.now() });
    c.updated = Date.now();
    save();
  }
  window.TaloricApp = {
    thread: thread, empty: empty, addBubble: addBubble, scrollDown: scrollDown, renderHistory: renderHistory,
    setBusy: function (b) { busyNow = !!b; autosize(); },
    persistBot: function (c, text) { persist(c, 'bot', text); },
    persistNote: function (text) { var c = activeId && find(activeId); if (c) persist(c, 'bot', text); }
  };

  load();
  showThread();
  renderHistory();
  autosize();
})();
