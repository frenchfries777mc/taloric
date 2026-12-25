/* 설정 「알림」(감시·알림 탭). 새 알림 종류를 만들지 않고 이미 있는 것만 켜고 끈다.
   - 앱 밖 알림: 이 기기의 웹 푸시(js/push.js) 켜기·끄기
   - 화면 안 띵!: 사이트를 보고 있을 때 뜨는 「띵! 알림 n개」(js/watch.js) 이 기기에서만
   - 종류: 감시·예약·지켜보기·사이트 소식. 끈 종류는 잠금화면 알림과 「띵!」에서 빠지고 알림함에는 그대로 쌓인다(서버 표 taloric_settings.notify_off).
   종류 이름과 알림 종류 표는 worker/knowledge/push.js 의 KIND_GROUP 과 같다. */
(function (root) {
  'use strict';
  var DING_KEY = 'taloric.v1.dingOff';
  var GROUPS = [['watch', '감시'], ['sched', '예약'], ['follow', '지켜보기'], ['site', '사이트 소식']];
  var KIND_GROUP = { created: 'watch', change: 'watch', unreadable: 'watch', schedule: 'sched', schedule_fail: 'sched', follow: 'follow', site: 'site' };

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* 저장이 막혀도 그대로 간다 */ } return null; }
  // 끈 묶음 목록에서 고른 알림들이 전부 꺼진 것인지
  function allMuted(off, kinds) {
    if (!off || !off.length || !kinds || !kinds.length) return false;
    return kinds.every(function (k) { return off.indexOf(KIND_GROUP[k] || k) >= 0; });
  }
  function toggled(off, group, on) {
    var out = (off || []).filter(function (g) { return g !== group; });
    if (!on) out.push(group);
    return out;
  }
  var pure = { GROUPS: GROUPS, KIND_GROUP: KIND_GROUP, allMuted: allMuted, toggled: toggled };
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof document === 'undefined') return;

  var off = [], kindsReady = false, A = root.TaloricAuth, S = root.TaloricSettings;
  function dingOn() { return store(DING_KEY) !== '1'; }
  // watch.js 가 「띵!」을 띄우기 전에 묻는다: 새로 온 알림 종류가 전부 꺼진 것이면 띄우지 않는다
  function dingAllowed(kinds) { return dingOn() && !allMuted(off, kinds); }
  function loadOff() {
    if (!A || !A.state().signedIn) { off = []; kindsReady = false; return Promise.resolve(); }
    return A.client().then(function (c) { return c.from('taloric_settings').select('notify_off').maybeSingle(); }).then(function (r) {
      if (r.error) { kindsReady = false; return; }
      off = (r.data && r.data.notify_off) || []; kindsReady = true;
    }).catch(function () { kindsReady = false; });
  }

  root.TaloricNotify = { pure: pure, dingAllowed: dingAllowed, off: function () { return off.slice(); } };
  if (!S || !A) return;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function mkRow(title) {
    var row = el('div', 'row'), t = el('div', 't'), b = el('b', null, title), sub = el('span');
    var sw = el('button', 'sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', title);
    t.appendChild(b); t.appendChild(sub); row.appendChild(t); row.appendChild(sw);
    return { row: row, sw: sw, sub: sub, set: function (on) { sw.setAttribute('aria-checked', String(!!on)); }, get: function () { return sw.getAttribute('aria-checked') === 'true'; } };
  }
  var pane = S.addSection('알림', 'watch');
  var push = mkRow('앱을 닫아도 받기'), ding = mkRow('화면 안 띵!');
  pane.appendChild(push.row); pane.appendChild(ding.row);
  var kindRows = GROUPS.map(function (g) { var r = mkRow(g[1]); r.group = g[0]; pane.appendChild(r.row); return r; });

  function paint() {
    var inn = !!(A.state().signedIn);
    ding.set(dingOn());
    push.row.hidden = !inn || !root.TaloricPush;
    kindRows.forEach(function (r) { r.row.hidden = !inn || !kindsReady; r.set(off.indexOf(r.group) < 0); });
    if (root.TaloricPush && inn) root.TaloricPush.status().then(function (s) {
      push.row.hidden = s === 'none';
      push.set(s === 'on'); push.sw.disabled = s === 'blocked';
      push.sub.textContent = s === 'blocked' ? '브라우저에서 막혀 있어요' : '';
    });
  }
  push.sw.addEventListener('click', function () {
    if (push.sw.disabled) return;
    var want = !push.get(); push.sw.disabled = true;
    (want ? root.TaloricPush.enable() : root.TaloricPush.disable()).then(function () { push.sw.disabled = false; paint(); }, function () { push.sw.disabled = false; paint(); });
  });
  ding.sw.addEventListener('click', function () { store(DING_KEY, dingOn() ? '1' : '0'); paint(); });
  kindRows.forEach(function (r) {
    r.sw.addEventListener('click', function () {
      var prev = off, next = toggled(off, r.group, !r.get());
      off = next; paint();
      A.client().then(function (c) { return c.rpc('taloric_set_notify_off', { p_off: next }); }).then(function (res) { if (res.error) { off = prev; paint(); } }, function () { off = prev; paint(); });
    });
  });
  document.addEventListener('settings:open', function () { loadOff().then(paint); });
  if (A.onChange) A.onChange(function () { loadOff().then(paint); });
  loadOff().then(paint);
})(typeof window !== 'undefined' ? window : globalThis);
