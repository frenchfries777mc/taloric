/* 화면 설정: 테마(시스템/어둡게/밝게)와 글자 크기.
   <head>에서 바로(defer 없이) 실행해서 첫 화면부터 고른 모양으로 그린다(깜빡임 방지).
   고른 값은 이 브라우저의 localStorage 에만 둔다. 저장이 막혀 있어도 이 탭에서는 바뀐다.
   html 에 data-theme="dark|light", data-fs="s|m|l|xl" 을 달고, 나머지는 css/app.css 가 맡는다. */
(function (root) {
  'use strict';
  var THEME_KEY = 'taloric.v1.theme', SIZE_KEY = 'taloric.v1.fontsize';
  var THEMES = ['system', 'dark', 'light'], SIZES = ['s', 'm', 'l', 'xl'];
  var DEFAULT_THEME = 'dark', DEFAULT_SIZE = 'm';   // 기본은 지금까지의 모양(어둡게, 보통)
  var BAR = { dark: '#000000', light: '#f6faf6' };   // 주소창 색(meta theme-color)

  function pick(list, v, d) { return list.indexOf(v) >= 0 ? v : d; }
  function read(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { root.localStorage.setItem(k, v); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }

  var theme = pick(THEMES, read(THEME_KEY), DEFAULT_THEME);
  var size = pick(SIZES, read(SIZE_KEY), DEFAULT_SIZE);
  var listeners = [];

  function lightPref() { return !!(root.matchMedia && root.matchMedia('(prefers-color-scheme: light)').matches); }
  function resolved() { return theme === 'system' ? (lightPref() ? 'light' : 'dark') : theme; }

  function apply() {
    var doc = root.document, el = doc && doc.documentElement;
    if (!el) return;
    var r = resolved();
    el.setAttribute('data-theme', r);
    el.setAttribute('data-fs', size);
    var meta = doc.querySelector && doc.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', BAR[r]);
  }
  function emit() { listeners.slice().forEach(function (f) { try { f(api.state()); } catch (e) { /* 듣는 쪽 오류는 무시 */ } }); }

  function setTheme(v) { theme = pick(THEMES, v, theme); write(THEME_KEY, theme); apply(); emit(); }
  function setSize(v) { size = pick(SIZES, v, size); write(SIZE_KEY, size); apply(); emit(); }

  var api = {
    THEMES: THEMES, SIZES: SIZES, setTheme: setTheme, setSize: setSize,
    state: function () { return { theme: theme, size: size, resolved: resolved() }; },
    onChange: function (f) { listeners.push(f); }
  };

  apply();
  if (root.document) root.document.addEventListener('DOMContentLoaded', apply);   // meta 가 아직 없었을 때를 위해 한 번 더
  // 시스템 설정을 따르는 중이면 운영체제의 밝기가 바뀔 때 같이 바꾼다
  try {
    var mq = root.matchMedia && root.matchMedia('(prefers-color-scheme: light)');
    if (mq) { var onSys = function () { if (theme === 'system') { apply(); emit(); } }; if (mq.addEventListener) mq.addEventListener('change', onSys); else if (mq.addListener) mq.addListener(onSys); }
  } catch (e) { /* 지원하지 않으면 건너뜀 */ }
  // 다른 탭에서 바꾼 값 반영
  if (root.addEventListener) root.addEventListener('storage', function (e) {
    if (e.key !== THEME_KEY && e.key !== SIZE_KEY) return;
    theme = pick(THEMES, read(THEME_KEY), DEFAULT_THEME); size = pick(SIZES, read(SIZE_KEY), DEFAULT_SIZE);
    apply(); emit();
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TaloricTheme = api;
})(typeof window !== 'undefined' ? window : globalThis);
