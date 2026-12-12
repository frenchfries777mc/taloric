/* 대화 계정 저장 (TaloricChatSync): 로그인한 사람의 대화(일반, 프로젝트 안, AI 회의)를 계정(Supabase taloric_chats)에 저장해서 다른 기기에서도 이어 본다.
   - 로그인하지 않았거나 표가 아직 없으면(SQL 적용 전) 아무것도 하지 않는다: 지금까지처럼 이 브라우저에만 저장한다. 서버에는 로그인한 사람 것만 올라간다.
   - 설정 스위치는 없다. 로그인하면 따라가고, 로그아웃하면 이 브라우저에만 남는다.
   - 올리는 것: 대화 번호, 종류, 제목, 마지막 수정 시각, 메시지의 역할·글·시각·출처·목표 번호·복습 퀴즈 정답표. 사진, 붙인 파일, AI가 만든 파일·소리 카드, 답의 근거, 👍/👎 는 올리지 않는다.
     글 속 비밀 키처럼 생긴 값은 [비밀 값] 으로 바꿔 올린다. 대화 글은 로그에도, 관리자 통계에도 남기지 않는다.
   - 충돌: 대화 하나는 마지막 수정 시각이 더 새로운 쪽이 통째로 이긴다(서버가 가려 준다).
   - 이 기기가 어디까지 올렸는지(synced), 아직 못 지운 것(del, clear)을 기기에 적어 둬서 오프라인이어도 안전하다. 못 올린 것은 다시 시도한다(5초부터 10분까지 늘려 가며).
   - 처음 로그인하면 이 브라우저에 있던 대화가 한 번에 합쳐진다(번호가 같으면 한 대화라서 겹치지 않는다). 올리기가 끝나기 전에는 이 브라우저 것을 지우지 않는다.
   - 로그아웃: 서버 것은 그대로 둔다. 이 기기에서는 이미 올라간 대화만 치우고(다른 사람이 같은 브라우저를 쓸 수 있어서), 못 올린 것은 남겨 두되 그 계정에만 올라가게 표시한다.
     세션이 만료돼 끊긴 경우도 같다(치우지는 않고 표시만). 로그아웃한 채로 새로 쓴 대화는 표시가 없어서 다음에 로그인한 계정으로 합쳐진다.
   - 한도(서버와 같게, supabase/migrations/20261129500000_taloric_chats.sql): 대화 100개, 대화 하나 256KB(메시지 200개, 글 4,000자), 한 사람 5MB. 넘으면 가장 오래 고친 대화부터 지운다.
   순수 함수(redact, rowOf, mergeMessages, plan)와 엔진은 Node 에서도 돈다(test/chatsync.test.js). */
