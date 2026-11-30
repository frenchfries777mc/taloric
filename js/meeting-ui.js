/* AI 회의 화면 (TaloricMeeting): 왼쪽 메뉴의 "AI 회의" 항목과 독립 화면.
   회의 대화는 일반 대화에 meeting 표시만 붙인 것이다(저장은 이 기기, 프로젝트와 무관). 보낸 질문의 답이 나오면 js/panel.js 가
   여러 AI의 의견 모으기(종합 = 아이디어 목록, 눈에 띄는 아이디어, 다른 관점)를 자동으로 시작한다. 종합과 AI별 탭은 panel.js 그대로다.
   panel.enabled 가 꺼져 있거나 로그인하지 않았으면 항목이 나오지 않는다. 프로젝트 자료는 회의에 쓰이지 않는다(회의 대화에는 프로젝트가 붙지 않는다). */
(function () {
  'use strict';
  var P = window.TaloricPanel, A = window.TaloricAuth;
  if (!P || !A) return;
  var $ = function (id) { return document.getElementById(id); };
  var nav = $('meetNav'), banner = $('meetBanner'), chipBar = $('meetChipBar'), input = $('input');
  if (!nav || !banner || !chipBar || !input) return;
  var DEFAULT_PH = input.getAttribute('placeholder') || '';
  var PH = '아이디어가 필요한 걸 물어봐요… (예: 이름 짓기, 기획, 계획)';
  var pending = false;   // 회의 화면을 열었고 아직 첫 말을 보내지 않음

  function App() { return window.TaloricApp; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function on() { var s = A.state && A.state(); return !!(P.enabled() && s && s.signedIn); }
  function activeIsMeeting() { var a = App(), c = a && a.activeConv && a.activeConv(); return !!(c && c.meeting); }
  function inMeeting() { return on() && (pending || activeIsMeeting()); }
  function projectsOpen() { var U = window.TaloricProjectsUI; return !!(U && U.mode && U.mode()); }
  function closeDrawer() { var a = $('app'); if (a) a.classList.remove('drawer'); var s = $('scrim'); if (s) s.hidden = true; }

  function sync() {
    nav.hidden = !on();
    var m = inMeeting() && !projectsOpen();
    nav.classList.toggle('active', m);
    if (m) nav.setAttribute('aria-current', 'true'); else nav.removeAttribute('aria-current');
    banner.textContent = ''; chipBar.textContent = '';
    banner.hidden = !m; chipBar.hidden = !m;
    input.setAttribute('placeholder', m ? PH : DEFAULT_PH);
    if (!m) return;
    var t = el('span', 'pb-t'); t.appendChild(el('b', null, 'AI 회의')); t.appendChild(document.createTextNode(pending ? ' 질문은 Google Gemini, Pollinations, LLM7, Cloudflare의 AI에게도 전달돼요(기억, 파일, 사진은 제외). 무료 등급이라 Google이 제품 개선에 쓸 수 있어요.' : ' 여러 AI의 의견을 모아 요약해요'));
    banner.appendChild(el('span', 'meet-star', '★')); banner.appendChild(t);
    chipBar.appendChild(el('span', 'proj-chip', 'AI 회의 · 의견 모으기'));
  }
  // 새 회의 자리를 연다: 빈 대화 화면 + 회의 머리띠. 첫 말을 보내면 그 대화가 회의 대화가 되고, 질문을 보내자마자 회의가 시작된다(따로 누를 단추가 없다). 외부 AI로 전달된다는 안내는 이 머리띠에 항상 보인다.
  function open() {
    var U = window.TaloricProjectsUI; if (U && U.leave) U.leave();
    if (window.TaloricSkillsUI) TaloricSkillsUI.leave();
    var a = App(); if (a && a.startIn) a.startIn();
    pending = true; sync();
    input.focus({ preventScroll: true });
  }
  function leave() { if (!pending) return; pending = false; sync(); }

  nav.addEventListener('click', function () { if (pending && !activeIsMeeting() && !projectsOpen()) { closeDrawer(); return; } open(); closeDrawer(); });
  A.onChange(function () { if (!on()) pending = false; sync(); });
  document.addEventListener('taloric:history', sync);
  window.TaloricMeeting = { sync: sync, leave: leave, pending: function () { return pending && on(); }, active: inMeeting };
  sync();
})();
