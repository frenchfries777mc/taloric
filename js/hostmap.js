/* github.io 로 들어온 사람은 다른 사이트 링크도 github.io 끼리만 다니게 한다 (TaloricHost).
   frenchfries777.com → github.io/hub/…, games·educations·tools·prototypes 는 github.io/<이름>/…, taloric.frenchfries777.com 은 github.io/taloric/ 로 바꾼다.
   github.io 가 아닌 주소(.com 등)로 들어오면 아무것도 바꾸지 않는다. 설정도 화면도 없다. */
(function (root) {
  'use strict';
  var GH = /\.github\.io$/i, SITE = /^(?:www\.)?frenchfries777\.com$/i, CHAT = /^(?:taloric|tlrc)\.frenchfries777\.com$/i;
  var TOP = { games: 1, educations: 1, tools: 1, prototypes: 1 };   // 저장소가 따로라 github.io 맨 위 경로에 있는 곳. 나머지(허브, 위키, 로그인, 커뮤니티…)는 /hub/ 아래

  function onGithub(loc) { loc = loc || root.location; return !!(loc && GH.test(String(loc.hostname || ''))); }
  function map(url, loc) {
    loc = loc || root.location;
    var s = String(url == null ? '' : url);
    if (!onGithub(loc)) return s;
    var u; try { u = new URL(s); } catch (e) { return s; }
    if (u.protocol !== 'https:' || u.port) return s;
    var rest = u.pathname + u.search + u.hash;
    if (CHAT.test(u.hostname)) return loc.origin + '/taloric' + rest;
    if (SITE.test(u.hostname)) return loc.origin + (TOP[u.pathname.split('/')[1]] ? '' : '/hub') + rest;
    return s;
  }

  var api = { onGithub: onGithub, map: map };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricHost = api;
})(typeof window !== 'undefined' ? window : globalThis);
