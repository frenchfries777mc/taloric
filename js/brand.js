/* 사이트 이름 교정 (TaloricBrand): 이 사이트의 이름은 Frenchfries777(끝에 777), 도메인은 frenchfries777.com, 채팅은 taloric.frenchfries777.com 이다.
   AI 가 이름을 줄여 "frenchfries.com", "Frenchfries 사이트"처럼 777 을 빼고 쓰면 답이 화면에 나가기 전에 바로잡는다.
   - 영어로 붙여 쓴 이름(Frenchfries, frenchfries, FrenchFries)만 고친다. 띄어 쓴 "french fries"(음식)와 "프렌치프라이"(감자튀김)는 건드리지 않는다.
   - 「프렌치프라이즈」는 사이트·계정·위키 같은 말 바로 앞에 있을 때만 사이트 이름으로 보고 고친다.
   - 주소 뒤에 경로가 붙은 frenchfries.com/…은 고치지 않는다(지어낸 경로를 진짜 주소처럼 만들지 않으려고. 링크로 안 만드는 일은 js/markdown.js 가 한다).
   순수 함수라 Node 에서도 돈다(test/brand.test.js). */
(function (root) {
  'use strict';
  var NAME = 'Frenchfries777', HOST = 'frenchfries777.com', CHAT = 'taloric.frenchfries777.com';
  var EN = /\b([Ff]rench[Ff]ries)(?!\s?7)(?!\.com\/)/g;   // 붙여 쓴 영어 이름(대소문자 섞임 포함), 777 이 이미 있거나 경로가 붙은 주소는 제외
  var KO = /프렌치프라이즈(?!\s?777)(?=\s*(?:사이트|웹사이트|홈페이지|계정|위키|허브|채팅|게임|도구|교육))/g;
  function fix(text) {
    var s = String(text == null ? '' : text);
    if (s.length < 11 || (!/french/i.test(s) && s.indexOf('프렌치프라이즈') < 0)) return s;
    return s.replace(EN, function (m) { return m + '777'; }).replace(KO, NAME);
  }
  // 채팅 AI 에게 붙이는 이름 안내(js/router.js note 가 쓴다)
  var RULE = '[이름] 이 사이트의 이름은 ' + NAME + '(끝에 777이 꼭 붙어요)이고, 도메인은 ' + HOST + ', 이 채팅(Taloric)은 ' + CHAT + ' 이에요. 이름이나 주소를 쓸 때 777을 빼거나 줄여 쓰지 마세요(frenchfries.com 같은 주소는 없어요).';
  var api = { fix: fix, RULE: RULE, NAME: NAME, HOST: HOST, CHAT: CHAT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricBrand = api;
})(typeof window !== 'undefined' ? window : globalThis);
