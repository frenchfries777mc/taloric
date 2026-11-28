(function () {
  'use strict';

  // Frenchfries777의 Supabase 로그인(구글)을 쓴다. 아래 두 값은 공개용 값이라 코드에 있어도 된다(비밀 키 아님).
  var SB_URL = 'https://kebsbuvuutilitwlvxzv.supabase.co';
  var SB_KEY = 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf';
  var STORE_KEY = 'sb-kebsbuvuutilitwlvxzv-auth-token';   // supabase-js가 세션을 두는 곳
  var BIRTHDAY_SCOPE = 'https://www.googleapis.com/auth/user.birthday.read';
  var PEOPLE_URL = 'https://people.googleapis.com/v1/people/me?personFields=birthdays';

  var client = null, libP = null;
  var state = { signedIn: false, band: null, note: '' };   // band: 'kid' | 'teen' | null(계정에서 못 읽음)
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

  // 만 나이. 생년월일은 이 계산에만 쓰고 어디에도 저장하지 않는다.
  function ageBand(people, now) {
    var list = people && Array.isArray(people.birthdays) ? people.birthdays : [];
    var pick = null, i;
    for (i = 0; i < list.length; i++) {
      var d = list[i] && list[i].date;
      var src = list[i] && list[i].metadata && list[i].metadata.source && list[i].metadata.source.type;
      if (d && d.year && d.month && d.day && (!pick || src === 'ACCOUNT')) pick = d;
    }
    if (!pick) return null;
    now = now || new Date();
    var age = now.getFullYear() - pick.year;
    var m = now.getMonth() + 1 - pick.month;
    if (m < 0 || (m === 0 && now.getDate() < pick.day)) age--;
    if (!(age >= 0 && age < 130)) return null;
    return age >= 13 ? 'teen' : 'kid';
  }

  function readBand(token) {
    return fetch(PEOPLE_URL, { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return ageBand(j); })
      .catch(function () { return null; });
  }

  function apply(band, note) {
    state.band = band;
    state.note = note || '';
    var J = window.TaloricJokes;
    if (J) J.setAudience(band || J.getAudience());
    emit();
  }

  function handle(ev, session) {
    if (!session || !session.user) {
      if (state.signedIn) {
        state.signedIn = false; state.band = null; state.note = '';
        if (window.TaloricJokes) window.TaloricJokes.setAudience('kid');   // 로그아웃하면 어린이 기준으로 돌아간다
        emit();
      }
      return;
    }
    state.signedIn = true;
    var meta = session.user.user_metadata || {};
    if (session.provider_token) {
      // 로그인 직후에만 구글 토큰이 있다. 이때 한 번 읽어서 만 13세 이상인지만 계정에 적어 둔다.
      readBand(session.provider_token).then(function (band) {
        if (band) {
          apply(band, '계정에서 나이대를 읽었어요.');
          try { client.auth.updateUser({ data: { age_band: band } }); } catch (e) { /* 저장 못 해도 이번엔 적용돼요 */ }
        } else if (meta.age_band === 'kid' || meta.age_band === 'teen') {
          apply(meta.age_band, '');
        } else {
          apply(null, '구글 계정에서 나이를 읽지 못했어요. 아래에서 직접 골라 주세요.');
        }
      });
    } else if (meta.age_band === 'kid' || meta.age_band === 'teen') {
      apply(meta.age_band, '');
    } else {
      state.band = null; emit();
    }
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
        options: { redirectTo: location.origin + location.pathname, scopes: BIRTHDAY_SCOPE }
      });
    });
  }

  function logout() {
    return getClient().then(function (c) { return c.auth.signOut(); }).then(function () { handle('SIGNED_OUT', null); });
  }

  window.TaloricAuth = {
    init: init, login: login, logout: logout,
    state: function () { return state; },
    onChange: function (f) { listeners.push(f); },
    _ageBand: ageBand
  };
})();
