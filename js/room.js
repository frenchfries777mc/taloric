/* 같이 쓰기 방 (TaloricRoom, 대화 공유 2단계). js/share.js 가 링크를 열었을 때 mode 가 'room' 이면 이 화면을 붙인다.
   - 링크를 아는 로그인한 사람이 한 방에서 같이 글을 쓰고 AI 답을 같이 본다(최대 5명). 로그인 전에는 읽기만 되고, 쓰려 하면 로그인 창이 뜬다.
   - 서버 함수만 쓴다: taloric_room_join / poll / say / answer / kick (supabase/migrations/20261201100000_taloric_rooms.sql). 글은 서버가 다시 가려서 저장한다.
   - AI 답은 글을 보낸 사람의 브라우저가 그 사람의 로그인으로 부른다(TaloricAgent.run, room: true). 그래서 비용은 질문한 사람 몫이고, 내 폴더·기억·활동 기록은 방 답에 쓰이지 않는다.
     한 번에 한 사람 질문에만 답하고, 그동안 다른 사람이 보낸 글은 글만 남는다.
   - 새 글은 가져오기(폴링): 보이는 탭 3초, 숨긴 탭 15초, 10분 조용하면 쉬었다가 누르거나 돌아오면 다시 시작한다.
   순수 함수(who, parsePoll, ordered, errText, aiMessages, copyMessages)는 Node 에서도 돈다(test/room.test.js). */
