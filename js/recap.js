/* 내 기록 포스터. "내 기록 포스터 만들어 줘", "요즘 얼마나 놀았어?", "이번 달 내 활동 정리해 줘" 같은 말이면,
   정한 기간(1~365일, 말이 없으면 30일, "전체"는 처음부터) 동안 내가 FF777 사이트에서 한 일을 모아 그림 한 장으로 보여 준다.
   주나 요일에 묶이지 않는다: 아무 때나, 아무 기간이나. 사용자가 「이미지 저장」을 누를 때만 파일로 내려받는다.
   AI 를 부르지 않는다(비용 0). 숫자는 서버 함수(taloric_site_recap, Worker /connections/siteread 의 kind 'recap')가 내 것만 읽어 주고, 그림은 이 기기의 캔버스가 그린다.
   그림에는 닉네임·이메일이 없다. 논 날, 많이 한 게임, 코인, 퀘스트만 있다. */
(function (root) {
  'use strict';
  var GNAME = { stickseum: 'Stickseum', seumarena: 'SeumArena', crownenvoy: 'Crown Envoy', beaconfall: 'Beaconfall', isleport: 'Isleport', vowkeep: 'Vowkeep', dummyparty: 'Dummy Party', tumblecrown: 'Tumble Crown', gatecrash: 'Gatecrash', kitchendefense: 'Kitchen Defense' };
  var doc = root.document, TIMEOUT = 12000;
  function cfg() { return root.TALORIC_CONFIG || {}; }
  function A() { return root.TaloricAuth; }
  function gname(g) { return GNAME[g] || String(g || '').slice(0, 24); }
  function int(v) { v = Math.floor(Number(v)); return isFinite(v) && v > 0 ? v : 0; }
  function kstDay(ms) { return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

  // ---------- 질문 알아보기 (후보만 모은다. 어느 기능으로 갈지는 라우터의 하이쿠가 정한다) ----------
  var WANT = /(내|나의)?\s*(기록|활동|플레이|한\s*일|논\s*날|놀)\s*(포스터|요약|카드|정리|돌아보|리캡|그림)|포스터|리캡|recap|(요즘|최근|이번\s*(주|달)|지난\s*(주|달)|올해|한\s*달|[0-9]+\s*(일|주|개월|달)).{0,12}(어땠|얼마나\s*(놀|했|플레이)|뭐\s*했|뭘\s*했|기록\s*(보여|알려|요약|정리)|활동)/i;
  var OTHER = /(친구|형|누나|언니|오빠|동생|걔|그\s*사람|남의|다른\s*사람|상대)(의|가|는|은)?\s*[^?]{0,10}(기록|활동|포스터)/;
  function wants(q) { q = String(q || ''); return q.length > 0 && q.length <= 200 && WANT.test(q); }

  // 말에서 기간(일수)을 읽는다. 0 = 전체. 말이 없으면 30.
  function period(q, now) {
    q = String(q || ''); now = now || Date.now();
    var kst = new Date(now + 9 * 3600 * 1000), dow = kst.getUTCDay() === 0 ? 7 : kst.getUTCDay();
    if (/전체|처음부터|지금까지|통틀어|모두\s*합쳐|since\s*the\s*start|all\s*time/i.test(q)) return 0;
    var m = q.match(/(\d{1,4})\s*(일|주|개월|달|년)/);
    if (m) { var n = Number(m[1]); return Math.min(365, Math.max(1, m[2] === '일' ? n : m[2] === '주' ? n * 7 : m[2] === '년' ? n * 365 : n * 30)); }
    if (/올해|1년|일\s*년|작년/.test(q)) return 365;
    if (/오늘/.test(q)) return 1;
    if (/이번\s*주/.test(q)) return dow;
    if (/이번\s*달/.test(q)) return kst.getUTCDate();
    if (/지난\s*주|일주일|한\s*주/.test(q)) return 7;
    return 30;
  }
  function spanLabel(days) { return days === 0 ? '처음부터 지금까지' : '최근 ' + days + '일'; }

  // ---------- 서버가 준 묶음 → 포스터 자료 (순수 함수, 시험용) ----------
  function longest(days) {   // 날짜 목록에서 가장 길게 이어서 논 날 수
    var best = 0, cur = 0, prev = '';
    days.slice().sort().forEach(function (d) { cur = prev && addDays(prev, 1) === d ? cur + 1 : 1; if (cur > best) best = cur; prev = d; });
    return best;
  }
  function model(d) {
    if (!d || typeof d !== 'object') return null;
    var since = /^\d{4}-\d{2}-\d{2}$/.test(String(d.since || '')) ? d.since : '', today = /^\d{4}-\d{2}-\d{2}$/.test(String(d.today || '')) ? d.today : '';
    if (!since || !today) return null;
    var span = Math.max(1, Math.min(366, Math.round((Date.parse(today) - Date.parse(since)) / 86400000) + 1));
    var played = (Array.isArray(d.play_days) ? d.play_days : []).filter(function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(String(x)); }).slice(0, 400);
    var set = {}; played.forEach(function (x) { set[x] = 1; });
    var by = d.by_game && typeof d.by_game === 'object' ? d.by_game : {}, mt = d.matches && typeof d.matches === 'object' ? d.matches : {};
    var games = Object.keys(by).filter(function (g) { return /^[a-z0-9_]{2,24}$/.test(g); }).map(function (g) { return { id: g, name: gname(g), days: int(by[g]), matches: int(mt[g]) }; })
      .filter(function (g) { return g.days > 0; }).sort(function (a, b) { return b.days - a.days || b.matches - a.matches; });
    var matches = Object.keys(mt).reduce(function (a, g) { return a + int(mt[g]); }, 0);
    var cells = [], weekly = span > 42;
    if (!weekly) { for (var i = 0; i < span; i++) { var dy = addDays(since, i); cells.push({ l: set[dy] ? 3 : 0, t: Number(dy.slice(8)) }); } }
    else {
      for (var w = 0; w < Math.ceil(span / 7); w++) {
        var n = 0; for (var k = 0; k < 7 && w * 7 + k < span; k++) if (set[addDays(since, w * 7 + k)]) n++;
        cells.push({ l: n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : 3, t: 0 });
      }
    }
    return { since: since, today: today, span: span, played: Object.keys(set).length, ratio: Math.round(Object.keys(set).length * 100 / span), best: longest(played), games: games.slice(0, 3), top: games[0] || null, matches: matches,
      coinsIn: int(d.coins_in), coinsOut: int(d.coins_out), quests: int(d.quests), streak: int(d.streak), cells: cells, weekly: weekly, ranks: d.rank && typeof d.rank === 'object' ? d.rank : {} };
  }
  function leadOf(m, days) {
    if (!m || !m.played) return spanLabel(days) + ' 동안은 사이트에서 논 기록이 없어요.';
    var s = spanLabel(days) + ' 중 ' + m.played + '일 놀았어요(' + m.ratio + '%).';
    if (m.top) s += ' 가장 많이 한 건 ' + m.top.name + '(' + m.top.days + '일' + (m.top.matches ? ', ' + m.top.matches + '판' : '') + ')이에요.';
    return s;
  }

  // ---------- 서버 부르기 ----------
  function fetchRecap(days, signal) {
    var a = A();
    return (a && a.token ? a.token() : Promise.resolve('')).then(function (t) {
      if (!t) return { s: 401, j: {} };
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, TIMEOUT) : 0;
      if (signal && ctl) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', function () { ctl.abort(); }); }
      return root.fetch(String(cfg().knowledgeUrl || '').replace(/\/+$/, '') + '/connections/siteread', { method: 'POST', signal: ctl ? ctl.signal : undefined, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ kind: 'recap', days: days }) })
        .then(function (res) { clearTimeout(timer); return res.json().catch(function () { return {}; }).then(function (j) { return { s: res.status, j: j || {} }; }); }, function () { clearTimeout(timer); return { s: 0, j: {} }; });
    });
  }
  var L = { login: '로그인하면 내 기록으로 만들어 줘요.', link: 'FF777 계정으로 들어와야 내 기록을 볼 수 있어요.', fail: '지금은 기록을 불러오지 못했어요. 잠시 뒤에 다시 해 주세요.', limit: '너무 빨라요. 잠시 뒤에 다시 해 주세요.', other: '내 기록만 볼 수 있어요.' };

  // 돌려주는 값: { lead, extra:{kind:'recap', data}|{kind:'action', action} }
  function answer(q, signal) {
    if (OTHER.test(String(q || ''))) return Promise.resolve({ lead: L.other });
    var days = period(q);
    var a = A();
    if (!a || !a.state || !a.state().signedIn) return Promise.resolve({ lead: L.login, extra: { kind: 'action', action: 'login' } });
    return fetchRecap(days, signal).then(function (r) {
      if (signal && signal.aborted) return null;
      if (r.s === 401) return { lead: L.login, extra: { kind: 'action', action: 'login' } };
      if (r.j && r.j.error === 'unlinked') return { lead: L.link, extra: { kind: 'action', action: 'link' } };
      if (r.s === 429) return { lead: L.limit };
      if (r.s !== 200 || !r.j || !r.j.data) return { lead: L.fail };
      var m = model(r.j.data);
      if (!m) return { lead: L.fail };
      if (!m.played) return { lead: leadOf(m, days) };
      return { lead: leadOf(m, days), extra: { kind: 'recap', data: { m: m, days: days } } };
    });
  }

  // ---------- 그림 (캔버스) ----------
  var COL = { bg0: '#0f2a14', bg1: '#06120a', bg2: '#000000', lime: '#b5e61d', green: '#22b14c', dark: '#1d6b33', text: '#e6f4ea', muted: '#7fa38b', off: 'rgba(34,177,76,0.18)' };
  var FONT = '"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",system-ui,sans-serif';
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function fmtDay(s) { return s.slice(5).replace('-', '/'); }
  function fit(c, text, max, font, size) {   // 글이 길면 글자 크기를 줄인다
    var s = size; c.font = font(s);
    while (s > 20 && c.measureText(text).width > max) { s -= 2; c.font = font(s); }
    return s;
  }
  // 그림을 canvas 에 그린다. img: 캐릭터 이미지(없으면 생략). 높이는 칸 수에 따라 달라지므로 canvas 크기를 여기서 정한다.
  function draw(canvas, m, days, img) {
    var W = 1080, cols = m.weekly ? 13 : 7, rows = Math.ceil(m.cells.length / cols), gap = 12, cw = Math.floor((W - 120 - gap * (cols - 1)) / cols), gh = rows * cw + (rows - 1) * gap;
    var H = 590 + gh + 60 + 2 * 150 + 20 + 110;   // 위쪽 590(머리·큰 숫자) + 달력 + 칸 두 줄 + 아래 여백
    canvas.width = W; canvas.height = H;
    var c = canvas.getContext('2d');
    var bg = c.createLinearGradient(0, 0, W * 0.4, H); bg.addColorStop(0, COL.bg0); bg.addColorStop(0.55, COL.bg1); bg.addColorStop(1, COL.bg2);
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    c.strokeStyle = COL.lime; c.lineWidth = 4; rr(c, 14, 14, W - 28, H - 28, 36); c.stroke();
    var y = 70;
    if (img) { c.save(); rr(c, 60, y, 120, 120, 24); c.clip(); c.fillStyle = '#e6f4ea'; c.fillRect(60, y, 120, 120); c.imageSmoothingEnabled = false; c.drawImage(img, 60, y, 120, 120); c.restore(); }
    c.textAlign = 'right'; c.fillStyle = COL.text; c.font = '700 44px ' + FONT; c.fillText('Taloric', W - 60, y + 50);
    c.fillStyle = COL.muted; c.font = '500 34px ' + FONT; c.fillText(fmtDay(m.since) + ' ~ ' + fmtDay(m.today) + ' · ' + m.span + '일', W - 60, y + 100);
    y += 150;
    c.textAlign = 'left'; c.fillStyle = COL.lime; c.font = '800 220px ' + FONT;
    var big = String(m.played); c.fillText(big, 60, y + 200);
    var bw = c.measureText(big).width; c.fillStyle = COL.text; c.font = '600 56px ' + FONT; c.fillText('일 놀았어요', 60 + bw + 24, y + 200);
    c.fillStyle = COL.muted; c.font = '500 36px ' + FONT; c.fillText(spanLabel(days) + ' 중 ' + m.ratio + '%', 60, y + 262);
    y += 330 + 40;
    for (var i = 0; i < m.cells.length; i++) {
      var cx = 60 + (i % cols) * (cw + gap), cy = y + Math.floor(i / cols) * (cw + gap), l = m.cells[i].l;
      c.fillStyle = l === 0 ? COL.off : l === 1 ? COL.dark : l === 2 ? COL.green : COL.lime; rr(c, cx, cy, cw, cw, 12); c.fill();
      if (!m.weekly && m.cells[i].t) { c.textAlign = 'center'; c.fillStyle = l === 0 ? COL.muted : '#000'; c.font = '600 ' + Math.max(18, Math.round(cw * 0.26)) + 'px ' + FONT; c.fillText(String(m.cells[i].t), cx + cw / 2, cy + cw - 12); }
    }
    c.textAlign = 'left'; y += gh + 60;
    var tiles = [   // [이름표, 값, 작은 글]
      ['가장 많이 한 게임', m.top ? m.top.name : '-', m.top ? m.top.days + '일' + (m.top.matches ? ' · ' + m.top.matches + '판' : '') : ''],
      ['이어서 논 가장 긴 기록', m.best + '일', ''],
      ['번 코인', (m.coinsIn ? '+' + m.coinsIn : '0') + ' 코인', m.coinsOut ? '쓴 코인 ' + m.coinsOut : ''],
      ['받은 퀘스트 보상', m.quests + '개', '']
    ];
    var tw = (W - 120 - 24) / 2;
    tiles.forEach(function (t, i) {
      var tx = 60 + (i % 2) * (tw + 24), ty = y + Math.floor(i / 2) * (150 + 20);
      c.fillStyle = 'rgba(0,0,0,0.35)'; rr(c, tx, ty, tw, 150, 22); c.fill(); c.strokeStyle = 'rgba(34,177,76,0.55)'; c.lineWidth = 2; rr(c, tx, ty, tw, 150, 22); c.stroke();
      c.fillStyle = COL.muted; c.font = '500 28px ' + FONT; c.fillText(t[0], tx + 28, ty + 44);
      c.fillStyle = COL.text; var size = fit(c, t[1], tw - 56, function (s) { return '700 ' + s + 'px ' + FONT; }, 46); c.font = '700 ' + size + 'px ' + FONT; c.fillText(t[1], tx + 28, ty + 98);
      if (t[2]) { c.fillStyle = COL.muted; c.font = '500 26px ' + FONT; c.fillText(t[2], tx + 28, ty + 134); }
    });
    c.fillStyle = COL.muted; c.font = '500 30px ' + FONT; c.textAlign = 'center'; c.fillText('taloric.frenchfries777.com', W / 2, H - 50);
  }

  // ---------- 카드 ----------
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fileName(m) { return /*i18n-skip*/'taloric-기록-' + m.today.replace(/-/g, '') + '.png'; }
  function save(canvas, m) {
    if (!canvas || !canvas.toBlob) return;
    canvas.toBlob(function (b) {
      if (!b) return;
      var u = root.URL.createObjectURL(b), a = doc.createElement('a');
      a.href = u; a.download = fileName(m); doc.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { root.URL.revokeObjectURL(u); }, 4000);
    }, 'image/png');
  }
  function attach(node, d) {
    if (!node || !d || !d.m || !doc) return null;
    var card = el('div', 'rc-card'), canvas = el('canvas', 'rc-img');
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', leadOf(d.m, d.days));
    card.appendChild(canvas);
    var row = el('div', 'rc-act'), btn = el('button', 'btn', '이미지 저장'); btn.type = 'button';
    btn.addEventListener('click', function () { save(canvas, d.m); });
    row.appendChild(btn); card.appendChild(row);
    var bubble = node.querySelector(':scope > .bubble');
    if (bubble && bubble.nextSibling) node.insertBefore(card, bubble.nextSibling); else node.appendChild(card);
    var paint = function (img) { try { draw(canvas, d.m, d.days, img || null); } catch (e) { card.remove(); } };
    paint(null);
    try {   // 캐릭터 그림은 같은 사이트 파일이다. 못 읽어도 그림은 나온다
      var im = new root.Image(); im.onload = function () { paint(im); }; im.src = 'assets/character-happy-512.png';
    } catch (e) { /* 무시 */ }
    return card;
  }

  var api = { wants: wants, answer: answer, attach: attach, model: model, period: period, longest: longest, leadOf: leadOf, draw: draw, fileName: fileName, spanLabel: spanLabel };
  root.TaloricRecap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
