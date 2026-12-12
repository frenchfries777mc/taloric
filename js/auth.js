(function () {
  'use strict';

  // Frenchfries777의 Supabase 로그인을 쓴다: 구글, 그리고 Frenchfries777 사이트 계정(아이디·비밀번호). 둘 다 같은 Supabase 사용자라
  // 서버(기억·감시·사용량)는 어느 쪽으로 들어왔는지 몰라도 된다. 아래 두 값은 공개용 값이라 코드에 있어도 된다(비밀 키 아님).
  var SB_URL = 'https://kebsbuvuutilitwlvxzv.supabase.co';
  var SB_KEY = 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf';
  var STORE_KEY = 'sb-kebsbuvuutilitwlvxzv-auth-token';   // supabase-js가 세션을 두는 곳

  var client = null, libP = null;
  var F = window.TaloricFF;   // js/ffaccount.js (순수 도우미)
  var state = { signedIn: false, ff: false, name: '', avatar: '', bg: '', color: '' };
  var curUid = '', profAt = 0;
  var listeners = [];

  function emit() { listeners.forEach(function (f) { try { f(state); } catch (e) { /* 화면 갱신 실패는 무시 */ } }); }

  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    if (libP) return libP;
    libP = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'assets/vendor/supabase.js';
      s.onload = res; s.onerror = function () { libP = null; rej(new Error('lib')); };
      document.head.appendChild(s);
    });
    return libP;
  }

  function getClient() {
    if (client) return Promise.resolve(client);
    return loadLib().then(function () {
      client = window.supabase.createClient(SB_URL, SB_KEY, {
        auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true }
      });
      client.auth.onAuthStateChange(function (ev, session) { handle(ev, session); });
      return client;
    });
  }

  // 로그인 여부와 보여 줄 이름·사진만 안다. 나이나 생년월일은 요청하지도 읽지도 저장하지도 않는다(기본 권한인 이메일·프로필만 쓴다).
  function setProfile(user, row, pick) {
    var p = user && F ? F.profileOf(user, row, pick) : { ff: false, name: '', avatar: '', bg: '', color: '' };
    state.ff = p.ff; state.name = p.name; state.avatar = p.avatar; state.bg = p.bg; state.color = p.color;
  }

  function handle(ev, session) {
    var user = session && session.user, on = !!user, uid = on ? user.id : '';
    if (on === state.signedIn && uid === curUid) return;
    curUid = uid; state.signedIn = on; state.uid = uid;
    setProfile(user, null, null);   // 먼저 계정에 있는 이름으로 보여 주고, 프로필은 아래에서 불러와 채운다
    emit();
    // onAuthStateChange 안에서는 Supabase 를 기다리지 않는다(멈출 수 있어서). 한 박자 뒤에 부른다.
    if (on) setTimeout(function () { loadProfile(user); }, 0);
  }

  // Frenchfries777 프로필(닉네임·사진). 못 불러와도 로그인은 그대로 쓴다.
  function loadProfile(user) {
    if (!F) return Promise.resolve();
    profAt = Date.now();
    return getClient().then(function (c) {
      var rowP = c.from('profiles').select('username,display_name,stats').eq('id', user.id).maybeSingle().then(function (r) {
        if (r && r.error) return c.from('profiles').select('username,display_name').eq('id', user.id).maybeSingle();   // stats 칸이 없는 경우
        return r;
      });
      var pickP = c.from('ff_avatar').select('pick').eq('user_id', user.id).limit(1);
      return Promise.all([rowP, pickP]);
    }).then(function (R) {
      if (curUid !== user.id) return;   // 그 사이 다른 계정이 됐으면 버린다
      var row = R[0] && !R[0].error ? R[0].data : null;
      var pk = R[1] && !R[1].error && R[1].data && R[1].data[0] ? R[1].data[0].pick : null;
      setProfile(user, row, pk);
      emit();
    }).catch(function () { /* 프로필이 없으면 기본 모습 */ });
  }

  // 다른 탭이나 사이트에서 닉네임을 바꾸고 돌아오면 다시 읽는다(10초에 한 번까지)
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !state.signedIn || Date.now() - profAt < 10000) return;
    getClient().then(function (c) { return c.auth.getSession(); }).then(function (r) {
      var u = r && r.data && r.data.session && r.data.session.user;
      if (u && u.id === curUid) loadProfile(u);
    }).catch(function () { /* 무시 */ });
  });

  function hasStoredSession() {
    try { return !!localStorage.getItem(STORE_KEY); } catch (e) { return false; }
  }

  function init() {
    var back = /[?&](code|error_description)=|access_token=/.test(location.search + location.hash);
    var sso = /^#ffsso=/.test(location.hash);
    if (!hasStoredSession() && !back && !sso) return;
    getClient().then(function (c) {
      return c.auth.getSession();
    }).then(function (r) {
      if (r && r.data && r.data.session) handle('INITIAL_SESSION', r.data.session);
      else if (sso) return consumeSso();
    }).catch(function () { /* 로그인 기능을 못 불러와도 채팅은 그대로 써요 */ });
    if (sso && hasStoredSession()) consumeSso();   // 이미 로그인돼 있어도 주소에 붙은 표는 치운다
  }

  // 다른 탭에서 로그인이 끝났는지 다시 본다(창을 열어 둔 채 새 탭에서 로그인하는 경우)
  function recheck() {
    if (!hasStoredSession()) return Promise.resolve(state.signedIn);
    return getClient().then(function (c) { return c.auth.getSession(); }).then(function (r) {
      if (r && r.data && r.data.session) handle('RECHECK', r.data.session);
      return state.signedIn;
    }).catch(function () { return state.signedIn; });
  }

  // ---- Frenchfries777 계정: 새 탭의 frenchfries777.com 로그인 페이지에서 로그인하고, 한 번만 쓰는 표(#ffsso=)를 들고 돌아온다 ----
  // 표를 만든 쪽 브라우저가 맞는지 확인하는 값(st)을 나갈 때 저장해 두고, 돌아올 때 같은 값이어야 표를 쓴다
  // (남이 만든 #ffsso= 링크로 내 브라우저가 남의 계정에 로그인되는 것을 막는다). 이 쪽 규칙은 games/ff-auth.js 와 같다.
  var SSO_KEY = 'taloric.v1.ssoSt', SSO_TTL = 10 * 60 * 1000, LOGIN_URL = window.TaloricHost ? window.TaloricHost.map('https://frenchfries777.com/log-in/') : 'https://frenchfries777.com/log-in/';
  function ssoStart() {
    var v = '';
    try { var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a); for (var i = 0; i < a.length; i++) v += ('0' + a[i].toString(16)).slice(-2); } catch (e) { v = ''; }
    if (!v) return '';
    try { localStorage.setItem(SSO_KEY, v + '|' + Date.now()); } catch (e) { return ''; }
    return v;
  }
  function ssoCheck(st) {
    var ok = false;
    try { var p = String(localStorage.getItem(SSO_KEY) || '').split('|'); ok = !!st && p[0] === st && Date.now() - Number(p[1]) < SSO_TTL; localStorage.removeItem(SSO_KEY); } catch (e) { ok = false; }
    return ok;
  }
  // 새 탭을 연다. 클릭 처리 안에서 불러야 팝업으로 막히지 않는다. 열었으면 true, 막혔거나 준비 못 하면 false.
  function loginFFTab() {
    var st = ssoStart();
    if (!st) return false;
    var next = location.origin + location.pathname;
    var u = LOGIN_URL + '?sso=1&st=' + st + '&next=' + encodeURIComponent(next);
    var w = null;
    try { w = window.open(u, '_blank'); } catch (e) { w = null; }
    if (!w) return false;
    try { w.opener = null; } catch (e) { /* 무시 */ }
    return true;
  }
  function consumeSso() {
    var m = /^#ffsso=([^&]*)/.exec(location.hash || ''), sm = /[#&]st=([0-9a-f]+)/.exec(location.hash || '');
    if (!m) return Promise.resolve();
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* 무시 */ }
    var tok = m[1];
    // 기록 코치 연동 표(js/coach.js 가 만든 st)면 로그인하지 않고 연동만 한다
    if (window.TaloricCoach && TaloricCoach.claim(sm ? sm[1] : '')) { if (/^[0-9A-Za-z_-]{8,200}$/.test(tok)) return TaloricCoach.finishLink(tok).then(function () {}); return Promise.resolve(); }
    var good = ssoCheck(sm ? sm[1] : '');
    if (!good || !tok || tok === '0' || !/^[0-9A-Za-z_-]{8,200}$/.test(tok)) return Promise.resolve();
    return getClient().then(function (c) {
      return c.auth.verifyOtp({ token_hash: tok, type: 'magiclink' }).then(function (r) {
        return r.error ? c.auth.verifyOtp({ token_hash: tok, type: 'email' }) : r;
      });
    }).then(function (r) {
      if (r && r.data && r.data.session) {
        handle('SIGNED_IN', r.data.session);
        try { window.close(); } catch (e) { /* 스스로 연 탭이 아니면 닫히지 않는다. 그대로 쓰면 된다 */ }
      }
    }).catch(function () { /* 표를 못 쓰면 로그인 안 된 채로 둔다 */ });
  }

  function login() {
    return getClient().then(function (c) {
      return c.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname }
      });
    });
  }

  // Frenchfries777 계정: 아이디·비밀번호. 성공하면 Promise 가 풀리고, 실패하면 message 가 한국어 안내인 오류로 거부된다.
  function loginFF(id, pw) {
    if (!F) return Promise.reject(new Error('로그인 기능을 불러오지 못했어요.'));
    var store; try { store = window.localStorage; } catch (e) { store = { getItem: function () { return null; }, setItem: function () {} }; }
    var left = F.lockLeft(store);
    if (left > 0) return Promise.reject(new Error(F.lockText(left)));
    if (!F.idOk(id) || !String(pw || '')) { return Promise.reject(new Error('아이디나 비밀번호가 맞지 않아요.')); }
    var emails = F.emails(id), vs = F.pwVariants(pw), err = null;
    return getClient().then(function (c) {
      var jobs = [];
      emails.forEach(function (em) { vs.forEach(function (v) { jobs.push([em, v]); }); });
      var i = 0;
      function next() {
        if (i >= jobs.length) return Promise.resolve(null);
        var j = jobs[i++];
        return c.auth.signInWithPassword({ email: j[0], password: j[1] }).catch(function (e) { return { error: { message: String((e && e.message) || e), status: 0 } }; }).then(function (r) {
          if (!r.error && r.data && r.data.session) return r.data.session;
          err = r.error;
          var m = String((err && err.message) || ''), code = String((err && (err.code || err.error_code)) || '');
          if (code === 'invalid_credentials' || /invalid login credentials/i.test(m)) return next();   // 이 조합이 아니면 다음 조합
          return null;   // 그 밖의 오류(너무 많은 요청, 네트워크)는 바로 멈춘다
        });
      }
      return next();
    }).then(function (sess) {
      if (sess) { F.lockClear(store); handle('SIGNED_IN', sess); return; }
      var m = String((err && err.message) || ''), st = (err && err.status) || 0, code = String((err && (err.code || err.error_code)) || '');
      if (code === 'invalid_credentials' || /invalid login credentials/i.test(m)) {
        F.lockFail(store);
        var l2 = F.lockLeft(store);
        throw new Error(l2 > 0 ? F.lockText(l2) : '아이디나 비밀번호가 맞지 않아요.');
      }
      if (st === 429 || /rate limit|too many/i.test(m)) throw new Error('요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.');
      throw new Error('로그인하지 못했어요. 연결을 확인하고 다시 해 주세요.');
    });
  }

  function logout() {
    return getClient().then(function (c) { return c.auth.signOut(); }).then(function () { handle('SIGNED_OUT', null); });
  }

  // 서버에 요청할 때 붙이는 로그인 토큰. 로그인 안 했으면 빈 글자.
  function token() {
    if (!state.signedIn) return Promise.resolve('');
    return getClient().then(function (c) { return c.auth.getSession(); }).then(function (r) {
      return r && r.data && r.data.session ? r.data.session.access_token : '';
    }).catch(function () { return ''; });
  }

  window.TaloricAuth = {
    init: init, login: login, loginFF: loginFF, loginFFTab: loginFFTab, recheck: recheck, logout: logout, token: token, client: getClient, fnUrl: function (n) { return SB_URL + '/functions/v1/' + n; },
    state: function () { return state; },
    onChange: function (f) { listeners.push(f); }
  };
})();
