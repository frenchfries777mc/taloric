/* 출석 보상. 로그인한 채로 Taloric 에 들어오면 허브 코인을 하루에 한 번 받는다(매일 10, 연속 7일째마다 25).
   허브 사이트 출석(ff_coin_daily)과는 별개다. 지급·중복 막기·연속 일수는 모두 DB 함수 taloric_attend() 가 정한다
   (supabase/migrations/20261202000000_taloric_attend.sql: 한국 시간 날짜, 같은 날 두 번째 호출은 got=0, 행 잠금으로 동시 호출도 안전).
   여기서는 호출하고 돌려받은 숫자(coins, got, streak)를 보여 주기만 한다. 금액은 서버가 준 값을 그대로 쓴다.
   - 받은 순간: 채팅 입력창 바로 위 가운데에 작은 카드(코인이 떨어지고 +N 이 올라가고 7칸이 채워진다. 7일째는 코인 주위로 픽셀이 튄다)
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
  // 카드에 쓸 값. 서버가 준 got 이 0 이면 이미 받은 날이라 카드가 없다.
  function card(r) {
    if (!r || !r.got) return null;
    var bonus = r.streak > 0 && r.streak % 7 === 0;
    var days = bonus ? 7 : ((r.streak - 1) % 7) + 1;   // 7칸 중 오늘 칸(8일째는 다시 1칸)
    return { got: r.got, bonus: bonus, days: Math.max(days, 1), sub: bonus ? r.streak + '일 연속' : '연속 ' + Math.max(r.streak, 1) + '일' };
  }
  function sideText(r) { return r ? '코인 ' + r.coins + ' · 연속 ' + Math.max(r.streak, 1) + '일' : ''; }

  var api = { kstDay: kstDay, parse: parse, card: card, sideText: sideText };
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
  var COIN = (function () {   // 로고의 # 격자를 닮은 12x12 픽셀 코인
    var r = '', c = 5.5, x, y, d, edge, mark;
    for (y = 0; y < 12; y++) for (x = 0; x < 12; x++) {
      d = (x - c) * (x - c) + (y - c) * (y - c);
      if (d > 31) continue;
      edge = d > 21; mark = !edge && (x === 4 || x === 7 || y === 4 || y === 7) && x >= 3 && x <= 8 && y >= 3 && y <= 8;
      r += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + (edge || mark ? '#63830b' : '#b5e61d') + '"/>';
    }
    return '<svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
  })();
  function toast(c) {
    if (!c) return;
    if (toastEl) toastEl.remove();
    var el = document.createElement('div'), i, html = '', still = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.className = 'att-toast'; el.setAttribute('role', 'status');
    for (i = 1; i <= 7; i++) html += '<i' + (i <= c.days ? ' class="on' + (i === c.days ? ' now' : '') + '" style="animation-delay:' + (500 + (i - 1) * 110) + 'ms"' : '') + '></i>';
    var burst = '';
    if (c.bonus) for (i = 0; i < 10; i++) { var g = i / 10 * Math.PI * 2, r = 46 + (i % 2) * 16; burst += '<b style="--dx:' + Math.round(Math.cos(g) * r) + 'px;--dy:' + Math.round(Math.sin(g) * r) + 'px"></b>'; }
    el.innerHTML = '<span class="att-coin">' + COIN + burst + '</span><span class="att-txt"><span class="att-n px">+' + (still ? c.got : 0) + '</span><span class="att-s">' + c.sub + '</span></span><span class="att-days">' + html + '</span>';
    if (still) el.classList.add('still');
    var host = document.getElementById('composer');
    (host || document.body).appendChild(el);
    if (!host) el.classList.add('att-fix');
    toastEl = el;
    if (!still) {   // 숫자가 0 에서 올라간다
      var n = el.querySelector('.att-n'), t0 = Date.now() + 700;
      (function step() {
        if (!el.isConnected) return;
        var p = Math.min(1, Math.max(0, (Date.now() - t0) / 700));
        n.textContent = '+' + Math.round(c.got * (1 - Math.pow(1 - p, 3)));
        if (p < 1) root.requestAnimationFrame(step);
      })();
    }
    clearTimeout(timer); timer = setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); if (toastEl === el) toastEl = null; }, 320); }, 4300);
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
      paintSide(r); toast(card(r));
    }).catch(function () { /* 실패하면 조용히 넘어간다. 다음에 들어오거나 창으로 돌아올 때 다시 해 본다 */ }).then(function () { busy = false; });
  }

  A.onChange(function (st) { if (st.signedIn) claim(); else { doneDay = ''; doneUid = ''; last = null; paintSide(null); } });
  // 탭을 열어 둔 채 자정(한국 시간)을 넘기면 돌아왔을 때 새 날 출석을 받는다
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') claim(); });
  if (A.state().signedIn) claim();
})(typeof window !== 'undefined' ? window : globalThis);
