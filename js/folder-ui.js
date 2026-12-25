/* 폴더 연결 버튼, 승인 카드(바뀌는 줄 미리보기), 되돌리기 패널, 그리고 채팅과 TaloricAgent 를 잇는 부분. (TaloricFolderUI)
   화면에 넣는 글은 전부 textContent 로만 넣는다(파일 내용이나 AI의 글이 HTML 로 해석되지 않게). */
(function () {
  'use strict';
  var F = window.TaloricFolder, Core = window.TaloricFolderCore, App = window.TaloricApp, Act = window.TaloricActions;
  var $ = function (id) { return document.getElementById(id); };
  var btn = $('folderBtn'), bar = $('folderBar'), chip = $('folderChip'), panel = $('folderPanel');
  if (!btn || !App) return;

  var running = null;          // {abort, c}
  var pendingApprovals = [];   // 풀어야 할 승인 카드
  var cards = new Map();       // prep → 카드 DOM
  var MAX_ROWS = 400;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kb(n) { return n < 1024 ? n + 'B' : (n / 1024).toFixed(1) + 'KB'; }
  function ago(t) { var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? '방금' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 86400 ? Math.floor(s / 3600) + '시간 전' : Math.floor(s / 86400) + '일 전'; }
  function signedIn() { return !!(window.TaloricBackup && TaloricBackup.available()); }
  function backupWhere() { return signedIn() ? '서버에 30일 동안' : '이 폴더의 .taloric-backup 안에'; }

  // ---- 연결 표시 ----
  function paint() {
    var on = F.connected();
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-label', on ? '폴더 설정' : '폴더 연결');
    btn.title = on ? '연결된 폴더: ' + F.name() : '폴더 연결';
    bar.hidden = !on;
    chip.textContent = on ? '📁 ' + F.name() + (F.mode() === 'virtual' ? ' (읽기 전용)' : '') : '';
    if (!on) panel.hidden = true;
  }

  function systemNote(text, cls) {
    var n = App.addBubble('bot', text);
    if (cls) n.classList.add(cls);
    App.thread.hidden = false; App.empty.hidden = true;
    App.scrollDown();
    return n;
  }

  function connect() {
    return F.pick().then(function () {
      paint();
      var virt = F.mode() === 'virtual';
      systemNote('📁 "' + F.name() + '" 폴더를 연결했어요.\n' +
        (virt ? '이 브라우저는 폴더에 직접 쓸 수 없어서 읽기만 돼요. 만들거나 고친 파일은 다운로드로 내려가요. (폴더에 직접 쓰려면 PC의 크롬이나 엣지를 써 주세요)'
              : '이 안의 글자 파일을 읽고, 만들고, 고칠 수 있어요. 파일을 쓰기 전에는 항상 바뀌는 내용을 먼저 보여 드리고 허락을 받아요.'), 'info');
    }, function (e) {
      if (e && e.name === 'AbortError') return;
      systemNote('폴더를 연결하지 못했어요. ' + (e && e.message ? e.message : ''), 'err');
    });
  }

  // ---- 패널 ----
  function drawPanel() {
    panel.textContent = '';
    var head = el('div', 'fp-head');
    head.appendChild(el('b', null, '📁 ' + F.name()));
    var x = el('button', 'fp-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.onclick = function () { panel.hidden = true; };
    head.appendChild(x);
    panel.appendChild(head);
    panel.appendChild(el('p', 'fp-note', F.mode() === 'virtual'
      ? '이 브라우저에서는 읽기만 돼요. 만든 파일은 다운로드로 내려가요.'
      : '고치기 전에 항상 먼저 보여 드려요. 덮어쓸 때의 옛 파일은 ' + backupWhere() + ' 보관해요' + (signedIn() ? ' (내 계정에서만 볼 수 있어요).' : '. 로그인하면 서버에 보관해요.')));
    var acts = el('div', 'fp-acts');
    var other = el('button', 'fp-btn', '다른 폴더 고르기'); other.type = 'button'; other.onclick = function () { panel.hidden = true; connect(); };
    var off = el('button', 'fp-btn', '연결 끊기'); off.type = 'button'; off.onclick = function () { cancel(); F.disconnect(); paint(); };
    acts.appendChild(other); acts.appendChild(off);
    panel.appendChild(acts);
    var rec = F.mode() === 'real' ? F.recent().filter(function (e) { return e.folder === F.name(); }) : [];
    panel.appendChild(el('h3', 'fp-h', '최근 변경'));
    if (!rec.length) panel.appendChild(el('p', 'fp-note', '아직 없어요.'));
    rec.forEach(function (en) {
      var row = el('div', 'fp-row');
      row.appendChild(el('span', 'fp-path', en.path));
      row.appendChild(el('span', 'fp-meta', (en.kind === 'create' ? '새 파일 · ' : '덮어씀 · ') + ago(en.t)));
      var u = el('button', 'fp-btn small', '되돌리기'); u.type = 'button';
      u.onclick = function () { doUndo(en, u, row); };
      row.appendChild(u);
      panel.appendChild(row);
    });
  }

  function doUndo(entry, button, host) {
    button.disabled = true; button.textContent = '되돌리는 중…';
    return F.undo(entry, { server: window.TaloricBackup }).then(function () {
      button.textContent = '되돌렸어요';
      var m = '↩️ 되돌렸어요: ' + entry.path;
      App.persistNote && App.persistNote(m);
      if (Act) Act.markUndoneWhere('folder.write', function (x) { return x.before && x.before.id === entry.id; });
      if (host && host.classList.contains('ap-done')) host.dataset.state = 'undone';
    }, function (e) {
      button.disabled = false; button.textContent = '되돌리기';
      var msg = el('div', 'fp-err', e && e.message ? e.message : '되돌리지 못했어요');
      (host || panel).appendChild(msg);
    });
  }

  chip.addEventListener('click', function () { panel.hidden = !panel.hidden; if (!panel.hidden) drawPanel(); });
  btn.addEventListener('click', function () {
    if (F.connected()) { panel.hidden = !panel.hidden; if (!panel.hidden) drawPanel(); return; }
    connect();
  });

  // ---- 승인 카드 ----
  function renderDiff(diff) {
    var pre = el('div', 'diff'), rows = Core.fold(diff.ops, 2), n = 0;
    rows.forEach(function (o) {
      if (n >= MAX_ROWS) return;
      n++;
      if (o.t === '~') { pre.appendChild(el('div', 'dl gap', '… ' + o.n + '줄 그대로 …')); return; }
      var line = el('div', 'dl ' + (o.t === '+' ? 'add' : o.t === '-' ? 'del' : 'ctx'));
      line.appendChild(el('span', 'dm', o.t === ' ' ? ' ' : o.t));
      line.appendChild(el('span', 'dt', o.s === '' ? ' ' : o.s));
      pre.appendChild(line);
    });
    if (rows.length > MAX_ROWS) pre.appendChild(el('div', 'dl gap', '… ' + (rows.length - MAX_ROWS) + '줄 더 있어요 …'));
    return pre;
  }

  function approve(prep, reason) {
    return new Promise(function (resolve) {
      var node = el('div', 'msg bot'), b = el('div', 'bubble approve');
      node.appendChild(b);
      var head = el('div', 'ap-head');
      head.appendChild(el('b', 'ap-path', prep.path));
      head.appendChild(el('span', 'ap-tag ' + (prep.exists ? 'over' : 'new'), prep.exists ? '덮어쓰기' : '새 파일'));
      b.appendChild(head);
      if (reason) b.appendChild(el('div', 'ap-why', '이유: ' + reason));
      b.appendChild(el('div', 'ap-stat', '+' + prep.diff.add + (prep.exists ? '  −' + prep.diff.del : '') + '줄 · ' + kb(prep.bytes) + (prep.diff.approx ? ' · 많이 달라서 줄 단위 비교를 줄였어요' : '')));
      b.appendChild(renderDiff(prep.diff));
      var notes = [];
      if (prep.createsDirs) notes.push('새 폴더도 만들어요.');
      if (prep.exists) notes.push('덮어쓰기 전에 옛 파일을 ' + backupWhere() + ' 보관해요.');
      if (F.mode() === 'virtual') notes.push('이 브라우저에서는 다운로드로 내려가요.');
      if (notes.length) b.appendChild(el('div', 'ap-note', notes.join(' ')));
      var row = el('div', 'ap-btns');
      var ok = el('button', 'fp-btn pri', F.mode() === 'virtual' ? '다운로드' : '저장'), no = el('button', 'fp-btn', '거절');
      ok.type = no.type = 'button';
      row.appendChild(ok); row.appendChild(no); b.appendChild(row);
      function done(yes) {
        var i = pendingApprovals.indexOf(entry); if (i >= 0) pendingApprovals.splice(i, 1);
        row.remove();
        b.dataset.state = yes ? 'saving' : 'rejected';
        if (!yes) { b.appendChild(el('div', 'ap-status', '거절했어요. 아무것도 바꾸지 않았어요.')); App.persistNote && App.persistNote('거절했어요: ' + prep.path); }
        else b.appendChild(el('div', 'ap-status', '저장하는 중…'));
        resolve(yes);
      }
      var entry = { resolve: done };
      pendingApprovals.push(entry);
      ok.onclick = function () { done(true); };
      no.onclick = function () { done(false); };
      cards.set(prep, b);
      App.thread.appendChild(node);
      App.scrollDown();
      ok.focus({ preventScroll: true });
    });
  }

  function wrote(entry, prep) {
    var b = cards.get(prep); cards.delete(prep);
    if (!b) return;
    var st = b.querySelector('.ap-status');
    if (st) st.remove();
    b.classList.add('ap-done'); b.dataset.state = 'saved';
    var line = el('div', 'ap-status ok', entry.mode === 'virtual' ? '✅ 내려받았어요. 원래 폴더로 직접 옮겨 주세요.' : '✅ 저장했어요.');
    b.appendChild(line);
    App.persistNote && App.persistNote('저장했어요: ' + prep.path + (prep.exists ? ' (덮어씀)' : ' (새 파일)'));
    if (entry.mode === 'real' && Act) {   // 활동 기록에도 남긴다(승인 카드가 이 종류의 "먼저 보여 주고 허락받기"이다)
      Act.record({ kind: 'folder.write', label: (prep.exists ? '폴더 파일을 덮어썼어요: ' : '폴더에 새 파일을 만들었어요: ') + prep.path, before: { id: entry.id, folder: entry.folder, path: prep.path, kind: entry.kind } });
    }
    if (entry.mode === 'real') {
      var u = el('button', 'fp-btn small', '되돌리기'); u.type = 'button';
      u.onclick = function () { doUndo(entry, u, b); };
      line.appendChild(document.createTextNode(' '));
      line.appendChild(u);
    }
    App.scrollDown();
  }

  // ---- 채팅과 연결 ----
  // 이번 답의 질문: 대화에서 마지막 사용자 글(이전 답과 비교할 때 쓴다)
  function lastQuestion(c) {
    for (var i = c.messages.length - 1; i >= 0; i--) if (c.messages[i] && c.messages[i].role === 'user') return String(c.messages[i].text || '');
    return '';
  }
  function active() { return F.connected(); }
  function busy() { return !!running; }

  function cancel() {
    if (running) { running.abort.abort(); }
    pendingApprovals.slice().forEach(function (p) { p.resolve(false); });
    pendingApprovals = [];
  }

  function handle(c) {
    var again = function (q) { return function () { if (App.resend) App.resend(q); }; };   // 연결을 끝낸 뒤 같은 질문을 다시 보내는 함수. 질문은 지금 붙잡아 둔다(이 턴이 끝나면 ...Info 가 비워진다)
    var ac = new AbortController(), skillPlan = null, node = null, text = '', found = null, evFound = null, status = null, cat = 'wiki', mem = false, searchDone = false, act = false, calcCard = null, coachInfo = null, ghInfo = null, ffInfo = null, waInfo = null, dgInfo = null, quizInfo = null, bsInfo = null, crInfo = null, pdInfo = null, personaId = "", personaJoke = null;
    running = { abort: ac, c: c };
    App.setBusy(true);
    if (window.TaloricFeedback && TaloricFeedback.noteCorrection && !c.meeting) TaloricFeedback.noteCorrection(c.messages);   // 방금 말이 앞 답을 바로잡는 말이면 실수 장부에 적는다(운영자만 본다)
    // AI 회의 대화: Taloric 이 일반 대화처럼 따로 답하지 않는다. 곧바로 AI들이 회의하고 결과만 일반 답변 모양으로 보인다(js/panel.js). 회의용 질문은 Haiku 가 알아서 만든다.
    var lq = lastQuestion(c);
    if (c.meeting && window.TaloricPanel && TaloricPanel.enabled() && !(window.TaloricCoach && TaloricCoach.wants(lq)) && !(window.TaloricGitHub && TaloricGitHub.wants(lq)) && !(window.TaloricFF777 && TaloricFF777.wants(lq)) && !(window.TaloricDelegate && TaloricDelegate.wants(lq))) {   // 내 기록 코치, GitHub, FF777, 프롬프트 대행 질문은 회의가 아니라 원래대로 답한다
      var done, finish = new Promise(function (r) { done = r; }), host = document.createElement('div');
      host.className = 'msg bot panel-host'; App.thread.appendChild(host);
      var jobBox = null, detached = false, resultText = '';
      var box = TaloricPanel.attach(host, { q: lq, live: true, signal: ac.signal, history: c.messages.slice(0, -1).filter(function (m) { return m && (m.role === 'user' || m.role === 'bot') && m.text; }),
        onResult: function (t) {
          var m = App.persistBot(c, t, null, null, null, false, null, null); resultText = t;
          if (detached && !host.isConnected && App.isActive(c) && App.addBubble) { App.addBubble('bot', m.text, m); App.scrollDown(); }   // 화면이 다시 그려진 뒤에 끝났으면 결과를 새 말풍선으로
        },
        onEnd: function () {
          if (!detached) running = null; if (!detached) App.setBusy(false);   // 맡겨 둔 뒤에는 지금 도는 다른 대화의 상태를 건드리지 않는다
          App.renderHistory(); done();
          if (jobBox) jobBox.finish(!!resultText, resultText || '회의를 끝내지 못했어요.', { persisted: true, silent: ac.signal.aborted, visible: !!(host.isConnected && !document.hidden) });
        } });
      if (box) {
        App.scrollDown();
        // 맡겨 두는 일(js/jobs.js): 회의가 도는 동안에도 채팅을 쓸 수 있다. 회의는 이 대화의 일로 따로 돌고, 결과는 끝나면 이 대화에 저장된다(onResult). 3개째 넘게 맡길 수 없으면 예전처럼 끝날 때까지 기다린다.
        jobBox = window.TaloricJobs ? TaloricJobs.start({ kind: 'meeting', title: lq, convId: c.id, prompt: lq, stop: function () { ac.abort(); } }) : null;
        if (jobBox) { detached = true; running = null; App.setBusy(false); done(); }
        return finish;
      }
      host.remove();
    }
    // 기본 스킬로 답하면 말풍선 옆 캐릭터가 그 스킬 의상을 입는다(js/sprite.js COSTUME)
    function dress() {
      var u = skillPlan && skillPlan.list && skillPlan.list[0], k = u && window.TaloricSprite ? TaloricSprite.costumeOf(u.skill.id) : null;
      if (node && k) node.setAttribute('data-costume', k);
    }
    var ui = {
      wait: function () {
        if (!node) {
          node = App.addBubble('bot', ''); node.classList.add('typing'); dress();
          if (!searchDone && window.TaloricKnowledge && TaloricKnowledge.enabled()) node.setAttribute('data-phase', 'search');   // 자료를 찾는 동안 캐릭터 입이 움직인다
          // 기다리는 동안 보이는 상태줄 글: 자료를 찾는 중이면 재미있는 문구를 돌리고(js/status-phrases.js), 아니면 '생각하는 중…'
          if (window.TaloricStatus && window.TaloricKnowledge && TaloricKnowledge.enabled()) {
            if (!searchDone && window.TaloricMemory && TaloricMemory.want && TaloricMemory.want()) mem = true;   // 검색 전에는 기억을 읽는 중일 수 있다
            status = TaloricStatus.attach(node.firstChild, { category: cat, memory: mem, reduce: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) });
          } else node.firstChild.setAttribute('data-label', window.TaloricKnowledge && TaloricKnowledge.enabled() ? '위키에서 찾는 중…' : '생각하는 중…');
          App.scrollDown();
        }
      },
      // 검색이 끝났다: 1등 자료의 종류에 맞는 문구로 바꾸고, 기억을 읽지 않았으면 기억 문구는 뺀다
      searched: function (r) {
        var K = window.TaloricKnowledge; searchDone = true;
        if (node) node.removeAttribute('data-phase');   // 검색이 끝나면 생각 중 모습으로
        cat = window.TaloricStatus && K ? TaloricStatus.categoryOf(r && r.results, K.kindOf) : 'wiki';
        mem = !!(r && r.memories > 0);
        if (node && r && r.won) node.setAttribute('data-won', '1');   // 판 복기에서 이겼으면 글이 나오는 동안 캐릭터가 축하한다
        act = !!(r && r.activity > 0);   // 내 활동 기록을 이번 답에 썼는지(답 아래 표시, 기억 자동 저장에서 제외)
        if (status) { status.setCategory(cat); status.setMemory(mem); }
      },
      // 웹 검색·링크 읽기를 하는 동안은 「웹 검색 중」 한 문구로 고정한다
      webwait: function () { if (!node) ui.wait(); if (node) node.setAttribute('data-phase', 'web'); if (status && status.fix) status.fix('web'); },
      webdone: function () { if (node && node.getAttribute('data-phase') === 'web') node.removeAttribute('data-phase'); },
      stream: function (t) {
        if (!node) ui.wait();
        if (status) { status.stop(); status = null; }
        text = t; node.classList.remove('typing'); node.classList.add('live');
        // AI가 파일을 만들면(<taloric-file>) 글에서 떼어 카드로 보여 준다
        var P = window.TaloricArtifact ? TaloricArtifact.parse(t, false) : { text: t, files: [] };
        var S = window.TaloricChiptune ? TaloricChiptune.parse(P.text, false) : { text: P.text, sounds: [] };   // 8비트 소리 데이터(<taloric-sound>)도 글에서 떼어 카드로 보여 준다
        App.renderBot(node.firstChild, S.text);
        node.firstChild.hidden = !S.text.trim();
        if (P.files.length) TaloricArtifact.sync(node, P.files, false);
        if (window.TaloricSoundUI && S.sounds.length) TaloricSoundUI.sync(node, S.sounds, false);
        App.scrollDown();
      },
      endBubble: function () {
        if (status) { status.stop(); status = null; }
        if (node) {
          node.classList.remove('typing', 'live');
          var P = window.TaloricArtifact ? TaloricArtifact.parse(text, true) : { text: text, files: [] };
          var docs = P.files.length ? TaloricArtifact.toDocs(P.files) : null;
          var S = window.TaloricChiptune ? TaloricChiptune.parse(P.text, true) : { text: P.text, sounds: [] };
          var snds = S.sounds.filter(function (x) { return x.doc; }).map(function (x) { return x.doc; });
          text = S.text;
          if (!text.trim() && !docs && !snds.length) node.remove();
          else {
            // 출처 칩을 보여 줄 때는 AI가 답 끝에 적은 "출처:" 줄을 지운다(겹쳐 보이지 않게)
            var declined = !!(window.TaloricKnowledge && text.length <= 200 && TaloricKnowledge.declines(text));   // 짧게 "모르겠어요"라고 한 답(근거 보기가 "자료가 부족하다고 답함"으로 알린다)
            if (found && window.TaloricKnowledge && TaloricKnowledge.declines(text)) found = null;   // 모른다고 답했으면 출처 칩을 붙이지 않는다
            if (found && window.TaloricKnowledge) text = TaloricKnowledge.stripSources(text);
            if (personaJoke && !declined && text.trim() && window.TaloricPersona) text += TaloricPersona.jokeText(personaJoke);   // 농담친구(Martes): 답 끝에 아재개그 하나
            App.renderBot(node.firstChild, text);
            node.firstChild.hidden = !text.trim();
            if (docs) TaloricArtifact.sync(node, P.files, true);
            if (snds.length && window.TaloricSoundUI) TaloricSoundUI.sync(node, S.sounds, true);
            if (!found && !docs && !snds.length && !calcCard && !quizInfo && App.unknownLike && App.unknownLike(text, false)) App.markUnknown(node);   // 근거를 못 찾았다는 짧은 답: ? 표정과 점선 말풍선
            var ev = evFound && !coachInfo && window.TaloricEvidence && TaloricEvidence.enabled() ? TaloricEvidence.build(evFound, { declined: declined, answer: text, check: TaloricEvidence.checkOn(), q: lastQuestion(c), prev: TaloricEvidence.diffOn() ? TaloricEvidence.history(c.messages) : [] }) : null;
            var fbMeta = window.TaloricFeedback ? TaloricFeedback.meta(evFound, declined) : null;   // 👍/👎 에 붙일 정보(읽은 자료 번호·점수, 자료를 읽고 답했는지)
            var skillSum = skillPlan && window.TaloricSkills ? TaloricSkills.summary(skillPlan) : null; skillPlan = null;   // 쓴 스킬 표시(첫 말풍선에만)
            var saved = App.persistBot(c, text, found, docs, ev, act, fbMeta, skillSum);
            if (window.TaloricCodeRun && fbMeta && text) TaloricCodeRun.attach(node, text);   // 코딩 답이면 그 코드를 샌드박스에서 돌려 결과를 답 아래에 붙인다(답은 이미 보인다, 늦거나 안 되면 아무것도 안 붙임)
            if (calcCard && window.TaloricCalc) { TaloricCalc.attach(node, calcCard); if (saved && App.setCalc) App.setCalc(saved, calcCard); }   // 계산 카드: 말풍선 밑에 붙이고 대화에 같이 저장
            if (quizInfo && saved && App.setQuiz) App.setQuiz(saved, quizInfo);   // 복습 퀴즈: 정답표를 답 말풍선에 같이 저장한다(화면에는 안 보인다)
            var boxed0 = node.querySelectorAll ? Array.prototype.slice.call(node.querySelectorAll(':scope > .calc-card, :scope > .gh-card')) : [];   // 계산 카드(ui.calc)는 그대로 두고, 이 아래에서 붙는 읽기 카드만 상자를 벗긴다
            if (coachInfo) {   // 내 기록 코치: 카드가 있으면 코치 답 표시(co)를 붙여 AI 회의·기억·공유·서버 동기화에서 뺀다. 연동·켜기 단추는 저장하지 않는다
              if (coachInfo.card && window.TaloricCalc) { TaloricCalc.attach(node, coachInfo.card); if (saved && App.setCalc) App.setCalc(saved, coachInfo.card); }
              if (saved && App.setCoach) App.setCoach(saved, !!(coachInfo.card || coachInfo.extra));   // 포스터·패치 카드도 코치 답과 같이 다룬다(카드는 저장하지 않는다)
              if (coachInfo.extra && window.TaloricCoach && TaloricCoach.attachExtra) TaloricCoach.attachExtra(node, coachInfo.extra, again(coachInfo.q));
              if (coachInfo.action && window.TaloricCoach) TaloricCoach.attachAction(node, coachInfo.action, again(coachInfo.q));
            }
            if (ghInfo) {   // GitHub: 카드는 저장하지 않고(비공개 코드가 섞일 수 있다), 답에 코치와 같은 표시(co)를 붙여 AI 회의·기억·공유·서버 동기화에서 뺀다
              if (saved && App.setCoach) App.setCoach(saved, true);
              if (ghInfo.card && window.TaloricGitHub) TaloricGitHub.attach(node, ghInfo.card);
              if (ghInfo.action && window.TaloricGitHub) TaloricGitHub.attachAction(node, ghInfo.action, again(ghInfo.q));
            }
            if (ffInfo) {   // FF777: GitHub 와 같다. 카드는 저장하지 않고 답에 co 표시를 붙여 AI 회의·기억·공유·서버 동기화에서 뺀다
              if (saved && App.setCoach) App.setCoach(saved, true);
              if (ffInfo.card && window.TaloricFF777) TaloricFF777.attach(node, ffInfo.card);
              if (ffInfo.action && window.TaloricFF777) TaloricFF777.attachAction(node, ffInfo.action, again(ffInfo.q));
              if (ffInfo.pics && window.TaloricArt && TaloricArt.attachPhotos) TaloricArt.attachPhotos(node, ffInfo.pics);   // 프로필 사진: 그림 답변과 같은 모양으로 답 끝에
            }
            if (waInfo) {   // 내 크롬 탭 조작: 카드(진행 기록)는 저장하지 않고, 답에 co 표시를 붙여 AI 회의·기억·공유·서버 동기화에서 뺀다. 카드가 붙으면 바로 시작한다(승인은 확장 화면에서)
              if (saved && App.setCoach) App.setCoach(saved, true);
              if (waInfo.card && window.TaloricBrowse) TaloricBrowse.attach(node, Object.assign({}, waInfo.card, { convId: c.id }));
            }
            if (dgInfo) {   // 프롬프트 대행: 카드(보낼 프롬프트)는 저장하지 않고, 답에 co 표시를 붙여 AI 회의·기억·공유·서버 동기화에서 뺀다
              if (saved && App.setCoach) App.setCoach(saved, true);
              if (dgInfo.card && window.TaloricDelegate) TaloricDelegate.attach(node, dgInfo.card);
              if (dgInfo.action && window.TaloricDelegate) TaloricDelegate.attachAction(node, dgInfo.action, again(dgInfo.q));
            }
            if (personaId && saved && App.setPersona) App.setPersona(saved, personaId);
            if (personaId && saved && window.TaloricPersona) TaloricPersona.attachChoices(node);   // 게임 NPC(Jueves): 답 밑에 "-> 수락한다" "-> 거절한다" 글자 두 줄(누를 수 없다)
            if (bsInfo && bsInfo.card && window.TaloricBeacon) TaloricBeacon.attach(node, bsInfo.card);   // BeaconScript 검수: 틀린 줄을 빨갛게 보여 주는 카드(고친 코드는 답 글에 들어 있어 카드는 저장하지 않는다)
            if (node.querySelectorAll) Array.prototype.forEach.call(node.querySelectorAll(':scope > .calc-card, :scope > .gh-card'), function (cd) { if (boxed0.indexOf(cd) < 0 && !cd.querySelector('button, input, select, textarea, .gh-btns')) cd.classList.add('flat-info'); });   // 단추 없는 읽기 카드는 상자 없이 답 글처럼(쓰기 확인 카드·진행 단추가 있는 카드는 그대로)
            if (pdInfo) {   // PDF 읽기: 쪽수 인용을 눌러 볼 수 있게 하고, 답에 co 표시를 붙여 AI 회의·기억·공유·서버 동기화에서 뺀다(내 파일 내용이라 이 기기에만 둔다)
              if (saved && App.setCoach) App.setCoach(saved, true);
              if (window.TaloricPdf) { TaloricPdf.attach(node, pdInfo); if (saved && App.setPdf) App.setPdf(saved, pdInfo); }
            }
            if (crInfo && crInfo.card && window.TaloricCodeReview) TaloricCodeReview.attach(node, crInfo.card);   // 코드 리뷰: 코드 옆에 줄별 지적과 근거(카드는 저장하지 않고, 지적과 근거는 답 글에 들어 있다)
            if (snds.length && saved && App.setSnd) { App.setSnd(saved, null, snds); TaloricSoundUI.sync(node, S.sounds, true, { onChange: function (i, d) { App.setSnd(saved, i, d); } }); }   // 카드에서 고친 데이터도 대화에 저장
            if (found && App.addSources) App.addSources(node, found); if (act && App.addActNote) App.addActNote(node);   // (main 에서 앞 줄 주석에 들어가 버려 안 돌던 두 줄을 되살림)
            if (docs && saved && Act) docs.forEach(function (d, i) {   // 만든 파일 카드마다 기록(되돌리기 = 카드와 저장된 내용 지우기). 토스트는 마지막 한 번만
              Act.record({ kind: 'file.create', label: '파일 카드를 만들었어요: ' + d.name, after: { conv: c.id, ts: saved.ts, name: d.name } }).then(function (en) { if (i === docs.length - 1) Act.toast(en); });
            });
            if (ev && App.addEvidence) App.addEvidence(node, ev);
            if (saved && saved.fb && App.addFeedback) App.addFeedback(node, saved);
            if (saved && saved.fb && !saved.co && !c.meeting && window.TaloricFeedback && TaloricFeedback.rate) TaloricFeedback.rate(saved, lastQuestion(c), text);   // 확신 성적표: 서버가 이 답의 확신을 매긴다(사용자에게 숫자는 안 보인다)
            if (skillSum && window.TaloricSkillsUI) TaloricSkillsUI.attach(node, skillSum);
          }
        }
        node = null; text = ''; found = null; evFound = null; calcCard = null; coachInfo = null; ghInfo = null; ffInfo = null; waInfo = null; dgInfo = null; quizInfo = null; bsInfo = null; crInfo = null; pdInfo = null; personaId = ''; personaJoke = null;
      },
      calc: function (card) { calcCard = card; },
      coach: function (info) { coachInfo = info; },
      github: function (info) { ghInfo = info; },
      ff777: function (info) { ffInfo = info; },
      webact: function (info) { waInfo = info; },
      delegate: function (info) { dgInfo = info; },
      beacon: function (info) { bsInfo = info; },
      codereview: function (info) { crInfo = info; },
      pdf: function (info) { pdInfo = info; },
      quiz: function (z) { quizInfo = z; },
      persona: function (id, joke) { personaId = id; personaJoke = joke || null; },
      sources: function (s) { found = s; },
      evidence: function (f) { evFound = f; },
      skillUsed: function (p) { skillPlan = p; dress(); },
      approve: approve, wrote: wrote,
      // 코드 계산 카드(js/runner.js): 계산하는 동안 "계산하는 중", 끝나면 결과. 코드는 "코드 보기"에서만 보인다
      runStart: function (info) {
        var Rn = window.TaloricRunner; if (!Rn) return null;
        var rc = Rn.card(info), pn = node; App.thread.appendChild(rc.el); App.scrollDown();
        if (pn) pn.setAttribute('data-phase', 'code');   // 코드를 도는 동안 캐릭터가 타자를 친다
        return { state: rc.state, done: function (res) { if (pn) pn.removeAttribute('data-phase'); rc.done(res); App.persistNote && App.persistNote('계산했어요' + (info.purpose ? ': ' + info.purpose : '') + '\n' + Rn.format(res).slice(0, 400)); App.scrollDown(); } };
      }
    };
    return TaloricAgent.run({ messages: c.messages, ui: ui, signal: ac.signal, project: window.TaloricProjects ? TaloricProjects.forConv(c) : null, skill: window.TaloricSkills && !(window.TaloricOps && TaloricOps.wants(lastQuestion(c))) ? TaloricSkills.take(c, lastQuestion(c)) : null }).then(function () {}, function (e) {
      if (status) { status.stop(); status = null; }
      if (node) { node.remove(); node = null; }
      if (e && e.code === 'stop') return;
      systemNote(TaloricAgent.errorText(e), 'err');
    }).then(function () {
      running = null; App.setBusy(false); App.renderHistory();
    });
  }

  document.addEventListener('click', function (e) {
    if (!panel.hidden && !panel.contains(e.target) && e.target !== chip && !btn.contains(e.target) && !e.target.closest('.fp-btn')) panel.hidden = true;
  });

  if (Act) {
    // 활동 기록에서 되돌리기: 폴더 저장은 폴더 백업으로, 파일 카드는 카드와 저장된 내용을 지우는 걸로
    Act.register('folder.write', { undo: function (e) {
      var id = e.before && e.before.id, le = F.recent().filter(function (x) { return x.id === id; })[0];
      if (!le) return Promise.reject(new Error('이미 되돌렸거나, 이 폴더의 기록이 아니에요. 폴더를 연결한 뒤에 다시 해 주세요.'));
      return F.undo(le, { server: window.TaloricBackup }).then(function () { App.persistNote && App.persistNote('↩️ 되돌렸어요: ' + le.path); });
    } });
    Act.register('file.create', { undo: function (e) {
      var a = e.after || {};
      if (!App.removeDoc || !App.removeDoc(a.conv, a.ts, a.name)) return Promise.reject(new Error('이미 없어졌거나 대화를 지워서 되돌릴 게 없어요.'));
      return Promise.resolve();
    } });
  }

  paint();
  window.TaloricFolderUI = { active: active, busy: busy, handle: handle, cancel: cancel, connect: connect, paint: paint };
})();
