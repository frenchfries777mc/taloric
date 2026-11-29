(function () {
  'use strict';

  var KEY = 'taloric.v1.convos';
  var MAX_CONVOS = 100;
  var MAX_MSGS = 200;
  var MAX_TEXT = 4000;

  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), history = $('history'), clearAll = $('clearAll'), scrim = $('scrim'),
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
          memN: Number(c.memN) || 0,   // 기억 추출을 마친 메시지 수
          messages: c.messages.filter(function (m) {
            return m && (m.role === 'user' || m.role === 'bot') && typeof m.text === 'string';
          }).map(function (m) {
            var o = { role: m.role, text: m.text.slice(0, MAX_TEXT), ts: Number(m.ts) || 0 };
            // 붙였던 사진과 파일은 이름만 남긴다(내용은 저장하지 않는다)
            if (Array.isArray(m.files)) o.files = m.files.filter(function (f) { return f && typeof f.name === 'string'; }).slice(0, 8)
              .map(function (f) { return { name: f.name.slice(0, 80), kind: f.kind === 'image' ? 'image' : 'text' }; });
            // 답 아래 출처(제목과 이 사이트 주소만 다시 불러온다)
            if (m.role === 'bot' && Array.isArray(m.sources)) o.sources = m.sources.filter(function (x) { return x && typeof x.title === 'string' && typeof x.url === 'string' && SRC_URL.test(x.url); }).slice(0, 5)
              .map(function (x) { var y = { title: x.title.slice(0, 120), url: x.url.slice(0, 300) }; if (typeof x.license === 'string' && SRC_LIC.test(x.license)) y.license = x.license; return y; });
            return o;
          })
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
    clearAll.textContent = '지우기';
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

  // msg 는 저장된 메시지(붙인 사진과 파일 이름 칩을 그릴 때만 쓴다)
  function addBubble(role, text, msg) {
    var m = document.createElement('div');
    m.className = 'msg ' + role;
    var b = document.createElement('div');
    b.className = 'bubble';
    if (msg && msg.files && msg.files.length) {
      var row = document.createElement('div');
      row.className = 'atts';
      msg.files.forEach(function (f, i) {
        var chip = document.createElement('span'), full = msg.att && msg.att[i] && msg.att[i].name === f.name ? msg.att[i] : null;
        chip.className = 'att-chip';
        if (full && full.thumb) { var im = document.createElement('img'); im.className = 'att-thumb'; im.src = full.thumb; im.alt = ''; chip.appendChild(im); }
        else { var ic = document.createElement('span'); ic.textContent = f.kind === 'image' ? '🖼' : '📄'; chip.appendChild(ic); }
        var nm = document.createElement('span'); nm.className = 'att-name'; nm.textContent = f.name; nm.title = f.name;
        chip.appendChild(nm);
        row.appendChild(chip);
      });
      b.appendChild(row);
      if (text) b.appendChild(document.createTextNode(text));
    } else if (role === 'bot' && text && window.TaloricMarkdown) TaloricMarkdown.render(b, text);   // 답변의 마크다운(굵게, 목록, 코드, 링크)을 안전하게 그린다
    else b.textContent = text;
    m.appendChild(b);
    if (msg && msg.sources && msg.sources.length) addSources(m, msg.sources);
    thread.appendChild(m);
    return m;
  }

  // 답 아래 출처 줄. 이 사이트와 한국어 위키백과 글의 주소만 링크로 만든다. 위키백과 글은 라이선스 이름(CC BY-SA 4.0)도 같이 보인다.
  var SRC_URL = /^https:\/\/((www\.)?frenchfries777\.com\/|ko\.wikipedia\.org\/wiki\/)/, SRC_LIC = /^[A-Za-z0-9 .\-]{1,30}$/;
  function addSources(node, sources) {
    var row = document.createElement('div');
    row.className = 'sources';
    var lab = document.createElement('span');
    lab.className = 'sources-label';
    lab.textContent = '출처';
    row.appendChild(lab);
    sources.forEach(function (s) {
      if (!s || !SRC_URL.test(String(s.url))) return;
      var a = document.createElement('a');
      a.className = 'source-chip';
      a.href = s.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = String(s.title || s.url).slice(0, 60);
      var lic = typeof s.license === 'string' && SRC_LIC.test(s.license) ? s.license : '';
      a.title = String(s.title || s.url) + (lic ? ' (' + lic + ')' : '');
      if (lic) { var sm = document.createElement('small'); sm.className = 'source-license'; sm.textContent = lic; a.appendChild(sm); }
      row.appendChild(a);
    });
    if (row.children.length > 1) node.appendChild(row);
  }

  function renderBot(b, t) { if (window.TaloricMarkdown) TaloricMarkdown.render(b, t); else b.textContent = t; }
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
    c.messages.forEach(function (m) { addBubble(m.role, m.text, m); });
    scrollDown();
  }

  function openConvo(id) {
    if (activeId && activeId !== id) memExtract(find(activeId));
    activeId = id;
    showThread();
    renderHistory();
    input.focus({ preventScroll: true });
  }

  function newConvo() {
    if (activeId) memExtract(find(activeId));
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

  // ---- 대화 기억 저장: 새 대화로 옮기거나 30분 쉬면, 아직 안 본 말이 사용자 말 2번 이상일 때 한 번 뽑는다(기억을 켠 로그인 사용자만) ----
  var memTimer = null;
  function memExtract(c) {
    var M = window.TaloricMemory;
    if (!M || !c || !M.canSave() || busyNow) return;
    var from = c.memN || 0, users = c.messages.slice(from).filter(function (m) { return m.role === 'user'; }).length;
    if (users < 2) return;
    c.memN = c.messages.length; save();   // 같은 말을 두 번 보내지 않게 먼저 표시한다
    M.extract(c.messages.slice(from)).then(function (r) {
      if (r === null) { c.memN = from; save(); return; }   // 너무 자주여서 건너뜀: 다음 기회에
      if (window.TaloricMemoryUI) TaloricMemoryUI.saved(r);
    }).catch(function () { c.memN = from; save(); });
  }

  var busyNow = false;   // 폴더 도구를 쓰는 AI가 일하는 중이면 다음 말은 기다린다

  function send() {
    var A = window.TaloricAttach, att = A ? A.items() : [];
    var text = input.value.replace(/\s+$/, '');
    if ((!text.trim() && !att.length) || busyNow || (A && A.busy())) return;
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
      var t = (text.trim() ? text : att[0].name).replace(/\s+/g, ' ').trim();
      c.title = t.length > 30 ? t.slice(0, 30) + '…' : t;
    }
    var msg = { role: 'user', text: text, ts: Date.now() };
    if (att.length) {
      msg.files = att.map(function (f) { return { name: f.name, kind: f.kind }; });
      // 내용은 저장하지 않고 이 탭의 메모리에만 둔다(enumerable 이 아니라 JSON 으로 저장되지 않는다)
      Object.defineProperty(msg, 'att', { value: att, writable: true, enumerable: false });
      A.clear();
    }
    c.messages.push(msg);
    c.updated = Date.now();
    save();
    clearTimeout(memTimer);
    memTimer = setTimeout(function () { memExtract(find(c.id)); }, 30 * 60 * 1000);
    input.value = '';
    autosize();
    empty.hidden = true;
    thread.hidden = false;
    // 진행 중이던 답변 버블이 있으면 다시 그린 뒤 이어 붙인다
    thread.textContent = '';
    c.messages.forEach(function (m) { addBubble(m.role, m.text, m); });
    scrollDown();
    renderHistory();
    // 폴더가 연결됐거나 사진·파일을 붙였으면 진짜 AI 요청(agent.step)으로 보낸다
    var jokeAsk = !!(window.TaloricJokes && TaloricJokes.isRequest(text));
    // 지식 검색이 켜져 있으면 개그 부탁이 아닌 질문도 진짜 AI 요청으로 보낸다(자료를 찾아 붙인다)
    var useKnowledge = !!(window.TaloricKnowledge && TaloricKnowledge.enabled() && !jokeAsk);
    if (window.TaloricFolderUI && (att.length || TaloricFolderUI.active() || useKnowledge)) { TaloricFolderUI.handle(c); return; }
    replyWithJoke(c, jokeAsk);
  }

  // ---- 입력창 ----
  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 168) + 'px';
    var A = window.TaloricAttach;
    sendBtn.disabled = (!input.value.trim() && !(A && A.count())) || busyNow || !!(A && A.busy());
  }

  input.addEventListener('input', autosize);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      send();
    }
  });
  composer.addEventListener('submit', function (e) { e.preventDefault(); send(); });
  newBtn.addEventListener('click', function () { newConvo(); closeDrawer(); });
  if (window.TaloricAttach) TaloricAttach.onChange(autosize);

  // ---- 설정 창(js/settings.js 가 열고 닫는다) ----
  function closeMenu() { if (window.TaloricSettings) TaloricSettings.close(); }   // 내 기억 화면이 열기 전에 설정 창을 닫는 창구
  document.addEventListener('settings:open', function () { closeDrawer(); });   // 폰에서는 서랍을 먼저 닫는다
  document.addEventListener('settings:close', resetConfirms);
  // 알림 감시와 폴더는 원래 자리(사이드바, 입력창)에 있는 화면을 설정 창에서 대신 열어 준다
  var watchOpen = $('watchOpen'), folderOpen = $('folderOpen'), watchBtnEl = $('watchBtn'), folderBtnEl = $('folderBtn');
  document.addEventListener('settings:open', function () {
    watchOpen.disabled = !watchBtnEl || watchBtnEl.hidden;
    $('watchOpenNote').textContent = watchOpen.disabled ? '지금은 쓸 수 없어요.' : '한 번 확인하는 간격은 최소 6시간이에요.';
  });
  watchOpen.addEventListener('click', function () { closeMenu(); if (watchBtnEl) watchBtnEl.click(); });
  folderOpen.addEventListener('click', function () { closeMenu(); if (folderBtnEl) folderBtnEl.click(); });
  clearAll.addEventListener('click', function () {
    if (!clearAll.classList.contains('confirm')) {
      resetConfirms();
      clearAll.classList.add('confirm');
      clearAll.textContent = '정말 지울까요?';
      confirmTimer = setTimeout(resetConfirms, 3000);
      return;
    }
    convos = [];
    activeId = null;
    save();
    showThread();
    renderHistory();
    if (window.TaloricSettings) TaloricSettings.close();
  });

  // ---- 구글 로그인 (로그인 여부만 쓴다) ----
  var loginBtn = $('loginBtn'), acctNote = $('acctNote');
  var NOTE_DEFAULT = acctNote.textContent;
  function paintAcct() {
    var A = window.TaloricAuth;
    var on = !!(A && A.state().signedIn);
    loginBtn.textContent = on ? '로그아웃' : '로그인';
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
  function persist(c, role, text, sources) {
    if (c.messages.length >= MAX_MSGS) c.messages.splice(0, 2);
    var m = { role: role, text: String(text).slice(0, MAX_TEXT), ts: Date.now() };
    if (sources && sources.length) m.sources = sources.slice(0, 5).map(function (x) { var y = { title: String(x.title || '').slice(0, 120), url: String(x.url || '').slice(0, 300) }; if (typeof x.license === 'string' && SRC_LIC.test(x.license)) y.license = x.license; return y; });
    c.messages.push(m);
    c.updated = Date.now();
    save();
  }
  window.TaloricApp = {
    closeMenu: closeMenu, thread: thread, empty: empty, addBubble: addBubble, addSources: addSources, renderBot: renderBot, scrollDown: scrollDown, renderHistory: renderHistory,
    setBusy: function (b) { busyNow = !!b; autosize(); },
    persistBot: function (c, text, sources) { persist(c, 'bot', text, sources); },
    persistNote: function (text) { var c = activeId && find(activeId); if (c) persist(c, 'bot', text); }
  };

  if (window.TaloricSpinner) TaloricSpinner.watch(thread, reduceMotion);

  // 감시 알림이 먼저 말을 걸 때 쓰는 문 (설정에서 켠 사람에게만 js/watch.js 가 부른다). 하던 대화가 있으면 화면은 바꾸지 않고 기록에만 넣는다.
  window.TaloricChat = {
    botSay: function (title, text) {
      var c = { id: uid(), title: String(title || '감시 알림').slice(0, 30), updated: Date.now(), messages: [{ role: 'bot', text: String(text || '').slice(0, MAX_TEXT), ts: Date.now() }] };
      convos.unshift(c);
      var show = !activeId;
      if (show) activeId = c.id;
      save();
      if (show) showThread();
      renderHistory();
    }
  };

  load();
  showThread();
  renderHistory();
  autosize();
})();
