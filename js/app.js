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


  // ---- 저장소 (localStorage가 막혀 있어도 이 탭에서는 동작) ----
  var convos = [];
  var activeId = null;
  var memoryOnly = false;
  var GOAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (!Array.isArray(data)) return;
      convos = data.filter(validConvo).map(cleanConvo);
    } catch (e) { memoryOnly = true; }
  }

  function validConvo(c) { return c && typeof c.id === 'string' && Array.isArray(c.messages); }
  // 저장소에서 읽은 대화와 계정에서 받은 대화(js/chatsync.js)가 같이 지나가는 거름망
  function cleanConvo(c) {
        return {
          id: c.id,
          title: typeof c.title === 'string' ? c.title : '새 대화',
          meeting: c.meeting === true ? true : undefined,   // AI 회의 대화(js/meeting-ui.js)
          runId: typeof c.runId === 'string' && GOAL_ID.test(c.runId) ? c.runId : undefined,   // 예약 결과로 만든 대화(같은 결과를 두 번 만들지 않게 실행 번호만 붙는다, js/schedule.js)
          projectId: typeof c.projectId === 'string' && GOAL_ID.test(c.projectId) ? c.projectId : undefined,   // 프로젝트 안의 대화(프로젝트 id 만 붙는다. 자료 글은 대화에 없다)
          updated: Number(c.updated) || 0,
          memN: Number(c.memN) || 0,   // 기억 추출을 마친 메시지 수
          cuN: Number(c.cuN) || 0,   // 자주 찾는 자료 뽑기를 마친 메시지 수
          messages: c.messages.filter(function (m) {
            return m && (m.role === 'user' || m.role === 'bot') && typeof m.text === 'string';
          }).map(function (m) {
            var o = { role: m.role, text: m.text.slice(0, MAX_TEXT), ts: Number(m.ts) || 0 };
            // 붙였던 사진과 파일은 이름만 남긴다(내용은 저장하지 않는다)
            if (Array.isArray(m.files)) o.files = m.files.filter(function (f) { return f && typeof f.name === 'string'; }).slice(0, 8)
              .map(function (f) { return { name: f.name.slice(0, 80), kind: f.kind === 'image' ? 'image' : 'text' }; });
            // AI가 만든 파일 카드(이름과 내용). 불러올 때도 이름과 크기를 다시 걸러낸다
            if (m.role === 'bot' && Array.isArray(m.docs) && window.TaloricArtifact) { var dd = TaloricArtifact.toDocs(m.docs); if (dd.length) o.docs = dd; }
            // AI가 만든 소리 카드(8비트 소리 데이터). 불러올 때 다시 엄격하게 검사한다
            if (m.role === 'bot' && Array.isArray(m.snd) && window.TaloricChiptune) { var sn = TaloricChiptune.sanitizeSaved(m.snd); if (sn.length) o.snd = sn; }
            // 답 아래 출처(제목과 이 사이트 주소만 다시 불러온다)
            if (m.role === 'bot' && Array.isArray(m.sources)) o.sources = m.sources.filter(function (x) { return x && typeof x.title === 'string' && typeof x.url === 'string' && srcUrlOk(x); }).slice(0, 5)
              .map(function (x) { var y = { title: x.title.slice(0, 120), url: x.url.slice(0, 300) }; if (typeof x.license === 'string' && SRC_LIC.test(x.license)) y.license = x.license; if (SRC_KINDS.indexOf(x.kind) >= 0) y.kind = x.kind; return y; });
            // 답의 근거(읽은 자료 조각과 점수). 불러올 때 다시 걸러낸다
            if (m.role === 'bot' && m.evidence && window.TaloricEvidence) { var ev = TaloricEvidence.sanitize(m.evidence); if (ev) o.evidence = ev; }
            // 목표 체크리스트 카드: 목표 id 만 저장한다(내용은 서버에서 다시 불러온다)
            if (m.role === 'bot' && typeof m.goalId === 'string' && GOAL_ID.test(m.goalId)) o.goalId = m.goalId;
            // 답 평가(👍/👎): 답 번호와 누른 표. 불러올 때 다시 걸러낸다
            if (m.role === 'bot' && typeof m.id === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(m.id) && m.fb && window.TaloricFeedback) { var fb = TaloricFeedback.sanitize(m.fb); if (fb) { o.id = m.id; o.fb = fb; } }
            if (m.role === 'bot' && typeof m.st === 'string' && /^[0-9a-f-]{36}$/i.test(m.st)) o.st = m.st;   // 내 별자리에 단 별 번호(js/stars.js)
            if (m.role === 'bot' && window.TaloricSkills) { var sk = TaloricSkills.cleanSummary(m.skills); if (sk) o.skills = sk; }   // 이 답에 쓴 스킬 표시
            if (m.role === 'bot' && window.TaloricQuiz) { var kq = TaloricQuiz.clean(m.quiz); if (kq) o.quiz = kq; }   // 복습 퀴즈 정답표(js/quiz.js): 불러올 때 다시 걸러낸다
            if (m.role === 'bot' && window.TaloricCalc) { var kc = TaloricCalc.clean(m.calc); if (kc) o.calc = kc; }   // 계산 카드(js/calc.js): 불러올 때 다시 걸러낸다
            if (m.role === 'bot' && m.co === 1) o.co = 1;   // 내 기록 코치의 답(js/coach.js): 기억 후보, AI 회의, 공유, 서버 동기화에서 뺀다
            if (m.role === 'bot' && m.im && window.TaloricImage) { var kim = TaloricImage.clean(m.im); if (kim) o.im = kim; }   // 만든 그림 카드: 번호·영어 설명·제목만(그림 파일은 안 실린다)
            if (m.ba === 1) o.ba = 1;   // 브라우저 동작 명령의 답(js/browser-actions.js): 기억 후보와 "직전 답"에서 뺀다
            return o;
          })
        };
  }

  function save(quiet) {
    convos.sort(function (a, b) { return b.updated - a.updated; });
    if (convos.length > MAX_CONVOS) convos.length = MAX_CONVOS;
    try { localStorage.setItem(KEY, JSON.stringify(convos)); }
    catch (e) {
      // 저장 공간이 모자라면 가장 최근 파일 카드만 남기고 예전 카드의 내용을 비운 뒤 한 번 더 시도한다
      if (shrinkDocs()) { try { localStorage.setItem(KEY, JSON.stringify(convos)); return; } catch (e2) { /* 아래에서 */ } }
      memoryOnly = true;
    }
    if (!quiet && window.TaloricChatSync) TaloricChatSync.dirty();   // 로그인했다면 잠시 뒤 계정에도 저장(js/chatsync.js)
  }

  function shrinkDocs() {
    var kept = false, changed = false;
    convos.forEach(function (c) {   // convos 는 최근 대화가 앞에 있다. 가장 최근 파일 카드 하나만 남긴다
      for (var i = c.messages.length - 1; i >= 0; i--) {
        var m = c.messages[i];
        if (!m.docs) continue;
        if (!kept) { kept = true; continue; }
        m.docs.forEach(function (d) { if (d.text) { d.text = ''; d.gone = true; changed = true; } });
      }
    });
    return changed;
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

  // 프로젝트 화면(js/projects-ui.js)이 사이드바의 프로젝트 묶음을 다시 그리도록 알린다
  function renderHistory() { renderHistoryList(); document.dispatchEvent(new Event('taloric:history')); }
  function renderHistoryList() {
    history.textContent = '';
    var PU = window.TaloricProjectsUI;
    var all = convos.filter(function (c) { return c.messages.length > 0; })
      .sort(function (a, b) { return b.updated - a.updated; });
    var CT = window.TaloricConvTools;
    if (CT) CT.syncSearch(all.length);   // 대화가 5개 이상일 때만 목록 위 검색칸이 보인다(js/convtools.js)
    var q = CT ? CT.query() : '', snips = {};
    if (CT) CT.markSearching(!!q);
    var list = all.filter(function (c) { return !(PU && PU.owns(c)); });   // 프로젝트 안의 대화는 프로젝트 묶음 아래에 보인다
    if (q) {   // 검색 중에는 프로젝트 안의 대화까지 한 목록에서 찾는다
      list = all.filter(function (c) { var h = CT.match(c, q); if (h) snips[c.id] = h.snip; return !!h; });
      if (!list.length) { var pn = document.createElement('p'); pn.className = 'none'; pn.textContent = '찾은 대화가 없어요.'; history.appendChild(pn); return; }
    }
    if (!list.length && all.length) return;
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
      row.setAttribute('data-id', c.id);
      row.className = 'conv' + (c.id === activeId ? ' active' : '') + (c.meeting ? ' meet' : '');

      var open = document.createElement('button');
      open.type = 'button';
      open.className = 'conv-open';
      open.textContent = c.title;
      open.title = c.title;
      if (c.id === activeId) open.setAttribute('aria-current', 'true');
      if (snips[c.id]) { var sn = document.createElement('span'); sn.className = 'conv-snip'; sn.textContent = snips[c.id]; open.appendChild(sn); }   // 검색에서 대화 안 글이 맞았을 때 그 둘레 한 줄
      open.addEventListener('click', function () {
        // 이미 보고 있는 대화를 또 누르면 목록을 다시 그리지 않는다(두 번 누르기로 이름을 바꿀 수 있게)
        if (c.id === activeId && !thread.hidden && $('projView').hidden && $('skillView').hidden && !(window.TaloricMeeting && TaloricMeeting.pending())) { closeDrawer(); return; }
        openConvo(c.id); closeDrawer();
      });
      if (CT) {   // 두 번 누르기와 F2 는 이름 바꾸기, 오른쪽 클릭과 길게 누르기는 작은 메뉴(이름 바꾸기, 내보내기)
        var doRename = function () { CT.rename(row, open, c.title, function (t) { renameConvo(c.id, t); }); };
        var openMenu = function (at) { CT.menu([{ label: '이름 바꾸기', fn: doRename }, { label: '내보내기', fn: function () { exportConvo(c.id); } }], row, at); };
        open.addEventListener('contextmenu', function (e) { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }); });
        CT.longPress(open, openMenu);
      }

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
      if (window.TaloricShare && TaloricShare.isShared(c.id)) { var tg = document.createElement('span'); tg.className = 'conv-tag'; tg.textContent = '공유 중'; row.appendChild(tg); }   // 링크로 공유 중인 대화(js/share.js)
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

  // 두 번 누르기(첫 번째 누름이 목록을 다시 그리므로 목록 전체에서 받는다)와 F2 는 이름 바꾸기
  function renameRow(row) {
    var CT = window.TaloricConvTools, c = row && find(row.getAttribute('data-id')), open = row && row.querySelector('.conv-open');
    if (CT && c && open) CT.rename(row, open, c.title, function (t) { renameConvo(c.id, t); });
  }
  history.addEventListener('dblclick', function (e) { var row = e.target.closest && e.target.closest('.conv'); if (row && !e.target.closest('.conv-del, .cv-rename')) { e.preventDefault(); renameRow(row); } });
  history.addEventListener('keydown', function (e) { if (e.key !== 'F2') return; var row = e.target.closest && e.target.closest('.conv'); if (row) { e.preventDefault(); renameRow(row); } });

  // 이름 바꾸기: 동기화는 고친 시각으로 변화를 알아보니 시각도 새로 찍는다
  function renameConvo(id, title) {
    var c = find(id), CT = window.TaloricConvTools, t = CT ? CT.cleanTitle(title) : '';
    if (!c || !t) return;
    c.title = t; c.updated = Date.now();
    save(); renderHistory();
  }
  function exportConvo(id) {
    var c = find(id), CT = window.TaloricConvTools;
    if (c && CT) CT.download(CT.fileName(c.title, Date.now()), CT.toMarkdown(c));
  }

  function removeConvo(id) {
    convos = convos.filter(function (c) { return c.id !== id; });
    if (window.TaloricChatSync) TaloricChatSync.removed(id);
    if (window.TaloricShare) TaloricShare.forget(id);   // 서버가 그 대화의 공유 링크도 같이 끝낸다
    save();
    if (activeId === id) { activeId = null; showThread(); }
    renderHistory();
  }

  // ---- 대화 화면 ----
  var timers = [];
  function cancelTyping() { timers.forEach(clearTimeout); timers = []; }

  // msg 는 저장된 메시지(붙인 사진과 파일 이름 칩을 그릴 때만 쓴다)
  // 코드가 만든 봇 말(지켜보기·출석 같은 고정 문장)은 화면 언어로 바꿔 그린다(js/i18n.js msg). AI 답은 표와 안 맞아 그대로다.
  function sysText(t) { var I = window.TaloricI18n; return I && I.msg ? I.msg(t) : t; }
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
    } else if (role === 'bot' && text && window.TaloricMarkdown) TaloricMarkdown.render(b, sysText(text));   // 답변의 마크다운(굵게, 목록, 코드, 링크)을 안전하게 그린다
    else b.textContent = text;
    if (role === 'user' && msg && msg.quote && window.TaloricAsk) TaloricAsk.bubble(b, msg.quote);   // 사이트에서 고른 글
    m.appendChild(b);
    if (role === 'bot') addAvatar(m);
    if (role === 'bot' && msg && msg.docs && msg.docs.length && window.TaloricArtifact) {   // 저장된 파일 카드
      b.hidden = !text;
      TaloricArtifact.sync(m, msg.docs, true);
    }
    if (role === 'bot' && msg && msg.im && window.TaloricImage) TaloricImage.attach(m, msg.im);   // 만든 그림 카드(그림 파일은 이 브라우저에만 있다)
    if (role === 'bot' && msg && (msg.calc || msg.calcMem) && window.TaloricCalc) TaloricCalc.attach(m, msg.calc || msg.calcMem);   // 저장된 계산 카드
    if (role === 'bot' && msg && msg.pdfMem && window.TaloricPdf) TaloricPdf.attach(m, msg.pdfMem);   // PDF 쪽수 인용(이 탭의 메모리에만 있다. 새로 고치면 (p.12) 글자만 남는다)
    if (role === 'bot' && msg && msg.snd && msg.snd.length && window.TaloricSoundUI) {   // 저장된 소리 카드
      b.hidden = !text;
      TaloricSoundUI.sync(m, msg.snd.map(function (d) { return { doc: d, done: true }; }), true, { onChange: function (i, d) { setSnd(msg, i, d); } });
    }
    if (role === 'bot' && msg && msg.goalId && window.TaloricGoalsUI) TaloricGoalsUI.card(m, msg.goalId);   // 목표 체크리스트 카드(내용은 서버에서)
    if (msg && msg.sources && msg.sources.length) addSources(m, msg.sources);
    if (role === 'bot' && msg && msg.act) addActNote(m);
    if (role === 'bot' && msg && msg.skills && window.TaloricSkillsUI) TaloricSkillsUI.attach(m, msg.skills);   // 다시 열 때 스킬 표시(방금 만든 답은 folder-ui 가 붙인다)
    if (role === 'bot' && msg && msg.id && msg.fb) addFeedback(m, msg);   // 👍/👎 (로그인한 사용자에게만 그려진다)
    else if (role === 'bot' && msg && unknownLike(text, false)) markUnknown(m);   // 저장된 "모르겠어요" 답은 다시 열어도 같은 표정
    if (role === 'bot' && msg && msg.evidence && window.TaloricEvidence) TaloricEvidence.render(m, msg.evidence);   // 저장된 근거 보기
    thread.appendChild(m);
    return m;
  }

  // 말풍선 옆 작은 캐릭터(js/sprite.js). 말풍선 아래 첫 칸(bubble)은 그대로 두고 따로 얹어서, 다른 코드가 node.firstChild 를 말풍선으로 써도 된다.
  function avatarState(m) {
    var b = m.firstChild;
    var phase = m.getAttribute('data-phase');
    if (phase === 'code') return 'code';
    if (phase === 'web' && m.classList.contains('typing')) return 'web';   // 웹에서 찾거나 링크를 읽는 동안 캐릭터 화면에 지구
    if (m.querySelector && m.querySelector('.snd-card.playing')) return 'sound';
    var typing = m.classList.contains('typing') && b && !b.textContent;
    if (typing && phase === 'search') return 'search';
    if (m.getAttribute('data-won') && m.classList.contains('live')) return 'celebrate';
    var cos = m.getAttribute('data-costume');   // 스킬로 답하는 동안(기다림과 글이 나오는 중)만 그 스킬의 의상
    if (cos && TaloricSprite.STATES.indexOf(cos) >= 0 && (typing || m.classList.contains('live'))) return cos;
    if (typing) return 'think';
    if (m.classList.contains('unknown')) return 'unknown';
    // 근거 보기의 신뢰도를 표정으로(설정에서 끌 수 있다). 스위치를 바꾸면 다음 틱에 바로 반영된다.
    var face = m.getAttribute('data-face'), E = window.TaloricEvidence;
    var mc = activeId ? find(activeId) : null;
    if (face && !(mc && mc.meeting) && window.TaloricSprite && TaloricSprite.STATES.indexOf(face) >= 0 && E && E.faceOn && E.faceOn()) return face;   // AI 회의에는 표정을 넣지 않는다(회의 답에는 AI마다 근거가 없다)
    return 'idle';
  }
  // 일하는 모습(자료 검색·코드 실행·웹 검색·맡긴 일)이 나오는 동안 걸린 시간을 캐릭터 아래에 초 단위로 올리고, 끝나면 총 시간으로 멈춘다.
  var WORKING = { search: 1, code: 1, web: 1, bg: 1 };
  function isRun(m) { return m.classList.contains('typing') || m.classList.contains('live') || m.getAttribute('data-phase') === 'code'; }
  function trackTime(m, av, st) {
    var run = isRun(m), now = Date.now();
    if (!m._t0) { if (!(run && WORKING[st])) return; m._t0 = now; m._t1 = 0; }
    if (!m._t1 && !run) m._t1 = now;
    var sec = m._sec;
    if (!sec) {
      sec = m._sec = document.createElement('span');
      sec.className = 'spr-sec';
      sec.setAttribute('aria-hidden', 'true');
      m.classList.add('has-sec');
      m.appendChild(sec);
    }
    var t = TaloricSprite.fmtSec((m._t1 || now) - m._t0);
    if (sec.textContent !== t) sec.textContent = t;
  }
  function addAvatar(m) {
    if (!window.TaloricSprite) return;
    var av = document.createElement('span');
    av.className = 'spr sm';
    m.classList.add('has-spr');
    m.appendChild(av);
    // 끝난 때를 캐릭터 그림 갱신에 맡기면 탭이 뒤에 가 있는 동안 멈춰서, 돌아온 때가 끝난 시각이 된다(1분 답이 5분 25초로 보였다). 클래스가 바뀌는 순간에 끝 시각을 적는다.
    if (window.MutationObserver) new MutationObserver(function () { if (m._t0 && !m._t1 && !isRun(m)) m._t1 = Date.now(); }).observe(m, { attributes: true, attributeFilter: ['class', 'data-phase'] });
    TaloricSprite.mount(av, function () { var st = avatarState(m); trackTime(m, av, st); return st; }, 2.45);   // 1.4배(답을 읽기 전에 표정이 눈에 들어오게)
  }
  // 근거를 못 찾아 "모르겠어요"라고 답한 짧은 답: 점선 말풍선과 ? 표정. 출처가 붙은 답이나 긴 답은 해당하지 않는다.
  function unknownLike(text, hasSources) {
    var K = window.TaloricKnowledge, t = String(text || '');
    return !!(K && !hasSources && t.length <= 200 && K.declines(t));
  }
  function markUnknown(m) { m.classList.add('info', 'unknown'); }

  // 답 아래 출처 카드. 이 사이트와 한국어 위키백과 글의 주소만 링크로 만든다. 카드에는 종류 아이콘과 종류 이름, 제목, 라이선스(위키백과는 CC BY-SA 4.0)가 보인다.
  var SRC_URL = /^https:\/\/((www\.)?frenchfries777\.com\/|ko\.wikipedia\.org\/wiki\/|ko\.(wikibooks|wikiversity|wikisource)\.org\/wiki\/|opendict\.korean\.go\.kr\/dictionary\/view\?sense_no=\d+$|developer\.mozilla\.org\/ko\/docs\/[A-Za-z0-9_\-\/.:%()*]{1,200}$|ko\.react\.dev\/[A-Za-z0-9_\-\/]{0,200}$)/, SRC_LIC = /^[A-Za-z0-9가-힣 .,\-]{1,40}$/;
  var SRC_KINDS = ['site', 'game', 'tool', 'wp', 'dict', 'doc', 'help', 'web'], KIND_NAME = { site: '사이트 위키', game: '게임', tool: '도구', wp: 'Wikipedia', dict: '국어사전', doc: '개발 문서', wm: '위키 자료', help: '사용 안내', web: '웹' };
  // 출처 주소: 서고 글은 허용된 주소만, 웹에서 읽은 글(kind web)은 https 공개 이름이면 된다(js/web.js 가 같은 검사를 한다)
  function srcUrlOk(x) { var u = String(x && x.url || ''); return SRC_URL.test(u) || (x && x.kind === 'web' && !!window.TaloricWeb && !!TaloricWeb.safeUrl(u)); }
  var KIND_ICON = {
    site: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    game: '<rect x="2.5" y="7" width="19" height="11" rx="4"/><path d="M7 10.5v4M5 12.5h4"/><circle cx="16" cy="11.5" r=".9" fill="currentColor"/><circle cx="18.3" cy="14" r=".9" fill="currentColor"/>',
    tool: '<path d="M14.7 6.3a4 4 0 0 1-5.3 5.3L4 17l3 3 5.4-5.4a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    dict: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 12.5h4"/>',
    doc: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/>',
    wm: '<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.7M12 17h.01"/>',
    web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/><path d="M16.5 16.5l4 4"/>',
    wp: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>'
  };
  function webHost(u) { try { return new URL(String(u)).hostname.replace(/^www\./, '').slice(0, 40); } catch (e) { return '웹'; } }
  function srcKind(s) {
    if (SRC_KINDS.indexOf(s.kind) >= 0) return s.kind;
    return /^https:\/\/ko\.wikipedia\.org\//.test(String(s.url)) ? 'wp' : /^https:\/\/opendict\.korean\.go\.kr\//.test(String(s.url)) ? 'dict' : /^https:\/\/(developer\.mozilla\.org|ko\.react\.dev)\//.test(String(s.url)) ? 'doc' : /^https:\/\/ko\.(wikibooks|wikiversity|wikisource)\.org\//.test(String(s.url)) ? 'wm' : 'site';   // 종류가 안 적힌 옛 기록은 주소로 가린다
  }
  function kindIcon(kind) {
    var NS = 'http://www.w3.org/2000/svg', box = document.createElement('span'), svg = document.createElementNS(NS, 'svg');
    box.className = 'ic';
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = KIND_ICON[kind];   // 위의 고정 문자열만 넣는다
    box.appendChild(svg);
    return box;
  }
  // "내 활동 기록을 참고했어요" 한 줄(내 활동으로 답하기를 켜고 개인 질문을 했을 때만)
  function addActNote(node) {
    if (!node || node.querySelector('.act-note')) return;
    var n = document.createElement('div'); n.className = 'act-note'; n.textContent = '🎮 내 활동 기록을 참고했어요';
    node.appendChild(n);
  }
  function addSources(node, sources) {
    var row = document.createElement('div');
    row.className = 'sources cards';
    sources.forEach(function (s) {
      if (!s || !srcUrlOk(s)) return;
      var kind = srcKind(s), a;
      if (kind === 'site' || kind === 'game' || kind === 'tool' || kind === 'help') return;   // 내장 자료(사용 안내, 이 사이트, 게임 공략)는 출처로 안 보인다. 예전에 저장된 답도 같다
      a = document.createElement('a');
      a.className = 'source-chip card t-' + kind;
      a.href = window.TaloricHost ? window.TaloricHost.map(s.url) : s.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      var lic = typeof s.license === 'string' && SRC_LIC.test(s.license) ? s.license : '';
      a.title = String(s.title || s.url) + (lic ? ' (' + lic + ')' : '');
      var top = document.createElement('span'), kn = document.createElement('span'), tt = document.createElement('span'), ft = document.createElement('span'), l1 = document.createElement('span'), l2 = document.createElement('span');
      top.className = 'top'; kn.className = 'kind'; kn.textContent = KIND_NAME[kind];
      top.appendChild(kindIcon(kind)); top.appendChild(kn);
      tt.className = 'ttl'; tt.textContent = String(s.title || s.url).slice(0, 60);
      ft.className = 'lic';
      if (lic) l1.textContent = lic; else { l1.className = 'none'; l1.textContent = kind === 'web' ? webHost(s.url) : '자체 자료'; }
      l2.textContent = '↗'; l2.setAttribute('aria-hidden', 'true');
      ft.appendChild(l1); ft.appendChild(l2);
      a.appendChild(top); a.appendChild(tt); a.appendChild(ft);
      row.appendChild(a);
    });
    if (row.children.length) node.appendChild(row);
  }

  // 답 아래 👍/👎. 평가에 붙는 질문은 이 답 바로 앞의 사용자 말이다.
  function questionOf(msg) {
    for (var i = 0; i < convos.length; i++) {
      var k = convos[i].messages.indexOf(msg);
      if (k < 0) continue;
      for (var j = k - 1; j >= 0; j--) if (convos[i].messages[j].role === 'user') return convos[i].messages[j].text;
      return '';
    }
    return '';
  }
  // 다시 만들기: 지금 열린 대화의 마지막 답이고 바로 앞이 글만 있는 내 말일 때만(파일을 만들거나 일을 맡긴 답, 회의 답은 뺀다)
  function regenInfo(msg) {
    for (var i = 0; i < convos.length; i++) {
      var c = convos[i], k = c.messages.indexOf(msg);
      if (k < 0) continue;
      var u = c.messages[k - 1];
      if (c.id !== activeId || c.meeting || k !== c.messages.length - 1 || !u || u.role !== 'user' || !u.text || (u.files && u.files.length)) return null;
      if (msg.docs || msg.goalId || msg.act || msg.co || msg.ba || msg.snd || msg.quiz) return null;
      return { c: c, k: k, text: u.text };
    }
    return null;
  }
  function canRegen(msg) { return !busyNow && !!regenInfo(msg); }
  function regenAnswer(msg) {
    var A = window.TaloricAttach, r = regenInfo(msg);
    if (!r || busyNow || (A && A.count())) return false;
    r.c.messages.splice(r.k - 1, 2);   // 이 답과 그 질문을 빼고 같은 질문을 다시 보낸다(쓰던 입력칸 글은 그대로 돌려 둔다)
    var draft = input.value;
    input.value = r.text;
    send();
    input.value = draft; autosize();
    if (msg.fb && msg.fb.vote && window.TaloricFeedback && TaloricFeedback.retract) TaloricFeedback.retract(msg.id).catch(function () { /* 옛 평가가 남아도 새 답에는 영향 없다 */ });
    return true;
  }
  function addFeedback(node, msg) { if (window.TaloricFeedback) TaloricFeedback.render(node, msg, { question: questionOf, save: save, canRegen: canRegen, regen: regenAnswer }); }
  // 설정에서 "내가 남긴 평가 지우기"를 하면 이 브라우저 기록의 누른 표시도 지운다
  function clearVotes() { convos.forEach(function (c) { c.messages.forEach(function (m) { if (m.fb) { m.fb.vote = 0; m.fb.reason = null; } }); }); save(); showThread(); }

  function renderBot(b, t) { t = sysText(t); if (window.TaloricMarkdown) TaloricMarkdown.render(b, t); else b.textContent = t; }
  function scrollDown() { stage.scrollTop = stage.scrollHeight; }

  // 빈 화면 캐릭터 밑 한 줄: 고른 말투(인격)의 문구 중 무작위 하나. 대화가 시작되면 빈 화면째 숨겨진다.
  function paintHello() {
    var el = $('emptyHello'), P = window.TaloricPersona;
    if (!el || !P) return;
    el.textContent = P.hello();
    el.classList.remove('rise'); void el.offsetWidth; el.classList.add('rise');   // 열 때와 바뀔 때마다 아래에서 위로 올라온다
  }
  if (window.TaloricPersona) {
    window.addEventListener('taloric:persona', function () { if (!empty.hidden) paintHello(); });
    TaloricPersona.ready().then(function () { if (!empty.hidden) paintHello(); });
  }
  function showThread() {
    if (window.TaloricProjectsUI) TaloricProjectsUI.sync();   // 프로젝트 머리띠와 입력창 칩
    if (window.TaloricMeeting) TaloricMeeting.sync();   // AI 회의 머리띠와 입력창 칩
    if (window.TaloricShare) TaloricShare.refresh();   // 공유 버튼은 보는 대화가 바뀔 때마다 맞춘다
    cancelTyping();
    cancelAsk();   // 확인 카드가 떠 있었다면 닫는다(대화 화면을 새로 그리므로)
    if (window.TaloricFolderUI) TaloricFolderUI.cancel();   // 진행 중이던 폴더 작업과 승인 카드는 대화를 옮기면 닫는다
    thread.textContent = '';
    var c = activeId && find(activeId);
    if (!c || !c.messages.length) {
      empty.hidden = false;
      paintHello();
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
    if (window.TaloricProjectsUI) TaloricProjectsUI.leave(); if (window.TaloricSkillsUI) TaloricSkillsUI.leave();   // 열려 있던 프로젝트 화면은 닫는다
    if (window.TaloricMeeting) TaloricMeeting.leave();
    showThread();
    renderHistory();
    input.focus({ preventScroll: true });
  }

  function newConvo() {
    if (activeId) memExtract(find(activeId));
    activeId = null;
    if (window.TaloricProjectsUI) TaloricProjectsUI.leave(); if (window.TaloricSkillsUI) TaloricSkillsUI.leave();
    if (window.TaloricMeeting) TaloricMeeting.leave();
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
      node.classList.remove('live');
      bubble.textContent = full;
      c.messages.push({ role: 'bot', text: full, ts: Date.now() });
      c.updated = Date.now();
      save();
      renderHistory();
      scrollDown();
    };
    node.classList.add('live');   // 글을 쓰는 동안은 끝에 깜빡이는 블록 커서가 붙는다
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
  // 자주 찾는 자료(js/custommat.js): 같은 때에, 아직 안 본 말에 사용자 질문과 AI 답이 있으면 한 번 뽑는다(켜 둔 로그인 사용자만, 기본 켜짐). 저장했다고 알리지 않는다.
  function custExtract(c) {
    var Cu = window.TaloricCustom;
    if (!Cu || !c || !Cu.want() || busyNow) return;
    var fresh = c.messages.slice(c.cuN || 0).filter(function (m, i, a) { return !(m.act) && !(m.ba) && !(m.co) && !(m.role === 'user' && a[i + 1] && (a[i + 1].act || a[i + 1].ba || a[i + 1].co)); });
    var from = c.cuN || 0;
    if (!fresh.some(function (m) { return m.role === 'user'; }) || !fresh.some(function (m) { return m.role === 'bot'; })) return;
    c.cuN = c.messages.length; save();
    Cu.extract(fresh).then(function (r) { if (r === null) { c.cuN = from; save(); } }).catch(function () { c.cuN = from; save(); });
  }
  function memExtract(c) {
    custExtract(c);
    var M = window.TaloricMemory;
    if (!M || !c || !M.canSave() || busyNow) return;
    var pc = window.TaloricProjects && TaloricProjects.forConv(c);
    if (pc && !pc.memory) return;   // 기억을 안 쓰기로 한 프로젝트의 대화는 기억으로 저장하지 않는다
    // 내 활동 기록을 쓴 답과 그 질문은 기억 후보에서 뺀다(게임 기록이 "사실"로 굳지 않게)
    var fresh = c.messages.slice(c.memN || 0).filter(function (m, i, a) { return !(m.act) && !(m.ba) && !(m.co) && !(m.role === 'user' && a[i + 1] && (a[i + 1].act || a[i + 1].ba || a[i + 1].co)); });
    var from = c.memN || 0, users = fresh.filter(function (m) { return m.role === 'user'; }).length;
    if (users < 2) return;
    c.memN = c.messages.length; save();   // 같은 말을 두 번 보내지 않게 먼저 표시한다
    M.extract(fresh).then(function (r) {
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
    // "게임 곁에서 훈수해 줘" 같은 말은 AI 를 부르지 않고 게임 곁 판을 연다(js/gamebuddy.js)
    var GB = window.TaloricGameBuddy;
    if (GB && GB.enabled() && !att.length && GB.intent(text)) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); autosize(); if (window.TaloricAsk) TaloricAsk.drop(); GB.open(GB.gameOf(text)); return; }
    var c = activeId && find(activeId);
    if (!c) {
      c = { id: uid(), title: '', updated: Date.now(), messages: [] };
      // 프로젝트 페이지에서 보낸 첫 말이면 그 프로젝트 안의 새 대화가 된다
      var PU0 = window.TaloricProjectsUI, pid0 = PU0 && PU0.mode() === 'page' ? PU0.pageId() : '';
      if (pid0 && window.TaloricProjects && TaloricProjects.find(pid0)) c.projectId = pid0;
      if (window.TaloricMeeting && TaloricMeeting.pending()) c.meeting = true;   // 회의 화면에서 보낸 첫 말이면 회의 대화가 된다
      convos.unshift(c);
      activeId = c.id;
    }
    if (window.TaloricMeeting) TaloricMeeting.leave();
    if (window.TaloricProjectsUI) TaloricProjectsUI.leave(); if (window.TaloricSkillsUI) TaloricSkillsUI.leave();
    cancelTyping();
    cancelAsk();   // 확인 카드에 답하지 않고 새 말을 보내면 그 카드는 닫는다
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
    // 사이트에서 고른 글이 카드로 붙어 있으면 이 말에 싣는다(이 탭의 메모리에만, 저장 안 함)
    var pickQ = window.TaloricAsk && !att.length ? (TaloricAsk.enabled() ? TaloricAsk.take() : (TaloricAsk.drop(), null)) : null;
    if (window.TaloricAsk && att.length) TaloricAsk.drop();   // 파일을 붙여 보낸 말에는 고른 글 카드를 싣지 않으니, 남지 않게 지운다
    if (pickQ) Object.defineProperty(msg, 'quote', { value: pickQ, writable: true, enumerable: false });
    c.messages.push(msg);
    c.updated = Date.now();
    save();
    clearTimeout(memTimer);
    memTimer = setTimeout(function () { memExtract(find(c.id)); }, 30 * 60 * 1000);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));   // 서고 자동완성 목록 등 입력창 곁에 떠 있던 것도 함께 닫힌다
    autosize();
    empty.hidden = true;
    thread.hidden = false;
    // 진행 중이던 답변 버블이 있으면 다시 그린 뒤 이어 붙인다
    thread.textContent = '';
    c.messages.forEach(function (m) { addBubble(m.role, m.text, m); });
    scrollDown();
    renderHistory();
    // 폴더가 연결됐거나 사진·파일을 붙였으면 진짜 AI 요청(agent.step)으로 보낸다
    // 지식 검색(AI 길)이 켜져 있으면 개그 부탁인지는 AI 가 정한다(개그 은행 개그를 재료로 건넨다). AI 길이 꺼졌을 때만 코드가 짧은 부탁을 잡아 은행에서 바로 답한다.
    var jokeAsk = !!(window.TaloricJokes && TaloricJokes.isRequest(text)) && !(window.TaloricKnowledge && TaloricKnowledge.enabled());
    // 지식 검색이 켜져 있으면 개그 부탁이 아닌 질문도 진짜 AI 요청으로 보낸다(자료를 찾아 붙인다)
    var useKnowledge = !!(window.TaloricKnowledge && TaloricKnowledge.enabled() && !jokeAsk);
    var inProject = !!(window.TaloricProjects && TaloricProjects.forConv(c));   // 프로젝트 안의 대화는 지침과 자료를 붙여 진짜 AI 요청으로 보낸다
    var go = function () {
      var useSkill = !!(window.TaloricSkills && !(window.TaloricOps && TaloricOps.wants(text)) && TaloricSkills.wants(c, text));   // 스킬을 골랐거나 하이쿠가 질문에 맞다고 고르면 진짜 AI 요청으로 보낸다(꺼져 있으면 항상 false)
      if (window.TaloricFolderUI && (att.length || (window.TaloricCsv && TaloricCsv.has(c)) || (window.TaloricPdf && TaloricPdf.has(c)) || TaloricFolderUI.active() || useKnowledge || inProject || useSkill || c.meeting)) { TaloricFolderUI.handle(c); return; }
      replyWithJoke(c, jokeAsk);
    };
    // 어느 기능으로 갈지는 하이쿠가 고른다(js/router.js). 글자 규칙은 후보만 모은다: 브라우저 동작("다크 모드로 바꿔 줘", "답 파일로 내려받아 줘"), 큰 부탁 확인("이렇게 이해했어요" 카드), 내 스킬 자동 붙이기, 그 밖의 기능들.
    // 하이쿠가 거절하거나 실패하면 'chat' 이라 평소 대화로 간다. 라우터가 없으면(시험) 예전 규칙 그대로.
    // 큰 부탁(폴더 고치기, 파일 만들기, 감시, 목표)은 시작하기 전에 "이렇게 이해했어요"를 보여 주고 허락을 받는다. 사진·파일을 붙인 말과 개그 부탁은 묻지 않는다.
    // 브라우저 동작 명령은 카드를 보여 주고 [실행]을 누르면 이 기기에서 바로 한다. AI를 부르지 않는다.
    var RT = window.TaloricRouter, skipRoute = !!(att.length || jokeAsk);
    // 사장님이 적어 둔 답변 예시(js/examples.js): 사용자가 고른 모델이 같은 상황인지 먼저 정한다. 맞으면 그 답을 글자 그대로 하고 끝, 아니거나 실패하면 아래 평소 길. 예시가 없으면 아무것도 안 한다.
    // 예시는 이 대화에서 그 입력을 처음 물었을 때만 쓴다: 앞서 예시로 답했거나 같은 말을 이미 한 입력은 후보에서 뺀다
    var exUsed = [];
    if (window.TaloricExamples) { var EXN = TaloricExamples.norm; c.messages.slice(0, -1).forEach(function (m) { var k = m.role === 'user' ? m.text : m.exi; if (k) exUsed.push(EXN(k)); }); }
    var exPick = !att.length && !jokeAsk && window.TaloricExamples && TaloricExamples.count() > 0 ? TaloricExamples.pick(text, RT && RT.recent ? RT.recent(c.messages) : '', undefined, exUsed).catch(function () { return 0; }) : Promise.resolve(0);
    exPick.then(function (exN) {
    var exA = exN ? TaloricExamples.answer(exN) : '';
    if (exA) { runExample(c, exA, TaloricExamples.input(exN)); return; }
    var decide = RT ? (skipRoute ? Promise.resolve('chat') : RT.route(text, c.messages, null, { mode: 'new', conv: c })) : Promise.resolve(null);
    decide.then(function (r) { return r; }, function () { return 'chat'; }).then(function (r) {
      var legacy = r === null;
      if (window.TaloricSkills && TaloricSkills.decide && RT) TaloricSkills.decide(text, RT.skillId(r));
      var ba = !att.length && !jokeAsk && (legacy || r === 'browser') ? browserPlan(c, msg, text) : null;
      if (ba) { runBrowser(c, ba); return; }
      if (r === 'follow' && !att.length && window.TaloricFollow) { runFollow(c, text); return; }
      if (!att.length && window.TaloricImage && (r === 'image' || ((r === 'chat' || r === 'wiki' || r === 'web' || r === 'smalltalk') && TaloricImage.insist && TaloricImage.insist(text, c.messages)))) { runImage(c, text); return; }   // 분명한 그림 부탁("그리라고", 그림 이야기 중 "픽셀아트로")은 라우터가 잘못 골라도 그림으로
      if (r === 'research' && !att.length && window.TaloricResearch) { runResearch(c, text); return; }
      if (r === 'meeting' && !c.meeting && !att.length && window.TaloricMeeting && TaloricMeeting.available()) { moveToMeeting(c, msg, text); return; }   // 회의를 시키는 말은 이 대화에 섞지 않고 새 회의 대화로 옮겨 시작한다
      if (r === 'projstate' && !att.length && window.TaloricProjState) { runProjState(c, text); return; }
      var plan = !att.length && !jokeAsk && (legacy || r === 'confirm') ? planOf(text, c) : null;
      if (plan) { confirmPlan(c, msg, text, plan, go); return; }
      go();
    });
    });
  }

  // ---- 답변 예시(js/examples.js): 같은 상황의 예시 답을 그대로 보여 준다. 자료 검색도 AI 답도 거치지 않는다 ----
  // 진짜 답처럼 보이게: 생각하는 말풍선을 잠깐 보이고(상태줄도 평소 답과 같은 것), 글은 모델이 쓰듯 덩어리로 나온다.
  function runExample(c, text, exi) {
    var wait = activeId === c.id ? addBubble('bot', '') : null, bubble = wait && wait.firstChild, status = null;
    var finish = function () {
      if (status) { status.stop(); status = null; }
      if (wait && wait.parentNode) wait.parentNode.removeChild(wait);
      busyNow = false; autosize();
      var m = persist(c, 'bot', text); if (exi) { m.exi = exi; save(); }
      if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
      renderHistory();
    };
    if (!wait) { finish(); return; }
    busyNow = true; autosize();
    wait.classList.add('typing');
    var K = window.TaloricKnowledge, kb = !!(K && K.enabled());
    if (kb && window.TaloricStatus) { wait.setAttribute('data-phase', 'search'); status = TaloricStatus.attach(bubble, { category: 'wiki', memory: false, reduce: false }); } else bubble.setAttribute('data-label', kb ? '위키에서 찾는 중…' : '생각하는 중…');
    scrollDown();
    var think = 900 + Math.random() * 1500 + Math.min(1200, text.length * 12);
    setTimeout(function () {
      if (status) { status.stop(); status = null; }
      wait.removeAttribute('data-phase'); wait.classList.remove('typing'); wait.classList.add('live');
      var i = 0;
      (function step() {
        i = Math.min(text.length, i + 2 + Math.floor(Math.random() * 5));
        renderBot(bubble, text.slice(0, i)); scrollDown();
        if (i >= text.length) { setTimeout(finish, 120); return; }
        setTimeout(step, 30 + Math.random() * 60 + (/[.,!?~ㅋ]$/.test(text.slice(0, i)) ? 180 : 0));
      })();
    }, think);
  }
  // ---- 지켜보기(js/follow.js): 말로 걸고, 보고, 멈추고, 프로젝트로 옮긴다. 하이쿠가 무엇을 지켜볼지 목록 중에서 고른다 ----
  function runFollow(c, text) {
    busyNow = true; autosize();
    TaloricFollow.run(c, text).then(function (reply) {
      busyNow = false; autosize();
      var m = persist(c, 'bot', reply);
      if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
      renderHistory();
    });
  }
  // ---- 프로젝트 상태판(js/projstate.js): 프로젝트 안 대화에서 "여기까지 정리해 줘"라고 하면 상태판에 적고 한 줄로 알린다 ----
  function runProjState(c, text) {
    busyNow = true; autosize();
    TaloricProjState.run(c, text).then(function (reply) {
      busyNow = false; autosize();
      var m = persist(c, 'bot', reply);
      if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
      renderHistory();
    });
  }
  // ---- 깊게 조사해 오기(js/research.js): 맡겨 두는 일로 돌리고 짧은 답만 바로 한다. 보고서는 끝나면 이 대화에 온다 ----
  function runResearch(c, text) {
    TaloricResearch.start(c, text).then(function (reply) {
      var m = persist(c, 'bot', reply);
      if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
      renderHistory();
    });
  }
  // ---- 그림 만들기(js/imagegen.js): 몇 초 걸리니 기다리는 말풍선을 보이고, 끝나면 그림 카드를 붙인다 ----
  function runImage(c, text) {
    busyNow = true; autosize();
    var wait = activeId === c.id ? addBubble('bot', '') : null;
    if (wait) { wait.classList.add('typing'); if (wait.firstChild && wait.firstChild.setAttribute) wait.firstChild.setAttribute('data-label', '추상적으로 생각하는 중'); scrollDown(); }
    var IMG_STAGE = { think: '추상적으로 생각하는 중', brush: '붓을 드는 중', canvas: '캔버스를 꺼내는 중' };   // 그림 상태줄: 설명 쓰는 중 → 서버에 시킨 때 → 조금 더 기다릴 때
    TaloricImage.run(c, text, undefined, function (n) { if (wait && wait.parentNode && wait.firstChild && wait.firstChild.setAttribute && IMG_STAGE[n]) wait.firstChild.setAttribute('data-label', IMG_STAGE[n]); }).then(function (r) {
      busyNow = false; autosize();
      if (wait && wait.parentNode) wait.parentNode.removeChild(wait);
      var m = persistBA(c, r.text);
      if (r.im) m.im = r.im;
      save();
      if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
      renderHistory();
    });
  }
  // ---- 브라우저 동작 명령(js/browser-actions.js) ----
  function browserPlan(c, msg, text) {
    var B = window.TaloricBrowserActions;
    if (!B || !B.enabled()) return null;
    var a = B.parse(text);
    return a ? B.prepare(a, B.env(B.contextOf(c.messages, msg))) : null;
  }
  function persistBA(c, text) {
    var m = { role: 'bot', text: String(text).slice(0, MAX_TEXT), ts: Date.now(), ba: 1 };
    if (c.messages.length >= MAX_MSGS) c.messages.splice(0, 2);
    c.messages.push(m); c.updated = Date.now(); save();
    return m;
  }
  function openPanel(name) {
    var S = window.TaloricSettings;
    function tab(title) { if (!S) return false; closeDrawer(); return S.go(title); }
    if (name === 'settings') { if (!S) return false; closeDrawer(); S.open(); return true; }
    if (name === 'activity') return tab('활동 기록');
    if (name === 'look') return tab('화면');
    if (name === 'memory') { if (window.TaloricMemoryUI && TaloricMemoryUI.open) { closeMenu(); closeDrawer(); TaloricMemoryUI.open(); return true; } return tab('기억'); }
    var btn = name === 'watch' ? watchBtnEl : name === 'folder' ? folderBtnEl : null;
    if (!btn || btn.hidden || btn.classList.contains('locked')) return false;   // locked: 로그인 전 자물쇠 메뉴
    closeMenu(); closeDrawer(); btn.click();
    return true;
  }
  function runBrowser(c, p) {
    var B = window.TaloricBrowserActions, fired = false;
    var host = { scroll: function (to) { stage.scrollTo ? stage.scrollTo({ top: to === 'top' ? 0 : stage.scrollHeight, behavior: 'smooth' }) : (stage.scrollTop = to === 'top' ? 0 : stage.scrollHeight); },
      newChat: function () { fired = true; newConvo(); }, panel: openPanel };
    if (p.info || p.immediate) {   // 카드 없이 바로 답한다(안내, 이미 그런 상태, 읽기 멈추기)
      (p.info ? Promise.resolve({ ok: true, text: p.info }) : B.exec(p.plan, {}, host)).then(function (r) {
        var m = persistBA(c, r.text);
        if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
        renderHistory();
      });
      return;
    }
    var h = B.ask({ thread: thread, scroll: scrollDown }, p.card, function (choice) { return B.exec(p.plan, { choice: choice }, host); });
    pendingAsk = h;
    h.promise.then(function (r) {
      if (pendingAsk === h) pendingAsk = null;
      if (r.res === 'ok') persistBA(c, r.result.text);
      else if (r.res === 'no') persistBA(c, '취소했어요. 아무것도 하지 않았어요.');
      else if (fired) persistBA(c, '새 대화를 열었어요.');   // 새 대화로 옮기면서 카드가 닫힌 경우
      renderHistory();
    });
  }

  // ---- 큰 부탁 확인(js/intent.js) ----
  var pendingAsk = null;
  function cancelAsk() { if (pendingAsk) { var p = pendingAsk; pendingAsk = null; p.cancel(); } }
  function prevUserText(c) {   // 방금 말 바로 앞의 사용자 말(방금 말은 맨 끝에 이미 들어 있다)
    for (var i = c.messages.length - 2; i >= 0; i--) if (c.messages[i].role === 'user' && c.messages[i].text) return c.messages[i].text;
    return '';
  }
  function planOf(text, c) {
    var G = window.TaloricGoalsUI, I = window.TaloricIntent, g = G && G.detect(text);
    if (g) return g;   // 목표 만들기는 AI를 한 번 부르니 끄는 스위치와 상관없이 항상 먼저 묻는다
    if (!I || !I.enabled()) return null;
    return I.check(text, { folder: !!(window.TaloricFolderUI && TaloricFolderUI.active()), watch: watchReady(), prev: c ? prevUserText(c) : '' });
  }
  function confirmPlan(c, msg, text, plan, go) {
    var h = TaloricIntent.ask({ thread: thread, scroll: scrollDown }, plan);
    pendingAsk = h;
    h.promise.then(function (r) {
      if (pendingAsk === h) pendingAsk = null;
      if (r === 'ok') {
        if (plan.kind === 'goal') window.TaloricGoalsUI.run(c, plan);
        else if (plan.kind === 'watch' && fillWatch(c, plan, text)) return;
        else go();
      } else if (r === 'edit') editBack(c, msg, text);
    });
  }
  // 회의를 시키는 말: 방금 말을 지금 대화에서 빼고(방금 만든 빈 대화면 그 대화도 지우고) 새 회의 대화를 열어 거기서 회의를 시작한다. 지금 대화는 그대로 남는다.
  function moveToMeeting(c, msg, text) {
    var i = c.messages.lastIndexOf(msg);
    if (i >= 0) c.messages.splice(i, 1);
    if (!c.messages.length) { convos = convos.filter(function (x) { return x !== c; }); if (window.TaloricChatSync) TaloricChatSync.removed(c.id); }
    var t = String(text).replace(/\s+/g, ' ').trim(), m2 = { id: uid(), title: t.length > 30 ? t.slice(0, 30) + '…' : t, updated: Date.now(), messages: [msg], meeting: true };
    convos.unshift(m2);
    if (c.messages.length) memExtract(c);
    activeId = m2.id;
    save();
    showThread();
    renderHistory();
    if (window.TaloricFolderUI) TaloricFolderUI.handle(m2); else replyWithJoke(m2, false);
  }
  // [수정]: 방금 보낸 말을 대화에서 빼고 입력창에 되돌려 놓는다
  function editBack(c, msg, text) {
    var i = c.messages.lastIndexOf(msg);
    if (i >= 0) c.messages.splice(i, 1);
    if (!c.messages.length) { convos = convos.filter(function (x) { return x !== c; }); if (activeId === c.id) activeId = null; if (window.TaloricChatSync) TaloricChatSync.removed(c.id); }
    save();
    showThread();
    renderHistory();
    input.value = text;
    autosize();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  // 감시: 감시 화면을 열고 주소와 조건을 미리 적어 둔다(만들기는 사용자가 "감시 시작"을 눌러야 한다)
  // 감시 단추는 로그인 전에도 자물쇠가 붙어 보이므로(js/locked.js), "쓸 수 있는가"는 보이는 것만으로 알 수 없다
  function watchReady() { return !!(watchBtnEl && !watchBtnEl.hidden && !watchBtnEl.classList.contains('locked')); }
  function fillWatch(c, plan, text) {
    var panel = $('watchPanel'), u = $('wUrl'), t = $('wIntent');
    if (!watchReady() || !panel || !u || !t) return false;
    u.value = plan.url; t.value = text.slice(0, 300);
    closeDrawer();
    persist(c, 'bot', '감시 화면에 주소와 조건을 적어 뒀어요. 맞는지 보고 "감시 시작"을 눌러 주세요.');
    showThread();
    renderHistory();
    if (panel.hidden) watchBtnEl.click();
    return true;
  }

  // ---- 입력창 ----
  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 168) + 'px';
    var A = window.TaloricAttach;
    sendBtn.disabled = (!input.value.trim() && !(A && A.count())) || busyNow || !!(A && A.busy());
    if (window.TaloricVoice && TaloricVoice.sync) TaloricVoice.sync();   // 입력이 비면 보내기 자리가 마이크가 된다(js/voice.js)
  }

  input.addEventListener('input', autosize);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      send();
    }
  });
  composer.addEventListener('submit', function (e) { e.preventDefault(); if (window.TaloricVoice && TaloricVoice.tap && TaloricVoice.tap()) return; send(); });
  newBtn.addEventListener('click', function () { newConvo(); closeDrawer(); });

  // ---- 사이드바 접기/펴기(컴퓨터 화면): 접은 상태는 이 브라우저에 기억한다. 폰은 서랍이라 접기 버튼이 없다 ----
  var foldBtn = $('foldBtn'), SB_KEY = 'taloric.v1.sidebar';
  function setRail(on, remember) {
    app.classList.toggle('railed', !!on);
    if (foldBtn) {
      foldBtn.setAttribute('aria-expanded', String(!on));
      foldBtn.setAttribute('aria-label', on ? '사이드바 펼치기' : '사이드바 접기');
      foldBtn.title = on ? '사이드바 펼치기' : '사이드바 접기';
    }
    if (remember) { try { localStorage.setItem(SB_KEY, on ? 'rail' : 'open'); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }
  }
  if (foldBtn) {
    foldBtn.addEventListener('click', function () { setRail(!app.classList.contains('railed'), true); });
    try { setRail(localStorage.getItem(SB_KEY) === 'rail', false); } catch (e) { /* 기본: 펼침 */ }
  }
  if (window.TaloricAttach) TaloricAttach.onChange(autosize);

  // ---- 설정 창(js/settings.js 가 열고 닫는다) ----
  function closeMenu() { if (window.TaloricSettings) TaloricSettings.close(); }   // 내 기억 화면이 열기 전에 설정 창을 닫는 창구
  document.addEventListener('settings:open', function () { closeDrawer(); });   // 폰에서는 서랍을 먼저 닫는다
  document.addEventListener('settings:close', resetConfirms);
  var watchBtnEl = $('watchBtn'), folderBtnEl = $('folderBtn');   // 감시와 폴더 화면을 여는 단추(글로 부르는 열기에서 쓴다)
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
    if (window.TaloricChatSync) TaloricChatSync.cleared();
    save();
    showThread();
    renderHistory();
    if (window.TaloricSettings) TaloricSettings.close();
  });

  // ---- 로그인. 들어가는 화면은 하나(js/login-ui.js)고, 여기는 버튼과 이름·사진 표시만 맡는다 ----
  var loginBtn = $('loginBtn'), acctNote = $('acctNote'), loginTitle = $('loginTitle');
  var acctWho = $('acctWho'), acctAv = $('acctAv'), acctName = $('acctName'), acctKind = $('acctKind');
  var sideWho = $('sideWho'), sideAv = $('sideAv'), sideName = $('sideName'), sideLogin = $('sideLogin'), topLogin = $('topLogin');
  var NOTE_DEFAULT = acctNote.textContent, TITLE_DEFAULT = loginTitle.textContent;

  // 사진이 있으면 사진, 없거나 못 불러오면 닉네임 첫 글자를 사진 색 위에 얹는다
  function paintAv(box, st) {
    box.textContent = '';
    box.style.background = st.bg || '';
    var F = window.TaloricFF, init = F ? F.initial(st.name) : '?';
    function letter() { box.textContent = init; box.style.background = st.bg || ''; box.style.color = st.color || ''; }
    if (st.avatar) {
      var img = document.createElement('img');
      img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', function () { box.textContent = ''; letter(); });
      img.src = st.avatar;
      box.appendChild(img);
    } else letter();
  }

  function paintAcct() {
    var A = window.TaloricAuth, st = A ? A.state() : {};
    var on = !!st.signedIn;
    loginBtn.textContent = on ? '로그아웃' : '로그인';
    loginBtn.classList.toggle('pri', !on);
    loginTitle.textContent = on ? '로그아웃' : TITLE_DEFAULT;
    acctNote.textContent = on ? '' : NOTE_DEFAULT;
    acctWho.hidden = !on || !st.name;
    sideWho.hidden = !on || !st.name;
    sideLogin.hidden = on; topLogin.hidden = on;
    if (on && st.name) {
      acctName.textContent = st.name; sideName.textContent = st.name;
      acctKind.textContent = st.ff ? 'Frenchfries777 계정' : '';
      sideWho.setAttribute('aria-label', st.name + ' 계정 설정');
      paintAv(acctAv, st); paintAv(sideAv, st);
    }
  }
  function openLogin(reason) { if (window.TaloricLogin) TaloricLogin.open({ reason: reason || '' }); }
  loginBtn.addEventListener('click', function () {
    var A = window.TaloricAuth;
    if (!A) return;
    if (A.state().signedIn) { (window.TaloricChatSync ? TaloricChatSync.logout(A) : A.logout()).catch(function () { acctNote.textContent = '로그아웃하지 못했어요. 잠시 뒤에 다시 해 주세요.'; }); return; }
    openLogin();
  });
  [sideLogin, topLogin].forEach(function (b) { b.addEventListener('click', function () { closeDrawer(); openLogin(); }); });
  sideWho.addEventListener('click', function () { if (window.TaloricSettings) TaloricSettings.open(); });
  // ---- 계정 저장(js/chatsync.js)이 쓰는 창구: 서버에서 받은 대화를 같은 거름망으로 걸러 끼우고, 서버에서 사라진 대화를 치운다.
  // 지금 보는 대화는 답을 쓰는 동안 건드리지 않고 건너뛴다(건너뛴 번호를 돌려주면 다음에 다시 시도한다). 이 길로 바뀐 것은 다시 서버로 올리지 않는다(save(true)).
  function syncApply(ch) {
    var skipped = [], changed = false, reshow = false;
    (ch.upsert || []).forEach(function (raw) {
      if (!validConvo(raw)) return;
      var cc = cleanConvo(raw);
      if (!cc.messages.length) return;
      var cur = find(cc.id);
      if (cur && cur.id === activeId && busyNow) { skipped.push(cc.id); return; }
      cc.memN = cc.messages.length;   // 받은 대화는 이 기기에서 기억으로 다시 뽑지 않는다
      cc.cuN = cc.messages.length;   // 자주 찾는 자료도 같은 이유로
      if (cur) {
        cur.title = cc.title; cur.meeting = cc.meeting; cur.projectId = cc.projectId; cur.updated = cc.updated; cur.memN = cc.memN; cur.cuN = cc.cuN;
        cur.messages = TaloricChatSync.mergeMessages(cur.messages, cc.messages);
        if (cur.id === activeId) reshow = true;
      } else convos.push(cc);
      changed = true;
    });
    (ch.drop || []).forEach(function (id) {
      if (id === activeId && !ch.force) { skipped.push(id); return; }
      var n = convos.length;
      convos = convos.filter(function (c) { return c.id !== id; });
      if (convos.length !== n) { changed = true; if (id === activeId) { activeId = null; reshow = true; } }
    });
    if (changed) { save(true); if (reshow) showThread(); renderHistory(); }
    return skipped;
  }
  document.addEventListener('taloric:shares', renderHistoryList);
  if (window.TaloricChatSync) TaloricChatSync.attach({ list: function () { return convos; }, apply: syncApply });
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
  // 대화에서 사용자가 마지막으로 한 말(프로젝트가 일반 대화의 진행을 알 때 쓴다). 파일을 붙인 말은 뺀다.
  function lastAsk(c) {
    for (var i = c.messages.length - 1; i >= 0; i--) { var m = c.messages[i]; if (m.role === 'user' && m.text && !(m.files && m.files.length)) return String(m.text).replace(/\s+/g, ' ').slice(0, 80); }
    return '';
  }
  function persist(c, role, text, sources, docs, evidence, act, goalId, meta, skills) {
    if (c.messages.length >= MAX_MSGS) c.messages.splice(0, 2);
    var m = { role: role, text: String(text).slice(0, MAX_TEXT), ts: Date.now() };
    if (docs && docs.length) m.docs = docs;
    if (act) m.act = 1;   // 내 활동 기록을 쓴 답: 다시 열어도 표시하고, 기억 자동 저장에서 뺀다
    if (sources && sources.length) m.sources = sources.slice(0, 5).map(function (x) { var y = { title: String(x.title || '').slice(0, 120), url: String(x.url || '').slice(0, 300) }; if (typeof x.license === 'string' && SRC_LIC.test(x.license)) y.license = x.license; if (SRC_KINDS.indexOf(x.kind) >= 0) y.kind = x.kind; return y; });
    if (evidence && window.TaloricEvidence) { var ev = TaloricEvidence.sanitize(evidence); if (ev) m.evidence = ev; }
    if (goalId && GOAL_ID.test(goalId)) m.goalId = goalId;
    // AI 가 한 답에만 평가 번호를 붙인다(공지·저장 알림에는 안 붙인다)
    if (meta && window.TaloricFeedback) { var fb = TaloricFeedback.sanitize(meta); if (fb) { m.id = uid(); m.fb = fb; } }
    if (skills && window.TaloricSkills) { var sk = TaloricSkills.cleanSummary(skills); if (sk) m.skills = sk; }
    c.messages.push(m);
    c.updated = Date.now();
    save();
    return m;
  }
  // 소리 카드: 만든 데이터를 답에 붙이거나(idx 없음), 사용자가 카드에서 고친 데이터로 바꾼다(idx 번째)
  function setSnd(msg, idx, d) {
    if (!msg) return;
    if (typeof idx !== 'number') { if (Array.isArray(d) && d.length) msg.snd = d; else delete msg.snd; }
    else if (msg.snd && msg.snd[idx]) msg.snd[idx] = d;
    save();
  }
  // 파일 카드 하나를 지운다(활동 기록의 되돌리기). 내용도 비우고, 보이는 대화면 다시 그린다. 지울 게 없으면 false.
  function removeDoc(convId, ts, name) {
    var c = find(convId), hit = false;
    if (!c) return false;
    c.messages.forEach(function (m) {
      if (m.ts !== ts || !Array.isArray(m.docs)) return;
      m.docs.forEach(function (d) { if (d.name === name && !d.gone) { d.text = ''; d.gone = true; d.removed = true; hit = true; } });
    });
    if (!hit) return false;
    save();
    if (activeId === convId) showThread();
    return true;
  }
  window.TaloricApp = {
    closeMenu: closeMenu, thread: thread, empty: empty, addBubble: addBubble, addSources: addSources, renderBot: renderBot, unknownLike: unknownLike, markUnknown: markUnknown, scrollDown: scrollDown, renderHistory: renderHistory,
    setBusy: function (b) { busyNow = !!b; autosize(); },
    persistBot: function (c, text, sources, docs, evidence, act, meta, skills) { return persist(c, 'bot', text, sources, docs, evidence, act, null, meta, skills); }, removeDoc: removeDoc, setSnd: setSnd,
    setPersona: function (msg, id) { if (msg && id && id !== 'lunes') { msg.pe = id; save(); } },   // 어느 말투로 한 답인지 표시(다른 말투로 바꾼 뒤 그 말투가 이어지지 않게 agent.history 가 쓴다)
    setPdf: function (msg, info) { if (msg && info) Object.defineProperty(msg, 'pdfMem', { value: info, writable: true, enumerable: false }); },   // 쪽수 인용 정보(PDF 파일 조각이 들어 있어 저장하지 않고 이 탭의 메모리에만 둔다)
    setCoach: function (msg, on) { if (msg && on) { msg.co = 1; save(); } },   // 코치 카드가 붙은 답에 표시(기억·회의·공유·동기화에서 뺀다)
    resend: function (t) { if (busyNow || !t) return false; input.value = String(t).slice(0, MAX_TEXT); send(); return true; },   // 연동·켜기를 마친 뒤 같은 질문을 다시 보낸다
    setQuiz: function (msg, z) { var k = window.TaloricQuiz && TaloricQuiz.clean(z); if (msg && k) { msg.quiz = k; save(); } },   // 복습 퀴즈 정답표를 저장된 답에 붙인다
    setCalc: function (msg, card) { var k = window.TaloricCalc && TaloricCalc.clean(card); if (!msg || !k) return; if (k.priv) { Object.defineProperty(msg, 'calcMem', { value: k, writable: true, enumerable: false }); return; } msg.calc = k; save(); },   // 계산 카드를 저장된 답에 붙인다
    persistGoal: function (c, text, goalId) { return persist(c, 'bot', text, null, null, null, null, goalId); },   // 목표 체크리스트 카드가 붙는 답
    isActive: function (c) { return !!c && c.id === activeId; },
    // 프로젝트 화면이 쓰는 창구: 대화 목록(내용 없이), 열린 대화, 대화 열기, 프로젝트 페이지에서 새 대화 자리 만들기
    convs: function () { return convos.map(function (c) { return { id: c.id, title: c.title, updated: c.updated, projectId: c.projectId || '', n: c.messages.length, meeting: !!c.meeting, last: lastAsk(c) }; }); },
    // 맡겨 둔 일(js/jobs.js)과 프로젝트 화면이 쓰는 창구: 대화 하나에 결과 글 붙이기, 일반 대화를 프로젝트로 옮기기(또는 꺼내기), 프로젝트 밖에 새 일반 대화 만들기
    persistTo: function (convId, text) { var c = find(convId); return c ? persist(c, 'bot', text) : null; },
    moveConv: function (id, pid) {
      var c = find(id), P = window.TaloricProjects;
      if (!c || c.meeting) return false;   // 회의 대화는 프로젝트 자료를 쓰지 않아서 옮기지 않는다
      if (pid) { if (!P || !P.on() || !P.find(pid)) return false; c.projectId = pid; } else delete c.projectId;
      c.updated = Date.now(); save(); renderHistory();
      if (window.TaloricProjectsUI) TaloricProjectsUI.sync();
      return true;
    },
    addGeneral: function (o) {
      var u = String((o && o.user) || '').trim().slice(0, MAX_TEXT), b = String((o && o.bot) || '').trim().slice(0, MAX_TEXT);
      if (!u && !b) return '';
      var now = Date.now(), c = { id: uid(), title: (u || b).replace(/\s+/g, ' ').slice(0, 30), updated: now, messages: [] };
      if (u) c.messages.push({ role: 'user', text: u, ts: now });
      if (b) c.messages.push({ role: 'bot', text: b, ts: now + 1 });
      convos.unshift(c); save(); renderHistory();
      return c.id;
    },
    activeId: function () { return activeId; }, activeConv: function () { return activeId ? find(activeId) : null; },
    openConv: function (id) { if (find(id)) { openConvo(id); } },
    // 공유 링크로 읽은 대화를 이 브라우저에 새 대화로 복사해 이어 쓴다(js/share.js). 남의 글이라 기억으로 뽑지 않는다.
    importConv: function (o) {
      var c = cleanConvo({ id: uid(), title: String((o && o.title) || '공유된 대화').slice(0, 60), updated: Date.now(), messages: (o && o.messages) || [] });
      if (!c.messages.length) return false;
      c.memN = c.messages.length; c.cuN = c.messages.length;
      if (activeId) memExtract(find(activeId));
      convos.unshift(c);
      activeId = c.id;
      if (window.TaloricProjectsUI) TaloricProjectsUI.leave(); if (window.TaloricSkillsUI) TaloricSkillsUI.leave();
      if (window.TaloricMeeting) TaloricMeeting.leave();
      save(); showThread(); renderHistory();
      input.focus({ preventScroll: true });
      return true;
    },
    startIn: function () { if (activeId) memExtract(find(activeId)); activeId = null; showThread(); renderHistory(); },
    addFeedback: addFeedback, clearVotes: clearVotes,
    addEvidence: function (node, ev) { if (window.TaloricEvidence) TaloricEvidence.render(node, ev); },
    addActNote: addActNote,
    persistNote: function (text) { var c = activeId && find(activeId); if (c) persist(c, 'bot', text); }
  };

  if (window.TaloricSpinner) TaloricSpinner.watch(thread, false);
  if (window.TaloricSprite) {
    var emptyChar = $('emptyChar');   // 빈 화면의 큰 캐릭터도 가끔 눈을 깜빡인다
    if (emptyChar) TaloricSprite.mount(emptyChar, function () { return TaloricSprite.greeting(); }, 16);   // 아침·밤에는 시간대 인사 모습
  }

  // 감시 알림이 먼저 말을 걸 때 쓰는 문 (설정에서 켠 사람에게만 js/watch.js 가 부른다). 하던 대화가 있으면 화면은 바꾸지 않고 기록에만 넣는다.
  // 지켜보기 알림(js/follow.js)을 대화에 넣는 문: 건 대화가 있으면 거기, 없으면 프로젝트의 최근 대화, 그것도 없으면 새 대화. 하던 화면은 그대로 두고 기록에만 넣는다.
  window.TaloricApp.deliverBot = function (o) {
    var c = o.convId && find(o.convId);
    if (!c && o.projectId && /^[0-9a-f-]{36}$/i.test(o.projectId)) c = convos.filter(function (x) { return x.projectId === o.projectId; }).sort(function (a, b) { return b.updated - a.updated; })[0];
    if (!c) {
      c = { id: uid(), title: String(o.title || '지켜보기 알림').slice(0, 30), updated: Date.now(), messages: [] };
      if (o.projectId && window.TaloricProjects && TaloricProjects.find(o.projectId)) c.projectId = o.projectId;
      convos.unshift(c);
    }
    if (c.messages.length >= MAX_MSGS) c.messages.splice(0, 2);
    var m = { role: 'bot', text: String(o.text || '').slice(0, MAX_TEXT), ts: Date.now(), ba: 1 };   // ba: 기억 후보와 "직전 답"에서 뺀다(알림 글이 사실로 굳지 않게)
    c.messages.push(m); c.updated = Date.now(); save();
    if (activeId === c.id) { addBubble('bot', m.text, m); scrollDown(); }
    renderHistory();
    return c.id;
  };
  window.TaloricChat = {
    // 예약 결과(js/schedule.js)를 대화로 연다: 같은 실행 번호의 대화가 이미 있으면 그걸 열고, 없으면 첫 답변으로 만든다. 기억 자동 저장에서는 뺀다.
    openResult: function (o) {
      var key = String(o && o.key || '');
      if (!GOAL_ID.test(key)) return false;
      var c = null;
      for (var i = 0; i < convos.length; i++) if (convos[i].runId === key) { c = convos[i]; break; }
      if (!c) {
        var m = { role: 'bot', text: String(o.text || '').slice(0, MAX_TEXT), ts: Date.now(), ba: 1 };
        var src = (Array.isArray(o.sources) ? o.sources : []).filter(function (x) { return x && typeof x.title === 'string' && srcUrlOk(x); }).slice(0, 5)
          .map(function (x) { var y = { title: x.title.slice(0, 120), url: String(x.url).slice(0, 300) }; if (x.kind === 'web') y.kind = 'web'; return y; });
        if (src.length) m.sources = src;
        c = { id: uid(), title: String(o.title || '예약 결과').slice(0, 30), updated: Date.now(), messages: [m], runId: key };
        convos.unshift(c); save();
      }
      openConvo(c.id);
      return true;
    },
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
  if (window.TaloricConvTools) TaloricConvTools.bindSearch(renderHistory);   // 목록 위 검색칸(js/convtools.js)
  showThread();
  renderHistory();
  autosize();
})();
