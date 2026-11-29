(function () {
  'use strict';

  // Frenchfries777의 Supabase 로그인(구글)을 쓴다. 아래 두 값은 공개용 값이라 코드에 있어도 된다(비밀 키 아님).
  var SB_URL = 'https://kebsbuvuutilitwlvxzv.supabase.co';
  var SB_KEY = 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf';
  var STORE_KEY = 'sb-kebsbuvuutilitwlvxzv-auth-token';   // supabase-js가 세션을 두는 곳

  var client = null, libP = null;
  var state = { signedIn: false };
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

  // 로그인 여부만 안다. 나이나 생년월일은 요청하지도 읽지도 저장하지도 않는다(기본 권한인 이메일·프로필만 쓴다).
  function handle(ev, session) {
    var on = !!(session && session.user);
    if (on === state.signedIn) return;
    state.signedIn = on;
    emit();
  }

  function hasStoredSession() {
    try { return !!localStorage.getItem(STORE_KEY); } catch (e) { return false; }
  }

  function init() {
    var back = /[?&](code|error_description)=|access_token=/.test(location.search + location.hash);
    if (!hasStoredSession() && !back) return;
    getClient().then(function (c) {
      return c.auth.getSession();
    }).then(function (r) {
      if (r && r.data && r.data.session) handle('INITIAL_SESSION', r.data.session);
    }).catch(function () { /* 로그인 기능을 못 불러와도 채팅은 그대로 써요 */ });
  }

  function login() {
    return getClient().then(function (c) {
      return c.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname }
      });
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
    init: init, login: login, logout: logout, token: token, client: getClient,
    state: function () { return state; },
    onChange: function (f) { listeners.push(f); }
  };
})();
