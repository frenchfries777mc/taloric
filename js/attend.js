/* 출석 보상. 로그인한 채로 Taloric 에 들어오면 허브 코인을 하루에 한 번 받는다(매일 10, 연속 7일째마다 25).
   허브 사이트 출석(ff_coin_daily)과는 별개다. 지급·중복 막기·연속 일수는 모두 DB 함수 taloric_attend() 가 정한다
   (supabase/migrations/20261202000000_taloric_attend.sql: 한국 시간 날짜, 같은 날 두 번째 호출은 got=0, 행 잠금으로 동시 호출도 안전).
   여기서는 호출하고 돌려받은 숫자(coins, got, streak)를 보여 주기만 한다. 금액은 서버가 준 값을 그대로 쓴다.
   - 받은 순간: 화면 아래에 작은 알림 한 줄(오늘 +N, 7일째 같은 보너스 날은 그렇게 표시)
   - 사이드바 이름 아래: 코인과 연속 일수. 이미 받은 날에도 로그인 중이면 늘 보인다. */
(function (root) {
  'use strict';
  var KST = 9 * 3600000;

  // 한국 시간 날짜 'YYYY-MM-DD'
  function kstDay(now) { return new Date((now == null ? Date.now() : now) + KST).toISOString().slice(0, 10); }
  function int(v, max) { var n = Math.floor(Number(v)); return isFinite(n) && n >= 0 && n <= max ? n : 0; }

  // rpc 가 돌려준 행(배열이거나 한 줄) → { coins, got, streak }
  function parse(rows) {
    var r = Array.isArray(rows) ? rows[0] : rows;
    if (!r || typeof r !== 'object') return null;
    return { coins: int(r.coins, 1e9), got: int(r.got, 1e6), streak: int(r.streak, 1e5) };
  }
  // 알림 문구. 서버가 준 got 이 0 이면 이미 받은 날이라 알림이 없다.
  function toastText(r) {
    if (!r || !r.got) return '';
    var bonus = r.streak > 0 && r.streak % 7 === 0;
    return bonus ? '연속 ' + r.streak + '일째 출석 보너스 +' + r.got + ' 허브코인' : '오늘 출석 +' + r.got + ' 허브코인' + (r.streak > 1 ? ' · 연속 ' + r.streak + '일째' : '');
  }
  function sideText(r) { return r ? '코인 ' + r.coins + ' · 연속 ' + Math.max(r.streak, 1) + '일' : ''; }

  var api = { kstDay: kstDay, parse: parse, toastText: toastText, sideText: sideText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TaloricAttend = api;
  if (typeof document === 'undefined') return;

  var A = root.TaloricAuth, busy = false, doneDay = '', doneUid = '', toastEl = null, timer = 0, last = null;
  if (!A) return;

  function paintSide(r) {
    var n = document.getElementById('sideCoin');
    if (!n) return;
    n.textContent = sideText(r); n.hidden = !r;
  }
  function toast(text) {
    if (!text) return;
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'att-toast'; toastEl.setAttribute('role', 'status'); toastEl.hidden = true; document.body.appendChild(toastEl); }
    toastEl.textContent = text; toastEl.hidden = false;
    clearTimeout(timer); timer = setTimeout(function () { toastEl.hidden = true; }, 5000);
  }

  function claim() {
    var st = A.state();
    if (!st.signedIn || busy) return;
    var day = kstDay();
    if (doneDay === day && doneUid === (st.uid || 'x')) return;
    busy = true;
    A.client().then(function (c) { return c.rpc('taloric_attend'); }).then(function (res) {
      if (res && res.error) throw res.error;
      var r = parse(res && res.data);
      if (!r) return;
      doneDay = day; doneUid = st.uid || 'x'; last = r;
      paintSide(r); toast(toastText(r));
    }).catch(function () { /* 실패하면 조용히 넘어간다. 다음에 들어오거나 창으로 돌아올 때 다시 해 본다 */ }).then(function () { busy = false; });
  }

  A.onChange(function (st) { if (st.signedIn) claim(); else { doneDay = ''; doneUid = ''; last = null; paintSide(null); } });
  // 탭을 열어 둔 채 자정(한국 시간)을 넘기면 돌아왔을 때 새 날 출석을 받는다
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') claim(); });
  if (A.state().signedIn) claim();
})(typeof window !== 'undefined' ? window : globalThis);
