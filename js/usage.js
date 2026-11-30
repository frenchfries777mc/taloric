/* 오늘 남은 양 (TaloricUsage): 설정 > 계정에 동그란 게이지와 남은 비율(예: 70%)을 보여 준다.
   값은 ff-ai Worker 가 이미 계산하는 "내 오늘 몫"의 남은 비율(GET / 의 me.left, 0~1)을 그대로 쓴다. 우리 쪽에 새 서버·표·스위치는 없다.
   로그인한 사람에게만 보이고, 값을 못 받으면 줄 자체를 숨긴다(오류 글을 띄우지 않는다). 설정 창을 열 때와 로그인이 바뀔 때 한 번 받는다.
   관리자(taloric-knowledge /admin/overview?probe=1 이 확인)는 한도가 없어서 ∞ 로 보인다. 색은 20% 이하 노랑, 0% 빨강. */
(function (root) {
  'use strict';
  var TIMEOUT = 8000, NS = 'http://www.w3.org/2000/svg', C = 2 * Math.PI * 14;

  // ---- 순수 함수 (화면 없이 시험한다) ----
  // 남은 비율(0~1) → 0~100. 조금이라도 남았으면 0% 로 보이지 않게 최소 1.
  function pct(left) {
    var n = Number(left);
    if (!isFinite(n)) return null;
    if (n <= 0) return 0;
    return Math.max(1, Math.min(100, Math.round(n * 100)));
  }
  function level(p) { return p <= 0 ? 'out' : (p <= 20 ? 'low' : 'ok'); }
  // ff-ai 의 GET / 응답 → 화면 값. 모르는 모양이면 null(줄을 숨긴다).
  function parse(j, admin) {
    if (admin) return { inf: true, pct: 100, level: 'ok', text: '∞' };
    var me = j && typeof j === 'object' ? j.me : null;
    if (!me || typeof me !== 'object') return null;
    var p = pct(me.left);
    if (p == null) return null;
    return { inf: false, pct: p, level: level(p), text: p + '%' };
  }
  function label(v) { return v.inf ? '오늘 제한 없음' : '오늘 ' + v.pct + '% 남음'; }

  function getJson(url, token, fetchImpl, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || TIMEOUT) : null;
    var init = { headers: { authorization: 'Bearer ' + token } };
    if (ctl) init.signal = ctl.signal;
    return fetchImpl(url, init).then(function (r) { if (timer) clearTimeout(timer); return r && r.ok ? r.json().catch(function () { return null; }) : null; }, function () { if (timer) clearTimeout(timer); return null; });
  }
  // 로그인 토큰으로 내 남은 양과 관리자 여부를 받아 화면 값으로 돌려준다. 못 받으면 null.
  function fetchUsage(cfg, token, fetchImpl) {
    var ai = String((cfg && cfg.agentUrl) || '').replace(/\/+$/, ''), kn = String((cfg && cfg.knowledgeUrl) || '').replace(/\/+$/, '');
    if (!ai || !token) return Promise.resolve(null);
    var adm = kn ? getJson(kn + '/admin/overview?probe=1', token, fetchImpl).then(function (j) { return !!(j && j.admin === true); }) : Promise.resolve(false);
    return Promise.all([getJson(ai, token, fetchImpl), adm]).then(function (r) { return parse(r[0], r[1]); });
  }

  // ---- 화면 ----
  function svg(doc, tag, attrs) { var e = doc.createElementNS(NS, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }
  function draw(doc, box, v) {
    box.textContent = '';
    box.className = 'use-gauge ' + v.level;
    box.setAttribute('role', 'img'); box.setAttribute('aria-label', label(v)); box.title = label(v);
    var s = svg(doc, 'svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' });
    s.appendChild(svg(doc, 'circle', { 'class': 'bg', cx: 18, cy: 18, r: 14 }));
    s.appendChild(svg(doc, 'circle', { 'class': 'fg', cx: 18, cy: 18, r: 14, transform: 'rotate(-90 18 18)', 'stroke-dasharray': (C * v.pct / 100).toFixed(1) + ' ' + C.toFixed(1) }));
    var b = doc.createElement('b'); b.textContent = v.text;
    box.appendChild(s); box.appendChild(b);
  }
  function mount() {
    var doc = root.document, A = root.TaloricAuth, cfg = root.TALORIC_CONFIG || {};
    var anchor = doc && doc.getElementById('loginBtn');
    if (!doc || !A || !A.token || !anchor || !anchor.closest) return;
    var after = anchor.closest('.row');
    if (!after) return;
    var row = doc.createElement('div'); row.className = 'row use-row'; row.hidden = true;
    var t = doc.createElement('div'); t.className = 't'; var b = doc.createElement('b'); b.textContent = '오늘 남은 양'; t.appendChild(b);
    var gauge = doc.createElement('span'); row.appendChild(t); row.appendChild(gauge);
    after.parentNode.insertBefore(row, after.nextSibling);
    var seq = 0;
    function refresh() {
      var mine = ++seq;
      if (!A.state().signedIn) { row.hidden = true; return; }
      A.token().then(function (tok) { return fetchUsage(cfg, tok, root.fetch.bind(root)); }).then(function (v) {
        if (mine !== seq) return;
        if (!v) { row.hidden = true; return; }
        draw(doc, gauge, v); row.hidden = false;
      }, function () { if (mine === seq) row.hidden = true; });
    }
    doc.addEventListener('settings:open', refresh);
    A.onChange(refresh);
  }

  var api = { pct: pct, level: level, parse: parse, label: label, fetchUsage: fetchUsage, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.TaloricUsage = api; if (root.document) root.document.addEventListener('DOMContentLoaded', mount); }
})(typeof window !== 'undefined' ? window : globalThis);