(function (root) {
  'use strict';

  var MAX_TEXT = 4000;

  function who(idx) { idx = Number(idx) || 0; return idx === 1 ? '방장' : '손님 ' + idx; }
  function mention(idx, me) { return idx === me ? '내' : who(idx) + ' 님'; }

  // 서버가 준 새로 보기 결과를 거른다
  function parsePoll(r) {
    if (!r || typeof r !== 'object') return null;
    var msgs = (Array.isArray(r.msgs) ? r.msgs : []).slice(0, 100).filter(function (m) { return m && typeof m.text === 'string' && m.text && Number(m.id) > 0; }).map(function (m) {
      var o = { id: Number(m.id), member: Math.max(1, Math.min(99, Number(m.member) || 1)), role: m.role === 'bot' ? 'bot' : 'user', text: m.text.slice(0, MAX_TEXT), ts: Number(m.ts) || 0 };
      if (o.role === 'bot' && Array.isArray(m.sources)) {
        var src = m.sources.slice(0, 5).filter(function (x) { return x && typeof x.title === 'string' && typeof x.url === 'string'; }).map(function (x) {
          var y = { title: x.title.slice(0, 120), url: x.url.slice(0, 300) };
          if (typeof x.license === 'string') y.license = x.license.slice(0, 40);
          if (typeof x.kind === 'string') y.kind = x.kind.slice(0, 8);
          return y;
        });
        if (src.length) o.sources = src;
      }
      return o;
    });
    return {
      me: Number(r.me) > 0 ? Number(r.me) : null,
      kicked: r.kicked === true,
      owner: r.owner === true,
      members: (Array.isArray(r.members) ? r.members : []).map(Number).filter(function (n) { return n > 0 && n < 100; }).slice(0, 20),
      busy: Number(r.busy) > 0 ? Number(r.busy) : null,
      msgs: msgs
    };
  }

  // 화면 줄을 번호 순서대로 두기 위해, 번호 id 가 들어갈 자리(처음으로 더 큰 번호가 나오는 위치)를 찾는다
  function slotOf(ids, id) { for (var i = 0; i < ids.length; i++) if (ids[i] > id) return i; return ids.length; }

  // AI 에게 보낼 대화: 방을 만들 때의 사본 + 방 안의 글. 여럿이 쓰니 사람 말에는 이름표를 붙인다. 마지막은 질문한 사람의 말이어야 한다.
  function aiMessages(base, room, upToId) {
    var out = (base || []).map(function (m) { return { role: m.role === 'bot' ? 'bot' : 'user', text: String(m.text || '').slice(0, MAX_TEXT), ts: Number(m.ts) || 0 }; });
    (room || []).forEach(function (m) {
      if (upToId && m.id > upToId) return;
      out.push({ role: m.role === 'bot' ? 'bot' : 'user', text: m.role === 'bot' ? m.text : '[' + who(m.member) + '] ' + m.text, ts: m.ts || 0 });
    });
    return out;
  }
  // 내 대화로 복사할 글(다른 사람 말에는 이름표)
  function copyMessages(base, room, me) {
    var out = (base || []).map(function (m) { var o = { role: m.role === 'bot' ? 'bot' : 'user', text: m.text, ts: m.ts || 0 }; if (m.sources) o.sources = m.sources; return o; });
    (room || []).forEach(function (m) {
      var o = { role: m.role, text: m.role === 'user' && m.member !== me ? '[' + who(m.member) + '] ' + m.text : m.text, ts: m.ts || 0 };
      if (m.sources) o.sources = m.sources;
      out.push(o);
    });
    return out;
  }

  var ERR = [
    [/taloric_room_rate/, '조금 천천히 보내 주세요.'],
    [/taloric_room_msgs/, '이 방은 글이 가득 찼어요.'],
    [/taloric_room_size|taloric_share_space/, '이 방은 지금 더 쓸 수 없어요.'],
    [/taloric_room_kicked/, '방에서 나가졌어요.'],
    [/taloric_room_full/, '방이 가득 찼어요. 읽기만 할 수 있어요.'],
    [/taloric_room_gone/, '방이 끝났어요.'],
    [/taloric_room_empty/, '보낼 글이 없어요.'],
    [/taloric_room_nolock/, 'AI 답을 올리지 못했어요.'],
    [/taloric_login/, '로그인이 풀렸어요. 다시 로그인해 주세요.']
  ];
  function errText(e) {
    var s = String((e && (e.message || e.code)) || '');
    for (var i = 0; i < ERR.length; i++) if (ERR[i][0].test(s)) return ERR[i][1];
    return '지금은 보낼 수 없어요. 잠시 뒤에 다시 해 주세요.';
  }

  var api = { who: who, mention: mention, parsePoll: parsePoll, slotOf: slotOf, aiMessages: aiMessages, copyMessages: copyMessages, errText: errText };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TaloricRoom = api;
  var doc = root.document;
  if (!doc) return;

  // ================= 화면 =================
  var A = root.TaloricAuth;
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function signedIn() { return !!(A && (A.state() || {}).signedIn); }
  function App() { return root.TaloricApp; }
  function client() { return A.client(); }
  var SEND_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M12 2.5a1.4 1.4 0 0 1 1 .42l7.2 7.4a1.4 1.4 0 0 1-1 2.38H15v7.8a1.4 1.4 0 0 1-1.4 1.4h-3.2A1.4 1.4 0 0 1 9 20.5v-7.8H4.8a1.4 1.4 0 0 1-1-2.38L11 2.92a1.4 1.4 0 0 1 1-.42z"/></svg>';

  // view: 링크를 연 화면 틀(.sh-view). data: cleanOpen 결과({title, messages, expires}). host: { close(), daysLeft }
  function mount(view, token, data, host) {
    var alive = true, st = { me: null, kicked: false, owner: false, members: [], busy: null }, cursor = 0, seen = {}, ids = [], rows = {}, roomMsgs = [];
    var timer = null, lastChange = Date.now(), paused = false, pollBusy = false, sending = false, answering = null, joinTried = false, full = false, gone = false;

    view.textContent = '';
    var band = el('div', 'sh-band');
    band.appendChild(el('span', 'sh-ro', '같이 쓰기'));
    band.appendChild(el('span', 'sh-bt', data.title));
    var cnt = el('span', 'sh-exp', '');
    band.appendChild(cnt);
    var left = host.daysLeft(data.expires);
    if (left != null) band.appendChild(el('span', 'sh-exp', left <= 1 ? '오늘 끝남' : left + '일 남음'));
    var people = el('button', 'btn', '참가자'); people.type = 'button'; people.hidden = true; people.setAttribute('aria-expanded', 'false');
    var copyBtn = el('button', 'btn', '내 대화로 복사'); copyBtn.type = 'button';
    var cls = el('button', 'btn', '닫기'); cls.type = 'button';
    band.appendChild(people); band.appendChild(copyBtn); band.appendChild(cls);
    view.appendChild(band);
    var panel = el('div', 'rm-people'); panel.hidden = true; view.appendChild(panel);

    var list = el('div', 'sh-msgs'); view.appendChild(list);
    // 방을 만들 때의 사본
    data.messages.forEach(function (m) { list.appendChild(bubbleRow(m.role, m.text, m.sources, 0)); });
    var busyRow = el('div', 'rm-busy'); busyRow.hidden = true; busyRow.setAttribute('role', 'status'); list.appendChild(busyRow);

    var note = el('p', 'sh-msg rm-note'); note.setAttribute('role', 'alert'); view.appendChild(note);
    var form = el('form', 'composer rm-composer'); form.autocomplete = 'off';
    var pill = el('div', 'pill');
    var ta = el('textarea'); ta.rows = 1; ta.maxLength = MAX_TEXT; ta.placeholder = '메시지를 입력하세요'; ta.setAttribute('aria-label', '메시지');
    var sendBtn = el('button', 'icon-btn send'); sendBtn.type = 'submit'; sendBtn.setAttribute('aria-label', '보내기'); sendBtn.innerHTML = SEND_SVG;
    pill.appendChild(ta); pill.appendChild(sendBtn); form.appendChild(pill); view.appendChild(form);
    var lock = el('div', 'sh-lockbar'); var lockBox = el('button', 'sh-lockbox rm-lock', ''); lockBox.type = 'button'; lock.appendChild(lockBox); view.appendChild(lock);

    function bubbleRow(role, text, sources, member, id) {
      var row = el('div', 'msg ' + role), col = el('div', 'rm-col'), b = el('div', 'bubble');
      if (member) { var w = el('div', 'rm-who rm-m' + (member % 6), role === 'bot' ? 'Taloric · ' + mention(member, st.me) + ' 질문' : (member === st.me ? '나' : who(member))); w.setAttribute('data-who', member); col.appendChild(w); }
      if (role === 'bot' && root.TaloricMarkdown) TaloricMarkdown.render(b, text); else b.textContent = text;
      col.appendChild(b); row.appendChild(col);
      if (role === 'bot' && sources && sources.length && App() && App().addSources) App().addSources(row, sources);
      if (id) row.setAttribute('data-id', String(id));
      return row;
    }
    function nearBottom() { return list.scrollHeight - list.scrollTop - list.clientHeight < 140; }
    function toBottom() { list.scrollTop = list.scrollHeight; }
    function addMsg(m) {
      if (seen[m.id]) return false;
      seen[m.id] = 1;
      var stick = nearBottom(), at = slotOf(ids, m.id), row = bubbleRow(m.role, m.text, m.sources, m.member, m.id);
      var before = at < ids.length ? rows[ids[at]] : (liveNode || busyRow);
      list.insertBefore(row, before);
      ids.splice(at, 0, m.id); rows[m.id] = row; roomMsgs.splice(at, 0, m);
      if (stick) toBottom();
      return true;
    }
    function relabel() {   // 내 번호를 알게 되면 "나" 표시를 맞춘다
      Array.prototype.forEach.call(list.querySelectorAll('.rm-who'), function (w) {
        var mem = Number(w.getAttribute('data-who')), bot = /^Taloric/.test(w.textContent);
        w.textContent = bot ? 'Taloric · ' + mention(mem, st.me) + ' 질문' : (mem === st.me ? '나' : who(mem));
      });
    }

    // ---- 아래 줄: 입력창 / 잠긴 모양 ----
    function paintBottom() {
      var canWrite = signedIn() && st.me && !st.kicked && !gone;
      form.hidden = !canWrite; lock.hidden = !!canWrite;
      if (!canWrite) {
        lockBox.textContent = gone ? '방이 끝났어요' : st.kicked ? '방에서 나가졌어요' : !signedIn() ? '쓰려면 로그인해 주세요' : full ? '방이 가득 찼어요. 읽기만 할 수 있어요' : '들어가는 중…';
        lockBox.disabled = signedIn() || gone || st.kicked;   // 로그인 전에만 눌린다(누르면 로그인 창)
      }
      var busyMe = !!answering || sending;
      ta.disabled = !canWrite || busyMe;
      sendBtn.disabled = !canWrite || busyMe || !ta.value.trim();
      var n = st.members.length;
      cnt.textContent = n ? n + '명' : '';
      people.hidden = !st.owner || n < 2;
      if (people.hidden && !panel.hidden) { panel.hidden = true; people.setAttribute('aria-expanded', 'false'); }
      var b = st.busy && !(st.busy === st.me && answering) ? st.busy : null;
      busyRow.hidden = !b;
      if (b) busyRow.textContent = 'Taloric이 ' + mention(b, st.me) + ' 질문에 답하는 중…';
    }
    function paintPeople() {
      panel.textContent = '';
      st.members.filter(function (i) { return i > 1; }).forEach(function (i) {
        var r = el('div', 'rm-prow'), nm = el('span', 'rm-who rm-m' + (i % 6), who(i)), kb = el('button', 'btn', '방에서 내보내기'); kb.type = 'button';
        kb.addEventListener('click', function () {
          kb.disabled = true;
          client().then(function (c) { return c.rpc('taloric_room_kick', { p_token: token, p_member: i }); }).then(function (r) {
            if (r && r.error) throw r.error;
            tick(true);
          }).catch(function (e) { note.textContent = errText(e); kb.disabled = false; });
        });
        r.appendChild(nm); r.appendChild(kb); panel.appendChild(r);
      });
    }
    people.addEventListener('click', function () {
      panel.hidden = !panel.hidden; people.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) paintPeople();
    });

    // ---- 가져오기(폴링) ----
    function schedule() {
      clearTimeout(timer); timer = null;
      if (!alive || gone) return;
      if (Date.now() - lastChange > 10 * 60 * 1000 && !answering) { paused = true; return; }   // 10분 조용하면 쉰다
      timer = setTimeout(function () { tick(false); }, doc.hidden ? 15000 : 3000);
    }
    function wake() { lastChange = Date.now(); if (paused) { paused = false; tick(false); } }
    function apply(p) {
      var prevMe = st.me, prevMembers = st.members.join(','), stick = nearBottom();
      st.me = p.me; st.kicked = p.kicked; st.owner = p.owner; st.members = p.members; st.busy = p.busy;
      var changed = false;
      p.msgs.forEach(function (m) { if (m.id > cursor) cursor = m.id; if (addMsg(m)) changed = true; });
      if (changed || prevMe !== st.me || prevMembers !== st.members.join(',') || p.busy) lastChange = Date.now();
      if (prevMe !== st.me) relabel();
      if (!panel.hidden) paintPeople();
      paintBottom();
      if (stick) toBottom();   // 답하는 중 줄이 새로 생겨도 맨 아래를 보고 있었다면 따라간다
    }
    function tick(now) {
      if (!alive || pollBusy) return;
      pollBusy = true; clearTimeout(timer);
      client().then(function (c) { return c.rpc('taloric_room_poll', { p_token: token, p_after: cursor }); }).then(function (r) {
        if (!alive) return;
        if (r && r.error) throw r.error;
        var p = parsePoll(r.data);
        if (!p) { gone = true; paintBottom(); return; }
        apply(p);
        if (signedIn() && !p.me && !p.kicked && !joinTried) return join();
      }).catch(function () { /* 잠깐 끊겼다: 다음에 다시 */ }).then(function () { pollBusy = false; schedule(); });
    }
    function join() {
      joinTried = true;
      return client().then(function (c) { return c.rpc('taloric_room_join', { p_token: token }); }).then(function (r) {
        if (r && r.error) throw r.error;
        st.me = Number(r.data && r.data.me) || null; relabel(); paintBottom(); lastChange = Date.now();
        return client().then(function (c) { return c.rpc('taloric_room_poll', { p_token: token, p_after: cursor }); }).then(function (q) { var p = q && !q.error ? parsePoll(q.data) : null; if (p) apply(p); });
      }).catch(function (e) {
        var s = String((e && (e.message || e.code)) || '');
        if (/taloric_room_full/.test(s)) full = true; else if (/taloric_room_kicked/.test(s)) st.kicked = true; else if (/taloric_room_gone/.test(s)) gone = true;
        paintBottom();
      });
    }

    // ---- 보내기 ----
    var liveNode = null;
    function runAI(said) {
      var ctl = new AbortController(), parts = [], cur = '', srcs = null;
      answering = ctl; paintBottom();
      liveNode = bubbleRow('bot', '', null, st.me); liveNode.classList.add('live', 'typing'); list.insertBefore(liveNode, busyRow); toBottom();
      var bub = liveNode.querySelector('.bubble');
      function show(t) {
        var P = root.TaloricArtifact ? TaloricArtifact.parse(t, false).text : t;
        if (root.TaloricChiptune) P = TaloricChiptune.parse(P, false).text;
        liveNode.classList.remove('typing');
        if (root.TaloricMarkdown) TaloricMarkdown.render(bub, P); else bub.textContent = P;
        if (nearBottom()) toBottom();
      }
      var msgs = aiMessages(data.messages, roomMsgs, said.id);
      var done = function (text, ok) {
        var P = text;
        if (root.TaloricArtifact) P = TaloricArtifact.parse(P, true).text;
        if (root.TaloricChiptune) P = TaloricChiptune.parse(P, true).text;
        if (srcs && srcs.length && root.TaloricKnowledge && TaloricKnowledge.stripSources) P = TaloricKnowledge.stripSources(P);
        return client().then(function (c) { return c.rpc('taloric_room_answer', { p_token: token, p_text: P.trim().slice(0, MAX_TEXT), p_sources: ok && srcs ? srcs : null, p_ok: !!(ok && P.trim()) }); }).then(function (r) {
          if (r && r.error) throw r.error;
        });
      };
      var run = root.TaloricAgent ? TaloricAgent.run({
        messages: msgs, room: true, signal: ctl.signal,
        ui: {
          stream: function (t) { cur = t; show(t); },
          endBubble: function () { if (cur.trim()) parts.push(cur); cur = ''; },
          sources: function (s) { srcs = s; },
          approve: function () { return Promise.resolve(false); }, wrote: function () { }
        }
      }) : Promise.reject(new Error('AI 를 쓸 수 없어요'));
      return run.then(function () { return done(parts.join('\n\n'), true); }, function (e) {
        if (e && e.code !== 'stop') note.textContent = root.TaloricAgent && TaloricAgent.errorText ? TaloricAgent.errorText(e) : '답하지 못했어요.';
        return done('', false).catch(function () { /* 자리는 120초 뒤 저절로 풀린다 */ });
      }).catch(function (e) { note.textContent = errText(e); }).then(function () {
        if (liveNode) { liveNode.remove(); liveNode = null; }
        answering = null; paintBottom(); lastChange = Date.now(); tick(true);
        if (!ta.disabled) ta.focus({ preventScroll: true });
      });
    }
    function send() {
      var text = ta.value.trim();
      if (!text || sending || answering) return;
      if (!signedIn()) { if (root.TaloricLogin) TaloricLogin.open({ reason: '같이 쓰기는 로그인하면 쓸 수 있어요.' }); return; }
      sending = true; note.textContent = ''; paintBottom();
      client().then(function (c) { return c.rpc('taloric_room_say', { p_token: token, p_text: text }); }).then(function (r) {
        if (r && r.error) throw r.error;
        var d = r.data || {};
        ta.value = ''; autosize();
        st.me = Number(d.me) || st.me;
        addMsg({ id: Number(d.id), member: st.me, role: 'user', text: String(d.text || text).slice(0, MAX_TEXT), ts: Date.now() });
        lastChange = Date.now();
        sending = false;
        if (d.ai) return runAI({ id: Number(d.id) });
        note.textContent = 'AI가 다른 분 질문에 답하는 중이라 글만 남겼어요.';
        paintBottom();
      }).catch(function (e) { note.textContent = errText(e); sending = false; paintBottom(); });
    }
    function autosize() { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 168) + 'px'; }
    form.addEventListener('submit', function (e) { e.preventDefault(); send(); });
    ta.addEventListener('input', function () { autosize(); paintBottom(); wake(); });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    lockBox.addEventListener('click', function () {
      if (!signedIn() && root.TaloricLogin) TaloricLogin.open({ reason: '같이 쓰기는 로그인하면 쓸 수 있어요.' });
    });

    copyBtn.addEventListener('click', function () {
      var a = App(); if (!a || !a.importConv) return;
      a.importConv({ title: data.title, messages: copyMessages(data.messages, roomMsgs, st.me) });
      host.close();
    });
    cls.addEventListener('click', function () { host.close(); });

    var onVis = function () { wake(); };
    doc.addEventListener('visibilitychange', onVis);
    view.addEventListener('pointerdown', wake);
    root.addEventListener('focus', wake);
    if (A) A.onChange(function () { if (!alive) return; joinTried = false; full = false; wake(); tick(true); paintBottom(); });

    paintBottom();
    toBottom();
    tick(true);
    return {
      destroy: function () {
        alive = false; clearTimeout(timer);
        if (answering) { try { answering.abort(); } catch (e) { /* 무시 */ } }
        doc.removeEventListener('visibilitychange', onVis);
        root.removeEventListener('focus', wake);
      }
    };
  }
  api.mount = mount;
})(typeof window !== 'undefined' ? window : globalThis);