(function (root) {
  'use strict';

  var LIMITS = { convos: 100, msgs: 200, text: 4000, bytes: 262144, slack: 4096, sources: 5, title: 120, pushBatch: 25, pullBatch: 10 };
  var PFX = 'taloric.v1.sync.', OWN_KEY = 'taloric.v1.sync.own';
  var ID = /^[A-Za-z0-9_-]{6,64}$/;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var SECRETS = [/\b(?:sk|pk|ghp|gho|ghs|AKIA|AIza)[-_A-Za-z0-9]{16,}\b/g, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, /\b[A-Fa-f0-9]{40,}\b/g];
  var GONE = /^(42P01|42883|PGRST205|PGRST202)$/;   // 표나 함수가 없다(SQL 적용 전)

  function redact(s) { var t = String(s == null ? '' : s); SECRETS.forEach(function (re) { t = t.replace(re, '[비밀 값]'); }); return t; }
  function bytesOf(s) { try { return new TextEncoder().encode(s).length; } catch (e) { return s.length * 3; } }

  // ---- 대화 하나 → 서버에 올릴 모양. 올릴 게 없으면 null ----
  function msgOf(m) {
    var o = { role: m.role === 'bot' ? 'bot' : 'user', text: m.co === 1 ? '(내 기록 코치 답은 이 기기에만 있어요)' : redact(m.text).slice(0, LIMITS.text), ts: Number(m.ts) || 0 };   // 코치 답(내 게임 기록 숫자)은 서버에 올리지 않는다
    if (m.role === 'bot' && Array.isArray(m.sources)) {
      var src = m.sources.slice(0, LIMITS.sources).filter(function (x) { return x && typeof x.title === 'string' && typeof x.url === 'string'; })
        .map(function (x) { var y = { title: x.title.slice(0, 120), url: x.url.slice(0, 300) }; if (typeof x.license === 'string') y.license = x.license.slice(0, 40); if (typeof x.kind === 'string') y.kind = x.kind.slice(0, 8); return y; });
      if (src.length) o.sources = src;
    }
    if (m.role === 'bot' && typeof m.goalId === 'string' && UUID.test(m.goalId)) o.goalId = m.goalId;   // 목표 번호만(내용은 목표 표에 있다)
    if (m.role === 'bot' && m.quiz && root.TaloricQuiz) { var qz = root.TaloricQuiz.clean(m.quiz); if (qz) o.quiz = qz; }   // 복습 퀴즈 정답표(다른 기기에서도 코드가 채점하게). 자료에서 따온 문제와 정답뿐이다
    return o;
  }
  function rowOf(c) {
    if (!c || typeof c.id !== 'string' || !ID.test(c.id) || !Array.isArray(c.messages) || !c.messages.length) return null;
    var msgs = c.messages.filter(function (m) { return m && typeof m.text === 'string'; }).map(msgOf).slice(-LIMITS.msgs);
    if (!msgs.length) return null;
    var title = String(c.title || '').slice(0, LIMITS.title);
    var limit = LIMITS.bytes - LIMITS.slack;
    while (msgs.length > 1 && bytesOf(JSON.stringify(msgs)) + bytesOf(title) > limit) msgs.shift();   // 너무 크면 가장 오래된 말부터 뺀다
    return {
      id: c.id, kind: c.meeting ? 'meeting' : (typeof c.projectId === 'string' && UUID.test(c.projectId) ? 'project' : 'chat'),
      project: typeof c.projectId === 'string' && UUID.test(c.projectId) ? c.projectId : null,
      title: title, updated: Math.max(1, Math.floor(Number(c.updated) || 0)), messages: msgs
    };
  }
  // ---- 서버 행 → 화면이 거를 날것의 대화(걸러내기는 app.js 가 한다) ----
  function rawOf(r) {
    return { id: r.id, title: typeof r.title === 'string' ? r.title : '새 대화', meeting: r.kind === 'meeting' ? true : undefined, projectId: r.kind === 'project' && r.project_id ? r.project_id : undefined,
      updated: Number(r.updated_ms) || 0, messages: Array.isArray(r.messages) ? r.messages : [] };
  }
  // 받은 메시지에 이 기기에 이미 있던 같은 메시지(역할+시각)가 있으면 그 객체를 그대로 쓴다: 올리지 않는 카드(파일, 소리, 근거, 👍/👎)를 잃지 않는다
  function mergeMessages(local, incoming) {
    var byKey = {};
    (local || []).forEach(function (m) { if (m && m.ts > 0) byKey[m.role + '|' + m.ts] = m; });
    return (incoming || []).map(function (m) { return (m.ts > 0 && byKey[m.role + '|' + m.ts]) || m; });
  }

  // ---- 무엇을 올리고 받고 치울지 ----
  // local: 이 기기 대화들, remote: [{id, updated_ms}], st: {s:{번호:올린 시각}, d:{번호:지운 시각}, c:전부 지운 시각}, own: {번호:계정}, uid
  function plan(local, remote, st, own, uid) {
    var L = {}, R = {}, out = { pull: [], push: [], drop: [], same: {} };
    local.forEach(function (c) { if (c && c.messages && c.messages.length) L[c.id] = c; });
    remote.forEach(function (r) { R[r.id] = Number(r.updated_ms) || 0; });
    function mine(id) { return !own[id] || own[id] === uid; }
    Object.keys(R).forEach(function (id) {
      if (st.d[id] || (st.c && R[id] <= st.c)) return;   // 이 기기에서 지웠는데 서버에서 아직 못 지운 것
      var l = L[id];
      if (!l) { out.pull.push(id); return; }
      var lu = Number(l.updated) || 0;
      if (R[id] > lu) out.pull.push(id);
      else if (lu > R[id]) { if (mine(id)) out.push.push(id); }
      else out.same[id] = lu;
    });
    Object.keys(L).forEach(function (id) {
      if (R[id] != null) return;
      var lu = Number(L[id].updated) || 0;
      if (st.s[id] != null && lu <= st.s[id]) out.drop.push(id);   // 올렸던 것이 서버에서 사라졌다(다른 기기에서 지웠거나 한도로 정리): 이 기기에서도 치운다
      else if (mine(id) && ID.test(id)) out.push.push(id);
    });
    return out;
  }

  // ---- 엔진 ----
  // env: { client(): Promise<supabase>, host, store(localStorage 모양), now, setTimeout, clearTimeout }
  function create(env) {
    var host = env.host, now = env.now || Date.now, setT = env.setTimeout || setTimeout, clearT = env.clearTimeout || clearTimeout;
    var mem = {}, store = env.store || { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); }, removeItem: function (k) { delete mem[k]; } };
    var uid = '', avail = null, st = null, q = Promise.resolve(), tDebounce = null, tRetry = null, retryN = 0, bad = {}, lastPull = 0, probing = null;

    function rd(k) { try { var v = JSON.parse(store.getItem(k) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } }
    function wr(k, v) { try { store.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }
    function loadSt(u) { var v = rd(PFX + u) || {}; return { s: v.s || {}, d: v.d || {}, c: Number(v.c) || 0 }; }
    function saveSt() { if (uid && st) wr(PFX + uid, st); }
    function own() { return rd(OWN_KEY) || {}; }
    function setOwn(o) { wr(OWN_KEY, o); }

    function client() { return env.client(); }
    function ok(r) { if (r && r.error) throw r.error; return r; }
    function gone(e) { return !!e && (GONE.test(String(e.code || '')) || e.status === 404); }

    function schedule(ms) { if (!uid || avail === false) return; clearT(tDebounce); tDebounce = setT(function () { run(); }, ms == null ? 4000 : ms); }
    function retry() { retryN = Math.min(retryN + 1, 8); clearT(tRetry); tRetry = setT(function () { run(); }, Math.min(5000 * Math.pow(2, retryN - 1), 600000)); }

    function probe() {
      if (avail === true) return Promise.resolve(true);
      if (avail === false) return Promise.resolve(false);
      if (probing) return probing;
      probing = client().then(function (c) { return c.from('taloric_chats').select('id').limit(1); }).then(function (r) {
        probing = null;
        if (r && r.error) { if (gone(r.error)) { avail = false; return false; } throw r.error; }
        avail = true; return true;
      }, function (e) { probing = null; throw e; });
      return probing;
    }

    function flushDeletes(c) {
      var ids = Object.keys(st.d), p = Promise.resolve();
      if (st.c) {
        var at = st.c;
        p = p.then(function () { return c.from('taloric_chats').delete().lte('updated_ms', at); }).then(ok).then(function () { if (st.c === at) st.c = 0; saveSt(); });
      }
      ids.forEach(function (id) {
        var at = st.d[id];
        p = p.then(function () { return c.from('taloric_chats').delete().eq('id', id).lte('updated_ms', at); }).then(ok).then(function () { if (st.d[id] === at) delete st.d[id]; saveSt(); });
      });
      return p;
    }

    function pullRows(c, ids) {
      var out = [], p = Promise.resolve();
      for (var i = 0; i < ids.length; i += LIMITS.pullBatch) (function (part) {
        p = p.then(function () { return c.from('taloric_chats').select('id,kind,project_id,title,updated_ms,messages').in('id', part); }).then(ok).then(function (r) { out = out.concat(r.data || []); });
      })(ids.slice(i, i + LIMITS.pullBatch));
      return p.then(function () { return out; });
    }

    // 올릴 것 하나씩. 'stale' 이면 서버에 더 새로운 게 있다는 뜻이라 true 를 돌려 다시 맞춘다.
    function pushIds(c, ids) {
      var needPull = false, p = Promise.resolve(), o = own(), ownChanged = false;
      ids.slice(0, LIMITS.pushBatch).forEach(function (id) {
        p = p.then(function () {
          var cv = host.list().filter(function (x) { return x.id === id; })[0], row = rowOf(cv);
          if (!row || bad[id] === row.updated) return null;
          return c.rpc('taloric_chat_put', { p_id: row.id, p_kind: row.kind, p_project: row.project, p_title: row.title, p_updated: row.updated, p_messages: row.messages }).then(function (r) {
            if (r && r.error) {
              if (gone(r.error)) { avail = false; throw r.error; }
              if (/taloric_chat_(size|msgs|shape)/.test(String(r.error.message || ''))) { bad[id] = row.updated; return null; }   // 이 대화는 서버 규칙에 안 맞는다: 고칠 때까지 건너뛴다
              throw r.error;
            }
            if (r.data === 'stale') { needPull = true; return null; }
            st.s[id] = row.updated; if (o[id]) { delete o[id]; ownChanged = true; }
            return null;
          });
        });
      });
      return p.then(function () { if (ownChanged) setOwn(o); saveSt(); return needPull || ids.length > LIMITS.pushBatch; });
    }

    // 전체 맞추기: 지울 것 → 서버 목록 → 받기 → 올리기
    function fullSync() {
      var u = uid;
      return probe().then(function (yes) {
        if (!yes || u !== uid) return null;
        return client().then(function (c) {
          return flushDeletes(c).then(function () { return c.from('taloric_chats').select('id,updated_ms'); }).then(ok).then(function (r) {
            var p = plan(host.list(), r.data || [], st, own(), u);
            return pullRows(c, p.pull).then(function (rows) {
              if (u !== uid) return null;
              var skipped = host.apply({ upsert: rows.map(rawOf), drop: p.drop }) || [];
              rows.forEach(function (row) { if (skipped.indexOf(row.id) < 0) st.s[row.id] = Number(row.updated_ms) || 0; });
              p.drop.forEach(function (id) { if (skipped.indexOf(id) < 0) delete st.s[id]; });
              Object.keys(p.same).forEach(function (id) { st.s[id] = p.same[id]; });
              saveSt();
              return pushIds(c, p.push).then(function (more) { lastPull = now(); return more; });
            });
          });
        });
      });
    }
    // 가벼운 올리기: 바뀐 대화만(서버 목록을 보지 않는다). 아직 한 번도 맞춘 적이 없으면 전체 맞추기.
    function quick() {
      var u = uid;
      if (!lastPull) return fullSync();
      return probe().then(function (yes) {
        if (!yes || u !== uid) return null;
        var o = own();
        var ids = host.list().filter(function (c) { return c.messages.length && (o[c.id] == null || o[c.id] === u) && st.s[c.id] !== (Number(c.updated) || 0) && ID.test(c.id); }).map(function (c) { return c.id; });
        return client().then(function (c) { return flushDeletes(c).then(function () { return pushIds(c, ids); }); });
      });
    }
    function run(full) {
      if (!uid) return q;
      q = q.then(function () { return full ? fullSync() : quick(); }).then(function (more) {
        retryN = 0;
        if (more === true && uid && avail) { clearT(tDebounce); tDebounce = setT(function () { run(true); }, 1500); }   // 서버에 더 새로운 게 있었거나 올릴 게 남았다: 한 번 더 맞춘다
      }, function () { retry(); });
      return q;
    }

    var api = {
      start: function (u) {
        if (!u || u === uid) return;
        uid = u; st = loadSt(u); avail = null; retryN = 0; lastPull = 0; bad = {};
        run(true);
      },
      // 로그아웃이나 세션 만료: 이 기기에 남은 대화가 다른 계정으로 올라가지 않게 이 계정 것이라고 표시한다
      stop: function () {
        if (!uid) return;
        var o = own(), u = uid;
        host.list().forEach(function (c) { if (c.messages.length && !o[c.id]) o[c.id] = u; });
        setOwn(o); clearT(tDebounce); clearT(tRetry); uid = ''; st = null; avail = null;
      },
      dirty: function () { schedule(); },
      // 바로 올린다(공유 링크를 만들기 직전: 서버에 이 대화의 최신 모습이 있어야 한다). 끝나면 돌려준다.
      pushNow: function () { if (!uid || avail === false) return Promise.resolve(false); clearT(tDebounce); return run(false).then(function () { return true; }); },
      refresh: function (min) { if (uid && now() - lastPull >= (min == null ? 30000 : min)) run(true); },
      removed: function (id) { if (!uid || !st) return; st.d[id] = now(); delete st.s[id]; saveSt(); schedule(1000); },
      cleared: function () { if (!uid || !st) return; st.c = now(); st.d = {}; st.s = {}; saveSt(); schedule(1000); },
      // 로그아웃 전에 올리고(최대 ms), 로그아웃한 뒤 이미 올라간 대화만 이 기기에서 치운다
      logout: function (A, ms) {
        var u = uid, s0 = st;
        var flush = u ? Promise.race([run(false), new Promise(function (res) { setT(res, ms == null ? 3000 : ms); })]) : Promise.resolve();
        return flush.catch(function () {}).then(function () { return A.logout(); }).then(function () {
          if (!u || !s0) return;
          var o = own(), drop = [];
          host.list().forEach(function (c) {
            if (s0.s[c.id] != null && s0.s[c.id] === (Number(c.updated) || 0)) drop.push(c.id);
            else if (c.messages.length) o[c.id] = u;
          });
          drop.forEach(function (id) { delete o[id]; });
          setOwn(o);
          try { store.removeItem(PFX + u); } catch (e) { /* 무시 */ }
          host.apply({ drop: drop, force: true });
        });
      },
      state: function () { return { uid: uid, avail: avail, st: st }; },
      whenIdle: function () { return q; }
    };
    return api;
  }

  // ---- 화면에 붙이기 ----
  var live = null;
  function attach(host) {
    if (live || !root.TaloricAuth || typeof document === 'undefined') return;
    var A = root.TaloricAuth, store;
    try { store = root.localStorage; store.getItem('x'); } catch (e) { store = null; }
    live = create({ host: host, store: store || undefined,
      client: function () { return A.client(); } });
    var checking = false;
    function check() {
      var on = !!(A.state() || {}).signedIn;
      if (!on) { live.stop(); return; }
      if (live.state().uid || checking) return;
      checking = true;
      A.client().then(function (c) { return c.auth.getSession(); }).then(function (r) {
        checking = false;
        var u = r && r.data && r.data.session && r.data.session.user ? r.data.session.user.id : '';
        if (u && (A.state() || {}).signedIn) live.start(u);
      }).catch(function () { checking = false; });
    }
    A.onChange(check);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') live.refresh(30000); else if (live.state().uid) live.dirty(); });
    root.addEventListener('online', function () { live.refresh(0); });
    setInterval(function () { if (document.visibilityState === 'visible') live.refresh(300000); }, 60000);
    check();
  }

  var api = {
    LIMITS: LIMITS, redact: redact, rowOf: rowOf, rawOf: rawOf, mergeMessages: mergeMessages, plan: plan, create: create, attach: attach,
    // app.js 가 부르는 창구(계정 저장이 꺼져 있으면 아무 일도 안 한다)
    dirty: function () { if (live) live.dirty(); },
    pushNow: function () { return live ? live.pushNow() : Promise.resolve(false); },
    removed: function (id) { if (live) live.removed(id); },
    cleared: function () { if (live) live.cleared(); },
    logout: function (A) { return live ? live.logout(A) : A.logout(); },
    active: function () { return !!(live && live.state().uid && live.state().avail); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricChatSync = api;
})(typeof window !== 'undefined' ? window : globalThis);
