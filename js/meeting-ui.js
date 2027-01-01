/* AI 회의 화면 (TaloricMeeting): 회의는 일반 대화와 섞이지 않고 언제나 따로 열린 새 대화(meeting 표시)에서 돈다. 왼쪽 메뉴 단추는 없다.
   채팅에서 회의를 시키는 말(「여러 AI한테 물어봐서 이름 후보 모아 줘」)이면 js/router.js 가 AI 로 뜻을 정하고(후보는 wanted 가 모으기만 한다), js/app.js 가 그 말을 새 회의 대화로 옮겨 시작한다.
   회의 대화는 일반 대화에 meeting 표시만 붙인 것이다(저장은 이 기기와 계정, 프로젝트와 무관). 보낸 질문의 답이 나오면 js/panel.js 가
   여러 AI의 의견 모으기(종합 = 아이디어 목록, 눈에 띄는 아이디어, 다른 관점)를 자동으로 시작한다. 지난 회의는 대화 목록(★ 표시)에서 다시 연다.
   panel.enabled 가 꺼져 있거나 로그인하지 않았으면 회의는 열리지 않는다. 프로젝트 자료는 회의에 쓰이지 않는다(회의 대화에는 프로젝트가 붙지 않는다).
   #meetNav 는 옛 캐시 js 가 읽어서 숨긴 빈 단추로만 남겨 뒀다. */
(function () {
  'use strict';
  var P = window.TaloricPanel, A = window.TaloricAuth;
  if (!P || !A) return;
  var $ = function (id) { return document.getElementById(id); };
  var banner = $('meetBanner'), chipBar = $('meetChipBar'), input = $('input');
  if (!banner || !chipBar || !input) return;
  var DEFAULT_PH = input.getAttribute('placeholder') || '';
  var PH = '아이디어가 필요한 걸 물어봐요… (예: 이름 짓기, 기획, 계획)';

  function App() { return window.TaloricApp; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function on() { var s = A.state && A.state(); return !!(P.enabled() && s && s.signedIn); }
  function activeIsMeeting() { var a = App(), c = a && a.activeConv && a.activeConv(); return !!(c && c.meeting); }
  function projectsOpen() { var U = window.TaloricProjectsUI; return !!(U && U.mode && U.mode()); }

  // 회의를 시키는 말일 수도 있는 말(라우터 후보만 모은다. 정말 그런지는 AI 가 정한다)
  var WANT = /회의|여러\s*(?:개의\s*)?(?:AI|ai|에이아이|인공지능)|(?:AI|ai|에이아이|인공지능)\s*(?:들|여럿|끼리|한테\s*다)|의견\s*(?:을\s*)?(?:모아|모으)|브레인\s*스토밍/i;
  function wanted(t) { t = String(t == null ? '' : t); return t.length <= 600 && WANT.test(t); }

  function sync() {
    var m = on() && activeIsMeeting() && !projectsOpen();
    banner.textContent = ''; chipBar.textContent = '';
    banner.hidden = !m; chipBar.hidden = !m;
    input.setAttribute('placeholder', m ? PH : DEFAULT_PH);
    if (!m) return;
    var t = el('span', 'pb-t'); t.appendChild(el('b', null, 'AI 회의')); t.appendChild(document.createTextNode(' 여러 AI의 의견을 모아 요약해요'));
    banner.appendChild(el('span', 'meet-star', '★')); banner.appendChild(t);
    chipBar.appendChild(el('span', 'proj-chip', 'AI 회의 · 의견 모으기'));
  }

  A.onChange(sync);
  document.addEventListener('taloric:history', sync);
  // pending·leave 는 예전 호출이 남아 있어도 되도록 두었다(이제 회의 화면을 미리 여는 일이 없다)
  window.TaloricMeeting = { sync: sync, leave: function () {}, pending: function () { return false; }, active: function () { return on() && activeIsMeeting(); }, available: on, wanted: wanted };
  sync();
})();
