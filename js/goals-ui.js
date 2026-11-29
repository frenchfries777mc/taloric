/* 목표 화면 (TaloricGoalsUI): 설정의 "목표" 탭(켜고 끄기, 목표 만들기·고치기·체크·지우기, 연결, 다음 할 일 추천)과
   대화 안의 목표 카드(체크리스트), 그리고 "목표: …" 같은 말을 알아듣고 목표를 만드는 흐름(run).
   데이터와 서버는 js/goals.js 가 맡는다. 화면에 넣는 글은 전부 textContent 로만 넣는다(AI가 쓴 단계도 믿지 않는다).
   서버 표가 없거나(SQL 적용 전) 로그인하지 않았으면 탭도 카드도 나오지 않는다. 기본은 꺼짐이다. */
(function () {
  'use strict';
  var G = window.TaloricGoals, A = window.TaloricAuth, S = window.TaloricSettings;
  if (!G || !A) return;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(label, cls, fn, aria) { var b = el('button', cls || 'btn', label); b.type = 'button'; if (aria) b.setAttribute('aria-label', aria); b.addEventListener('click', fn); return b; }
  function ago(iso) {
    var s = (Date.now() - Date.parse(iso)) / 1000;
    if (!iso || !(s >= 0)) return '';
    return s < 60 ? '방금' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 86400 ? Math.floor(s / 3600) + '시간 전' : Math.floor(s / 86400) + '일 전';
  }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return String(u || '').slice(0, 40); } }
  // 다시 그려도 키보드 위치가 사라지지 않게: data-k 가 같은 칸으로 돌아간다
  function keep(root, fn) {
    var a = document.activeElement, k = a && root.contains(a) && a.getAttribute ? a.getAttribute('data-k') : null;
    fn();
    if (k) { var n = root.querySelector('[data-k="' + k + '"]'); if (n) n.focus({ preventScroll: true }); }
  }

  // ---- 연결(감시, 사이트 소식, 기억)의 지금 상태 한 줄 ----
  var src = null, srcAt = 0, srcBusy = false;
  function linkInfo(l) {
    var s = src || { watches: [], topics: [], memories: [] };
    if (l.kind === 'watch') {
      var w = s.watches.filter(function (x) { return x.id === l.ref; })[0];
      if (!src) return { name: '감시: ' + (l.label || '…'), status: '' };
      return { name: '감시: ' + (w ? host(w.url) : l.label || '감시'), status: !w ? '지워진 감시예요' : w.status === 'active' ? '지켜보는 중' + (w.last_change_at ? ' · 마지막 알림 ' + ago(w.last_change_at) : '') : w.status === 'paused' ? '일시정지' : '읽을 수 없어서 멈췄어요' };
    }
    if (l.kind === 'site_topic') {
      var t = s.topics.filter(function (x) { return x.topic === l.ref; })[0];
      return { name: '사이트 소식: ' + (t ? t.label : l.label || l.ref), status: !src ? '' : t ? '소식 받는 중' : '구독이 꺼져 있어요' };
    }
    if (l.kind === 'memory') {
      var m = s.memories.filter(function (x) { return x.id === l.ref; })[0];
      return { name: '기억: ' + (m ? m.text : l.label || '…').slice(0, 60), status: !src ? '' : m ? '' : '지워진 기억이에요' };
    }
    return { name: l.label || l.ref, status: '' };
  }
  function linkNotes(g) { return g.links.map(function (l) { var i = linkInfo(l); return i.name + (i.status ? ' (' + i.status + ')' : ''); }); }
  function loadSources(done) {
    if (srcBusy || (src && Date.now() - srcAt < 60000)) return;
    srcBusy = true;
    G.sources().then(function (s) { src = s; srcAt = Date.now(); }, function () {}).then(function () { srcBusy = false; if (done) done(); });
  }

  // 다음 할 일 추천 결과(목표 id → {busy|text|err}). 저장하지 않는다.
  var sug = {};
  function suggest(g, redraw) {
    sug[g.id] = { busy: true }; redraw();
    G.suggest(g, linkNotes(g)).then(function (t) { sug[g.id] = t ? { text: t } : { err: '제안을 받지 못했어요. 다시 눌러 주세요.' }; }, function (e) { sug[g.id] = { err: G.errText(e) }; }).then(redraw);
  }
  function sugBox(g, redraw) {
    var s = sug[g.id], box = el('div', 'g-sug');
    if (!s) return null;
    if (s.busy) { box.appendChild(el('p', 'g-note', '다음 할 일을 생각하는 중이에요…')); return box; }
    if (s.err) { box.appendChild(el('p', 'g-note bad', s.err)); return box; }
    box.appendChild(el('p', 'g-sug-text', '💡 ' + s.text));
    var row = el('div', 'g-acts');
    if (g.steps.length < G.LIMITS.steps) row.appendChild(btn('단계로 추가', 'btn', function () { var t = s.text; delete sug[g.id]; G.addStep(g.id, t).catch(function () {}); }));
    row.appendChild(btn('닫기', 'btn', function () { delete sug[g.id]; redraw(); }));
    box.appendChild(row);
    return box;
  }

  // =========================== 설정의 "목표" 탭 ===========================
  var box = null, sw, note, body, form, input, msgEl, listEl, wipeBtn;
  var ui = { open: {}, edit: '', confirm: '', pick: '', busy: false, drafts: {}, wipe: false, tm: null };

  function say(text, bad) { if (!msgEl) return; msgEl.textContent = text || ''; msgEl.classList.toggle('bad', !!bad); }
  function fail(e) { say(G.errText(e), true); }
  function busy(b) { ui.busy = b; if (!box) return; form.querySelectorAll('button').forEach(function (x) { x.disabled = b; }); }

  function field(k, ph, max, onEnter) {
    var i = el('input', 'mem-input'); i.type = 'text'; i.maxLength = max; i.placeholder = ph || ''; i.setAttribute('aria-label', ph || '글'); i.setAttribute('data-k', k);
    i.value = ui.drafts[k] || '';
    i.addEventListener('input', function () { ui.drafts[k] = i.value; });
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onEnter(i.value); } if (e.key === 'Escape' && ui.edit) { ui.edit = ''; draw(); } });
    return i;
  }

  function stepRow(g, s) {
    var li = el('li', 'g-step');
    if (ui.edit === 's:' + s.id) {
      ui.drafts['e:' + s.id] = ui.drafts['e:' + s.id] == null ? s.text : ui.drafts['e:' + s.id];
      var save = function (v) { var t = String(v).trim(); ui.edit = ''; delete ui.drafts['e:' + s.id]; if (t && t !== s.text) G.editStep(s.id, t).catch(fail); else draw(); };
      var inp = field('e:' + s.id, '단계 고치기', G.LIMITS.step, save);
      li.appendChild(inp); li.appendChild(btn('저장', 'btn pri small', function () { save(inp.value); })); li.appendChild(btn('취소', 'btn small', function () { ui.edit = ''; delete ui.drafts['e:' + s.id]; draw(); }));
      return li;
    }
    var lab = el('label', 'g-check'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.done; cb.setAttribute('data-k', 'c:' + s.id);
    cb.addEventListener('change', function () { G.setStepDone(s.id, cb.checked).catch(fail); });
    lab.appendChild(cb); lab.appendChild(el('span', 'g-st' + (s.done ? ' done' : ''), s.text));
    li.appendChild(lab);
    li.appendChild(btn('고치기', 'btn small', function () { ui.edit = 's:' + s.id; draw(); }, '단계 고치기: ' + s.text));
    li.appendChild(btn('×', 'btn small', function () { G.removeStep(s.id).catch(fail); }, '단계 지우기: ' + s.text));
    return li;
  }

  function linksBox(g) {
    var wrap = el('div', 'g-links');
    wrap.appendChild(el('h5', null, '연결 (' + g.links.length + '/' + G.LIMITS.links + ')'));
    if (!g.links.length) wrap.appendChild(el('p', 'g-note', '감시, 사이트 소식, 기억을 연결해 두면 진행을 같이 볼 수 있어요.'));
    var ul = el('ul', 'g-linklist');
    g.links.forEach(function (l) {
      var i = linkInfo(l), li = el('li', 'g-link');
      li.appendChild(el('span', 'g-link-name', i.name));
      if (i.status) li.appendChild(el('span', 'g-link-st', i.status));
      li.appendChild(btn('×', 'btn small', function () { G.removeLink(l.id).catch(fail); }, '연결 끊기: ' + i.name));
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    if (g.links.length >= G.LIMITS.links) return wrap;
    if (ui.pick !== g.id) { wrap.appendChild(btn('연결 추가', 'btn small', function () { ui.pick = g.id; src = null; draw(); loadSources(draw); })); return wrap; }
    var have = {}; g.links.forEach(function (l) { have[l.kind + '|' + l.ref] = 1; });
    var sel = el('select', 'mem-input'), n = 0; sel.setAttribute('aria-label', '연결할 것'); sel.setAttribute('data-k', 'sel:' + g.id);
    function group(label, items) {
      var og = el('optgroup'); og.label = label;
      items.forEach(function (x) { if (have[x.v]) return; var o = el('option', null, x.t); o.value = x.v; og.appendChild(o); n++; });
      if (og.children.length) sel.appendChild(og);
    }
    var s = src || { watches: [], topics: [], memories: [] };
    group('내 감시', s.watches.map(function (w) { return { v: 'watch|' + w.id, t: host(w.url) + ' · ' + String(w.intent || '').slice(0, 30) }; }));
    group('사이트 소식', s.topics.map(function (t) { return { v: 'site_topic|' + t.topic, t: t.label }; }));
    group('내 기억', s.memories.map(function (m) { return { v: 'memory|' + m.id, t: String(m.text).slice(0, 40) }; }));
    var row = el('div', 'g-add');
    if (!src) row.appendChild(el('p', 'g-note', '불러오는 중이에요…'));
    else if (!n) row.appendChild(el('p', 'g-note', '연결할 수 있는 감시, 소식, 기억이 아직 없어요.'));
    else {
      row.appendChild(sel);
      row.appendChild(btn('연결', 'btn pri small', function () {
        var p = sel.value.split('|'), kind = p.shift(), ref = p.join('|'), label = sel.options[sel.selectedIndex].textContent;
        ui.pick = ''; G.addLink(g.id, kind, ref, label).catch(fail);
      }));
    }
    row.appendChild(btn('닫기', 'btn small', function () { ui.pick = ''; draw(); }));
    wrap.appendChild(row);
    return wrap;
  }

  function item(g) {
    var p = G.progress(g), open = !!ui.open[g.id], it = el('div', 'g-item' + (g.status === 'done' ? ' done' : ''));
    var head = el('div', 'g-head');
    if (ui.edit === 't:' + g.id) {
      ui.drafts['e:' + g.id] = ui.drafts['e:' + g.id] == null ? g.title : ui.drafts['e:' + g.id];
      var saveT = function (v) { var t = String(v).trim(); ui.edit = ''; delete ui.drafts['e:' + g.id]; if (t && t !== g.title) G.updateGoal(g.id, { title: t }).catch(fail); else draw(); };
      var ti = field('e:' + g.id, '목표 이름 고치기', G.LIMITS.title, saveT);
      head.appendChild(ti); head.appendChild(btn('저장', 'btn pri small', function () { saveT(ti.value); })); head.appendChild(btn('취소', 'btn small', function () { ui.edit = ''; delete ui.drafts['e:' + g.id]; draw(); }));
      it.appendChild(head);
    } else {
      var tog = el('button', 'g-toggle'); tog.type = 'button'; tog.setAttribute('aria-expanded', String(open)); tog.setAttribute('data-k', 't:' + g.id);
      tog.appendChild(el('span', 'g-caret', open ? '▾' : '▸')); tog.appendChild(el('span', 'g-title', g.title));
      tog.addEventListener('click', function () { ui.open[g.id] = !open; if (!open) loadSources(draw); draw(); });
      head.appendChild(tog);
      head.appendChild(el('span', 'g-prog', g.status === 'done' ? '완료' : p.total ? p.done + '/' + p.total : '단계 없음'));
      it.appendChild(head);
    }
    if (!open) return it;
    var bd = el('div', 'g-body');
    var ul = el('ul', 'g-steps');
    g.steps.forEach(function (s) { ul.appendChild(stepRow(g, s)); });
    if (!g.steps.length) bd.appendChild(el('p', 'g-note', '아직 단계가 없어요. 아래에 적거나 "다음 할 일 추천"을 눌러 보세요.'));
    bd.appendChild(ul);
    if (g.steps.length < G.LIMITS.steps) {
      var addRow = el('div', 'g-add'), key = 'n:' + g.id;
      var go = function (v) { var t = String(v).trim(); if (!t) return; delete ui.drafts[key]; G.addStep(g.id, t).catch(fail); };
      var ni = field(key, '새 단계 적기', G.LIMITS.step, go);
      addRow.appendChild(ni); addRow.appendChild(btn('추가', 'btn small', function () { go(ni.value); }));
      bd.appendChild(addRow);
    }
    bd.appendChild(linksBox(g));
    var sb = sugBox(g, draw); if (sb) bd.appendChild(sb);
    var acts = el('div', 'g-acts');
    var sg = btn('다음 할 일 추천', 'btn small', function () { suggest(g, draw); }); sg.title = G.COST; sg.disabled = !!(sug[g.id] && sug[g.id].busy);
    acts.appendChild(sg);
    acts.appendChild(btn('이름 고치기', 'btn small', function () { ui.edit = 't:' + g.id; draw(); }));
    acts.appendChild(btn(g.status === 'done' ? '다시 열기' : '완료로 표시', 'btn small', function () { G.updateGoal(g.id, { status: g.status === 'done' ? 'active' : 'done' }).catch(fail); }));
    var del = btn(ui.confirm === g.id ? '정말 지울까요?' : '지우기', 'btn small danger' + (ui.confirm === g.id ? ' confirm' : ''), function () {
      if (ui.confirm !== g.id) { ui.confirm = g.id; clearTimeout(ui.tm); ui.tm = setTimeout(function () { ui.confirm = ''; draw(); }, 3000); draw(); return; }
      ui.confirm = ''; G.removeGoal(g.id).catch(fail);
    });
    del.setAttribute('data-k', 'del:' + g.id);
    acts.appendChild(del);
    bd.appendChild(acts);
    bd.appendChild(el('p', 'g-note', '"다음 할 일 추천"은 ' + G.COST + '. 하루 ' + 20 + '번까지예요.'));
    it.appendChild(bd);
    return it;
  }

  function draw() {
    if (!box) return;
    keep(box, function () {
      var st = G.state(), on = st.enabled;
      sw.setAttribute('aria-checked', String(on));
      note.textContent = on ? '켜져 있어요. 목표와 단계는 내 계정에만 저장돼요. 대화에서 "목표: 시험 합격"처럼 말해도 만들 수 있어요.' : '꺼져 있어요. 켜기 전에는 아무것도 저장하거나 AI에게 보내지 않아요.';
      body.hidden = !on;
      wipeBtn.textContent = ui.wipe ? '정말 모두 지울까요? 한 번 더 누르세요' : '내 목표 모두 지우기';
      wipeBtn.classList.toggle('confirm', ui.wipe);
      if (!on) return;
      listEl.textContent = '';
      if (!st.loaded) listEl.appendChild(el('p', 'g-note', '불러오는 중이에요…'));
      else if (!st.goals.length) listEl.appendChild(el('p', 'g-note', '아직 목표가 없어요. 위에 적어서 시작해 보세요.'));
      st.goals.forEach(function (g) { listEl.appendChild(item(g)); });
    });
  }

  function add(withAI) {
    var t = input.value.trim();
    if (!t) { say('목표를 한 줄로 적어 주세요.', true); return; }
    busy(true); say(withAI ? '단계를 나누는 중이에요…' : '만드는 중이에요…');
    var warn = '';
    (withAI ? G.planSteps(t).catch(function (e) { warn = G.errText(e); return []; }) : Promise.resolve([]))
      .then(function (steps) { return G.create(t, steps).then(function (id) { return { id: id, n: steps.length }; }); })
      .then(function (r) { input.value = ''; delete ui.drafts['new']; ui.open[r.id] = true; say(r.n ? '만들고 ' + r.n + '단계로 나눴어요.' : '만들었어요.' + (warn ? ' ' + warn : '')); draw(); }, fail)
      .then(function () { busy(false); });
  }

  function build() {
    box = S.addSection('목표');
    box.appendChild(el('p', null, '이루고 싶은 목표를 단계로 나눠 두고, 하나씩 체크하면서 진행해요. 감시와 사이트 소식, 기억을 목표에 연결해 둘 수 있어요. 기본은 꺼짐이에요.'));
    var row = el('div', 'row'), t = el('div', 't');
    t.appendChild(el('b', null, '목표 기능 쓰기')); note = el('span'); t.appendChild(note);
    sw = el('button', 'sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', '목표 기능 쓰기');
    sw.addEventListener('click', function () {
      var want = !G.enabled(); sw.disabled = true; say('');
      G.setEnabled(want).then(function () { return want ? G.load() : null; }).catch(fail).then(function () { sw.disabled = false; draw(); });
    });
    row.appendChild(t); row.appendChild(sw); box.appendChild(row);
    body = el('div', 'g-main');
    form = el('div', 'g-new');
    input = field('new', '새 목표 (예: 시험 합격하기)', G.LIMITS.title, function () { add(false); });
    var acts = el('div', 'g-acts');
    acts.appendChild(btn('추가', 'btn', function () { add(false); }));
    var ai = btn('추가하고 AI가 단계 나누기', 'btn pri', function () { add(true); }); ai.title = G.COST;
    acts.appendChild(ai);
    form.appendChild(input); form.appendChild(acts);
    form.appendChild(el('p', 'g-note', 'AI로 나누면 ' + G.COST + '. 하루 20번, 15초에 한 번까지예요.'));
    body.appendChild(form);
    msgEl = el('p', 'wp-msg'); msgEl.setAttribute('role', 'status'); body.appendChild(msgEl);
    listEl = el('div', 'g-list'); body.appendChild(listEl);
    box.appendChild(body);
    wipeBtn = btn('내 목표 모두 지우기', 'btn danger small', function () {
      if (!ui.wipe) { ui.wipe = true; clearTimeout(ui.tm); ui.tm = setTimeout(function () { ui.wipe = false; draw(); }, 3000); draw(); return; }
      ui.wipe = false; G.removeAll().then(function () { say('모두 지웠어요.'); }, fail).then(draw);
    });
    var w = el('div', 'g-wipe'); w.appendChild(wipeBtn); box.appendChild(w);
    draw();
  }
  function teardown() { if (box) S.removeSection(box); box = null; src = null; sug = {}; ui.open = {}; ui.drafts = {}; ui.edit = ''; ui.pick = ''; }

  // =========================== 대화 안의 목표 카드 ===========================
  function card(node, goalId) {
    if (!G.UUID.test(String(goalId || ''))) return;
    var b = el('div', 'bubble goal-card'); b.setAttribute('role', 'group'); b.setAttribute('aria-label', '목표 체크리스트');
    var first = node.firstChild;
    node.insertBefore(b, first ? first.nextSibling : null);
    function paint() {
      keep(b, function () {
        b.textContent = '';
        var st = G.state();
        if (!G.on()) { b.appendChild(el('p', 'g-note', G.available() ? '목표 기능이 꺼져 있어요. 설정의 "목표"에서 켜면 볼 수 있어요.' : '목표를 불러올 수 없어요. 로그인했는지 확인해 주세요.')); return; }
        if (!st.loaded) { b.appendChild(el('p', 'g-note', '목표를 불러오는 중이에요…')); return; }
        var g = G.find(goalId);
        if (!g) { b.appendChild(el('p', 'g-note', '이 목표는 이제 없어요.')); return; }
        var p = G.progress(g), head = el('div', 'g-head');
        head.appendChild(el('b', 'g-title', g.title));
        head.appendChild(el('span', 'g-prog', g.status === 'done' ? '완료' : p.total ? p.done + '/' + p.total : '단계 없음'));
        b.appendChild(head);
        var ul = el('ul', 'g-steps');
        g.steps.forEach(function (s) {
          var li = el('li', 'g-step'), lab = el('label', 'g-check'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.done; cb.setAttribute('data-k', 'c:' + s.id);
          cb.addEventListener('change', function () { G.setStepDone(s.id, cb.checked).catch(function () {}); });
          lab.appendChild(cb); lab.appendChild(el('span', 'g-st' + (s.done ? ' done' : ''), s.text)); li.appendChild(lab); ul.appendChild(li);
        });
        b.appendChild(ul);
        var sb = sugBox(g, paint); if (sb) b.appendChild(sb);
        var acts = el('div', 'g-acts'), sg = btn('다음 할 일 추천', 'btn small', function () { suggest(g, paint); });
        sg.title = G.COST; sg.disabled = !!(sug[g.id] && sug[g.id].busy);
        acts.appendChild(sg);
        acts.appendChild(btn('목표 탭에서 보기', 'btn small', function () {
          if (!S) return; S.open();
          var t = box && document.getElementById('tab-' + box.id); if (t) t.click();
        }));
        b.appendChild(acts);
      });
    }
    var f = function () { if (!b.isConnected) { G.offChange(f); return; } paint(); };
    G.onChange(f);
    paint();
    if (G.on() && !G.state().loaded) G.load().catch(function () {});
  }

  // =========================== 채팅에서 목표 만들기 ===========================
  // "목표: …" 같은 말이면 확인 카드에 쓸 정보(kind 'goal')를 돌려준다. 기능이 꺼져 있으면 null(보통 대화로 간다).
  function detect(text) {
    if (!G.on()) return null;
    var d = G.detect(text);
    return d ? G.intentInfo(d) : null;
  }

  function showBot(App, c, m, cls) {
    if (!App.isActive || !App.isActive(c)) return;
    var n = App.addBubble('bot', m.text, m); if (cls) n.classList.add(cls);
    App.thread.hidden = false; App.empty.hidden = true; App.scrollDown();
  }
  // 확인 카드에서 [맞아요]를 누른 뒤: AI가 단계를 나누고(사용자가 허락한 1번), 목표를 저장하고, 체크리스트 카드를 보여 준다.
  function run(c, plan) {
    var App = window.TaloricApp; if (!App) return;
    var node = App.addBubble('bot', ''); node.classList.add('typing'); node.firstChild.setAttribute('data-label', '목표를 단계로 나누는 중…');
    App.thread.hidden = false; App.empty.hidden = true; App.scrollDown();
    App.setBusy(true);
    var warn = '';
    G.planSteps(plan.title).catch(function (e) { warn = G.errText(e); return []; })
      .then(function (steps) { return G.create(plan.title, steps).then(function (id) { return { id: id, n: steps.length }; }); })
      .then(function (r) {
        node.remove();
        var text = r.n ? '목표를 만들고 ' + r.n + '단계로 나눴어요. 하나씩 체크하면서 진행해요. 설정의 "목표"에서 고치고 지울 수 있어요.'
          : '목표를 만들었어요. ' + (warn || '단계를 나누지는 못했어요.') + ' 단계는 설정의 "목표"에서 직접 적거나 "다음 할 일 추천"을 눌러 보세요.';
        showBot(App, c, App.persistGoal(c, text, r.id));
      }, function (e) {
        node.remove();
        var m = App.persistBot(c, '목표를 만들지 못했어요. ' + G.errText(e));
        showBot(App, c, m, 'err');
      })
      .then(function () { App.setBusy(false); App.renderHistory(); });
  }

  // =========================== 로그인 상태 따라가기 ===========================
  var starting = false;
  function start() {
    if (starting || box) return;
    starting = true;
    G.probe().then(function (ok) {
      starting = false;
      if (!ok || box) return;
      build();
      if (G.enabled()) G.load().catch(function () {});
    });
  }
  G.onChange(function () { draw(); });
  A.onChange(function (s) { if (s.signedIn) start(); else { teardown(); G.reset(); } });
  if (G.signedIn()) start();

  window.TaloricGoalsUI = { detect: detect, run: run, card: card };
})();
