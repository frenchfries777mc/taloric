(function () {
  'use strict';

  // 감시와 알림 화면. 로그인한 사람에게만, 서버(Supabase)에 감시 표가 준비돼 있을 때만 단추가 나타난다.
  // 모든 글자는 textContent 로만 넣는다(알림 글에는 웹페이지에서 온 글자가 섞여 있을 수 있어서).
  var A = window.TaloricAuth, Act = window.TaloricActions;
  if (!A || !Act) return;   // 승인 창과 활동 기록(js/actions.js)이 없으면 지우기·만들기를 막아 둔다

  var LIMIT = 5;                       // 서버가 지키는 값과 같게 (taloric_watch_limit)
  var WATCH_COLS = 'id,url,intent,status,unreadable_reason,last_checked_at,last_change_at,created_at';
  var DAY_KEY = 'taloric.v1.proactiveDay';

  var $ = function (id) { return document.getElementById(id); };
  var btn = $('watchBtn'), badge = $('watchBadge'), panel = $('watchPanel'), closeBtn = $('watchClose'),
      form = $('wForm'), urlIn = $('wUrl'), intentIn = $('wIntent'), submit = $('wSubmit'), msg = $('wMsg'), count = $('wCount'),
      notifsEl = $('wNotifs'), listEl = $('wList'), readAll = $('wReadAll'), proactive = $('wProactive');
  if (!btn || !panel) return;

  var available = false, watches = [], notifs = [], timers = { badge: null, panel: null }, tab = 'watch';
  var TABS = ['watch', 'sched', 'inbox'];

  function db() { return A.client(); }
  function signedIn() { return !!A.state().signedIn; }

  // ---- 작은 도구 ----
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
  function safeHttp(u) { return typeof u === 'string' && /^https?:\/\//i.test(u); }
  function ago(iso) {
    if (!iso) return '';
    var s = (Date.now() - Date.parse(iso)) / 1000;
    if (!(s >= 0)) return '';
    if (s < 60) return '방금';
    if (s < 3600) return Math.floor(s / 60) + '분 전';
    if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    var d = new Date(iso);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function say(text, bad) { msg.textContent = text || ''; msg.classList.toggle('bad', !!bad); }

  function errText(e) {
    var m = String((e && (e.message || e.details)) || '');
    if (m.indexOf('taloric_limit') >= 0) return '감시는 ' + LIMIT + '개까지 만들 수 있어요. 안 쓰는 감시를 지우고 다시 해 주세요.';
    if (m.indexOf('taloric_bad_url') >= 0) return 'http나 https로 시작하는 웹 주소를 넣어 주세요.';
    if (m.indexOf('taloric_bad_intent') >= 0) return '언제 알려 드릴지 한 줄로 적어 주세요(300자까지).';
    if (m.indexOf('taloric_login') >= 0) return '로그인이 필요해요.';
    return '지금은 처리하지 못했어요. 잠시 뒤에 다시 해 주세요.';
  }

  // ---- 단추와 배지 ----
  var lastCount = null;   // 직전에 그린 안 읽은 알림 수(처음 그릴 때는 null이라 띵 하지 않는다)
  // 새 알림이 늘면 캐릭터가 손을 흔들며 「띵!」: 왼쪽 아래에 잠깐 떴다가 사라진다. 누르면 알림 창이 열린다.
  function ding(n) {
    var S = window.TaloricSprite; if (!S || document.hidden) return;
    var old = $('dingToast'); if (old) old.remove();
    var t = el('button', 'ding-toast'); t.type = 'button'; t.id = 'dingToast'; t.setAttribute('role', 'status');
    var av = el('span', 'spr sm'); t.appendChild(av); t.appendChild(el('span', null, '띵! 알림 ' + n + '개'));
    S.mount(av, function () { return 'ding'; }, 2);
    var gone = setTimeout(function () { t.remove(); }, 6000);
    t.addEventListener('click', function () { clearTimeout(gone); t.remove(); if (panel.hidden) openPanel('inbox'); else showTab('inbox'); });
    document.body.appendChild(t);
  }
  function paintBadge(n, quiet) {
    if (lastCount !== null && n > lastCount && !quiet) ding(n);
    lastCount = n;
    badge.hidden = !n;
    badge.textContent = n > 9 ? '9+' : String(n || '');
    var ib = $('wInboxBadge'); if (ib) { ib.hidden = !n; ib.textContent = n > 9 ? '9+' : String(n || ''); }
    btn.setAttribute('aria-label', n ? '감시와 예약, 안 읽은 알림 ' + n + '개' : '감시와 예약');
  }

  function refreshBadge() {
    if (!available || !signedIn()) return Promise.resolve();
    return db().then(function (c) {
      return c.from('taloric_notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
    }).then(function (r) {
      if (r.error) return;
      var n = r.count || 0, NF = window.TaloricNotify;
      if (!NF || lastCount === null || n <= lastCount) { paintBadge(n, NF && !NF.dingAllowed([])); return; }
      // 새로 온 알림의 종류를 보고, 설정에서 끈 종류뿐이면 「띵!」만 건너뛴다(숫자는 그대로)
      return db().then(function (c) { return c.from('taloric_notifications').select('kind').is('read_at', null).order('created_at', { ascending: false }).limit(n - lastCount); })
        .then(function (k) { paintBadge(n, !NF.dingAllowed(k && !k.error && k.data ? k.data.map(function (x) { return x.kind; }) : [])); });
    }).catch(function () { /* 다음에 다시 */ });
  }

  // 서버에 감시 표가 있는지 확인한다. 없으면(아직 적용 전) 단추를 숨긴 채로 둔다.
  function probe() {
    if (!signedIn()) return;
    db().then(function (c) {
      return c.from('taloric_settings').select('proactive').maybeSingle();
    }).then(function (r) {
      if (r.error) return;
      available = true;
      proactive.checked = !!(r.data && r.data.proactive);
      btn.hidden = false;
      refreshBadge();
      clearInterval(timers.badge);
      timers.badge = setInterval(function () { if (!document.hidden) refreshBadge(); }, 5 * 60 * 1000);
      if (proactive.checked) maybeSpeak();
    }).catch(function () { /* 네트워크 문제면 단추를 숨긴 채로 둔다 */ });
  }

  function reset() {
    available = false;
    btn.hidden = true;   // 로그인 전 자물쇠 표시는 js/locked.js 가 맡는다(여기서 숨겨도 거기서 다시 보여 준다)
    closePanel();
    paintBadge(0); lastCount = null;
    clearInterval(timers.badge);
    watches = []; notifs = [];
  }

  // ---- 먼저 말 걸기 (설정을 켠 사람만, 하루 한 번) ----
  function today() { return new Date().toISOString().slice(0, 10); }
  function maybeSpeak() {
    var T = window.TaloricChat;
    if (!T || !proactive.checked) return;
    try { if (localStorage.getItem(DAY_KEY) === today()) return; } catch (e) { /* 저장이 막혀 있으면 이번 방문에서만 */ }
    var since = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    db().then(function (c) {
      return c.from('taloric_notifications').select('kind,title,body,url').in('kind', ['change', 'site']).is('read_at', null).gte('created_at', since).order('created_at', { ascending: false }).limit(1);
    }).then(function (r) {
      if (r.error || !r.data || !r.data.length) return;
      var n = r.data[0];
      try { localStorage.setItem(DAY_KEY, today()); } catch (e) { /* 무시 */ }
      var site = n.kind === 'site';
      T.botSay(site ? '사이트 소식' : '감시 알림', (site ? '구독한 소식이 올라왔어요.' : '지켜보던 페이지에서 알려 드릴 게 있어요.') + '\n\n' + n.title + '\n' + n.body + (safeHttp(n.url) ? '\n(' + host(n.url) + ')' : '') + '\n\n"감시와 예약"에서 자세히 볼 수 있어요.');
    }).catch(function () { /* 조용히 넘어간다 */ });
  }

  // ---- 화면 그리기 ----
  function renderNotifs() {
    notifsEl.textContent = '';
    readAll.hidden = !notifs.some(function (n) { return !n.read_at; });
    if (!notifs.length) { notifsEl.appendChild(el('li', 'wp-empty', '아직 알림이 없어요. 감시를 만들면 첫 확인 결과가 여기에 와요.')); return; }
    notifs.forEach(function (n) {
      var li = el('li', 'wp-item' + (n.read_at ? '' : ' unread') + (n.kind === 'unreadable' || n.kind === 'schedule_fail' ? ' warn' : ''));
      if (n.kind === 'schedule' || n.kind === 'schedule_fail') li.insertBefore(el('p', 'wp-kind', n.kind === 'schedule' ? '⏰ 예약 결과' : '⏰ 예약'), null);
      li.appendChild(el('p', 'wp-title', n.title));
      if (n.body) li.appendChild(el('p', 'wp-body', n.body));
      var meta = el('p', 'wp-meta');
      meta.appendChild(document.createTextNode(ago(n.created_at) + (safeHttp(n.url) ? ' · ' + host(n.url) : '')));
      if (safeHttp(n.url)) {
        var a = el('a', 'wp-link', '페이지 열기');
        a.href = window.TaloricHost ? window.TaloricHost.map(n.url) : n.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        meta.appendChild(document.createTextNode(' · '));
        meta.appendChild(a);
      }
      li.appendChild(meta);
      if (n.kind === 'schedule' && n.run_id && window.TaloricSched) {
        var row = el('div', 'wp-actions'), o = el('button', 'wp-btn', '대화로 열기'); o.type = 'button';
        o.addEventListener('click', function () {
          window.TaloricSched.openRun(n.run_id, n.title).then(function (done) {
            if (!done) return;
            if (!n.read_at) db().then(function (c) { return c.rpc('taloric_mark_read', { p_ids: [n.id] }); }).then(function () { n.read_at = new Date().toISOString(); refreshBadge(); renderNotifs(); }).catch(function () { /* 다음에 다시 */ });
            closePanel();
          });
        });
        row.appendChild(o); li.appendChild(row);
      }
      notifsEl.appendChild(li);
    });
  }

  function statusText(w) {
    if (w.status === 'paused') return '일시정지';
    if (w.status === 'unreadable') return '읽을 수 없어서 멈췄어요. ' + (w.unreadable_reason || '');
    if (!w.last_checked_at) return '첫 확인을 기다리는 중 (5분 안에 시작해요)';
    return '지켜보는 중 · 마지막 확인 ' + ago(w.last_checked_at) + (w.last_change_at ? ' · 마지막 알림 ' + ago(w.last_change_at) : '');
  }

  function act(promise, okText) {
    return promise.then(function (r) {
      if (r && r.error) { say(errText(r.error), true); return; }
      if (okText) say(okText);
      return load();
    }).catch(function (e) { say(errText(e), true); });
  }

  function check(r) { if (r && r.error) throw r.error; return r; }

  // 활동 기록에서 되돌리기 (새로고침 뒤에도 되도록 저장된 내용만 쓴다)
  function after() { if (!panel.hidden) load(); }
  function rpcErr(r) { if (r && r.error) throw new Error(errText(r.error)); return r; }
  Act.register('watch.create', { undo: function (e) {
    return db().then(function (c) { return c.rpc('taloric_delete_watch', { p_id: e.after && e.after.id }); }).then(rpcErr).then(after);
  } });
  Act.register('watch.delete', { undo: function (e) {
    var b = e.before || {};
    if (!b.url || !b.intent) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
    return db().then(function (c) {
      return c.rpc('taloric_create_watch', { p_url: b.url, p_intent: b.intent }).then(rpcErr).then(function (r) {
        return b.status === 'paused' && r.data ? c.rpc('taloric_set_watch_state', { p_id: r.data, p_action: 'pause' }) : r;
      });
    }).then(after);
  } });
  Act.register('watch.state', { undo: function (e) {
    var a = e.after || {};
    if (!a.id || (a.action !== 'pause' && a.action !== 'resume')) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
    return db().then(function (c) { return c.rpc('taloric_set_watch_state', { p_id: a.id, p_action: a.action === 'pause' ? 'resume' : 'pause' }); }).then(rpcErr).then(after);
  } });

  function renderWatches() {
    listEl.textContent = '';
    count.textContent = watches.length + ' / ' + LIMIT;
    if (!watches.length) { listEl.appendChild(el('li', 'wp-empty', '아직 만든 감시가 없어요.')); return; }
    watches.forEach(function (w) {
      var li = el('li', 'wp-item' + (w.status === 'unreadable' ? ' warn' : ''));
      var top = el('p', 'wp-title', host(w.url));
      li.appendChild(top);
      li.appendChild(el('p', 'wp-body', w.intent));
      li.appendChild(el('p', 'wp-meta', statusText(w)));
      var row = el('div', 'wp-actions');
      function add(label, fn, cls) {
        var b = el('button', 'wp-btn' + (cls ? ' ' + cls : ''), label);
        b.type = 'button';
        b.addEventListener('click', fn);
        row.appendChild(b);
        return b;
      }
      var rpc = function (action) { return db().then(function (c) { return c.rpc('taloric_set_watch_state', { p_id: w.id, p_action: action }); }); };
      // 멈추기와 다시 시작은 가벼운 일이라 바로 하고, 방금 한 일 아래에 "되돌리기"가 뜬다
      function toggleState(action) {
        Act.run({ kind: 'watch.state', label: (action === 'pause' ? '감시를 멈췄어요: ' : '감시를 다시 시작했어요: ') + host(w.url),
          before: { id: w.id, action: action === 'pause' ? 'resume' : 'pause' }, after: { id: w.id, action: action },
          act: function () { return rpc(action).then(check); } }).then(function () { return load(); }, function (e) { say(errText(e), true); });
      }
      if (w.status === 'active') add('일시정지', function () { toggleState('pause'); });
      if (w.status === 'paused') add('다시 시작', function () { toggleState('resume'); });
      if (w.status === 'unreadable') add('지금 다시 확인', function () { act(rpc('recheck'), '다시 확인할게요. 5분 안에 결과를 알려 드려요.'); });
      add('삭제', function () {
        Act.run({ kind: 'watch.delete', label: '감시를 지웠어요: ' + host(w.url), before: { url: w.url, intent: w.intent, status: w.status },
          preview: { title: '이 감시를 지울까요?', rows: [['주소', w.url], ['알릴 조건', w.intent], ['상태', statusText(w)]],
            note: '이 감시로 받은 알림도 함께 사라져요. 되돌리면 같은 주소와 조건으로 감시를 새로 만들어요(지난 알림은 돌아오지 않고, 감시가 ' + LIMIT + '개로 꽉 차 있으면 만들 수 없어요).', okLabel: '지우기' },
          act: function () { return db().then(function (c) { return c.rpc('taloric_delete_watch', { p_id: w.id }); }).then(check); } })
          .then(function (r) { if (r.ok) say('지웠어요.'); return load(); }, function (e) { say(errText(e), true); });
      }, 'danger');
      li.appendChild(row);
      listEl.appendChild(li);
    });
  }

  function load() {
    return db().then(function (c) {
      return Promise.all([
        c.from('taloric_watches').select(WATCH_COLS).order('created_at', { ascending: false }),
        c.from('taloric_notifications').select('id,kind,title,body,url,created_at,read_at,run_id').order('created_at', { ascending: false }).limit(50)
      ]);
    }).then(function (rs) {
      if (rs[0].error || rs[1].error) { say('목록을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.', true); return; }
      watches = rs[0].data || []; notifs = rs[1].data || [];
      renderWatches(); renderNotifs();
      document.dispatchEvent(new CustomEvent('watch:loaded'));
      paintBadge(notifs.filter(function (n) { return !n.read_at; }).length);
    }).catch(function () { say('목록을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.', true); });
  }

  // ---- 열고 닫기 ----
  function showTab(name) {
    tab = TABS.indexOf(name) >= 0 ? name : 'watch';
    panel.setAttribute('data-tab', tab);
    TABS.forEach(function (t) { var b = $('wTab' + t.charAt(0).toUpperCase() + t.slice(1)); if (b) { b.setAttribute('aria-selected', String(t === tab)); b.tabIndex = t === tab ? 0 : -1; } });
    document.dispatchEvent(new CustomEvent('watch:tab', { detail: { tab: tab } }));
  }
  function openPanel(name) {
    if (!available) return;
    showTab(typeof name === 'string' ? name : tab);
    var scrim = $('scrim');
    if (scrim && !scrim.hidden) scrim.click();      // 모바일 서랍을 닫는다
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    say('');
    load();
    clearInterval(timers.panel);
    timers.panel = setInterval(function () { if (!document.hidden) load(); }, 60 * 1000);
    closeBtn.focus({ preventScroll: true });
  }
  function closePanel() {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    clearInterval(timers.panel);
  }

  TABS.forEach(function (t) { var b = $('wTab' + t.charAt(0).toUpperCase() + t.slice(1)); if (b) b.addEventListener('click', function () { showTab(t); }); });
  showTab('watch');
  btn.addEventListener('click', function () { if (panel.hidden) openPanel(); else closePanel(); });
  closeBtn.addEventListener('click', function () { closePanel(); btn.focus(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !panel.hidden) { closePanel(); btn.focus(); }
  });
  // 대화로 돌아가는 동작을 하면 화면을 닫는다
  ['history', 'newBtn', 'composer'].forEach(function (id) {
    var n = $(id);
    if (n) n.addEventListener('click', function () { closePanel(); });
  });

  // 알림을 읽음으로: 눌러야만 표시한다 (열자마자 지우면 어떤 알림이 새것인지 알 수 없어서)
  readAll.addEventListener('click', function () {
    act(db().then(function (c) { return c.rpc('taloric_mark_read', { p_ids: null }); }));
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var u = urlIn.value.trim(), t = intentIn.value.trim();
    var ok = false;
    try { var p = new URL(u); ok = p.protocol === 'http:' || p.protocol === 'https:'; } catch (er) { ok = false; }
    if (!ok) { say('http나 https로 시작하는 웹 주소를 넣어 주세요.', true); return; }
    if (!t) { say('언제 알려 드릴지 한 줄로 적어 주세요.', true); return; }
    submit.disabled = true;
    say('');
    Act.run({ kind: 'watch.create', label: '감시를 만들었어요: ' + host(u),
      preview: { title: '이 페이지를 지켜볼까요?', rows: [['주소', u], ['알릴 조건', t], ['확인 간격', '6시간 이상마다 (첫 확인은 5분 안에)'], ['개수', (watches.length + 1) + ' / ' + LIMIT]],
        note: 'Taloric 서버가 이 주소를 읽어요(읽기만 하고, 로그인이 필요한 곳은 못 읽어요). 바뀐 곳이 있으면 AI가 조건에 맞는지 판단해서 비용이 조금 들어요.', okLabel: '만들기' },
      act: function () { say('만드는 중…'); return db().then(function (c) { return c.rpc('taloric_create_watch', { p_url: u, p_intent: t }); }).then(check).then(function (r) { return { after: { id: r.data, url: u, intent: t } }; }); } })
      .then(function (r) {
        submit.disabled = false;
        if (r.cancelled) { say(''); return; }
        urlIn.value = ''; intentIn.value = '';
        say('만들었어요. 5분 안에 첫 확인을 하고 알림함에 알려 드려요.');
        if (window.TaloricPush) window.TaloricPush.ensure();   // 앱을 닫아도 알림이 오게(브라우저 허용 창)
        load();
      }, function (er) { submit.disabled = false; say(errText(er), true); });
  });

  proactive.addEventListener('change', function () {
    var want = proactive.checked;
    db().then(function (c) { return c.rpc('taloric_set_proactive', { p_on: want }); }).then(function (r) {
      if (r.error) { proactive.checked = !want; say(errText(r.error), true); return; }
      say(want ? '이제 중요한 알림이 있으면 Taloric이 먼저 말을 걸어요.' : '먼저 말 걸기를 껐어요.');
      if (want) maybeSpeak();
    }).catch(function () { proactive.checked = !want; say(errText(null), true); });
  });

  // ---- 로그인 상태 따라가기 ----
  A.onChange(function (s) { if (s.signedIn) probe(); else reset(); });
  window.TaloricWatch = { open: function (name) { if (available) openPanel(name || 'watch'); return available; }, tab: showTab, reload: load, close: closePanel };
  if (signedIn()) probe();
})();
