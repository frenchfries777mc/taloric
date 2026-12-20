/* 계산 답변 카드 (knowledge Worker 의 /calc). 숫자 질문이면 서버가 표에서 값을 꺼내 코드로 계산한 결과를 준다.
   화면은 결과 문장(lead)을 말풍선에 쓰고, 그 밑에 계산 카드(단계, 근거 표, 출처)를 붙인다. AI 를 거치지 않으니 숫자가 지어지지 않는다.
   서버가 못 계산하면(status: none) 아무 일도 없었던 것처럼 평소 답으로 간다. 설정 스위치는 없다. */
(function (root) {
  'use strict';
  var TIMEOUT = 22000;
  var NUM = /확률|퍼센트|%|몇\s*(?:번|개|마리|판|회|명|레벨|렙|초|분|시간|골드|원|배|칸|턴)|평균|합계|합쳐|합이|다\s*합|총\s*\S{0,10}(?:비용|가격|합|경험치|시간|양|값|골드)|비용|가격|경험치|xp|쿨타임|쿨다운|dps|얼마|계산|기대|전부\s*최대|최대로\s*(?:올|강화)|probab|chance|odds|how\s+(?:many|much|long)|average|total|cost|price|cooldown|expected|\bsum\b|per\s+(?:minute|hour|second)|곱하기|곱하면|곱셈|더하기|더하면|빼기|빼면|나누기|나누면|\d\s*[×÷*^+]\s*\d|\d\s*x\s*\d|\d\s[-/]\s\d|한\s*번\s*(?:이라도|이상)|적어도\s*한|at\s*least\s*once/i;

  function cfg() { return root.TALORIC_CONFIG || {}; }
  function base() { return String(cfg().knowledgeUrl || '').replace(/\/+$/, ''); }
  function enabled() { var c = cfg().calc; return !!base() && !(c && c.enabled === false); }
  function wanted(q) { q = String(q || ''); return q.length > 0 && q.length <= 300 && NUM.test(q); }

  var s = function (v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').slice(0, n) : ''; };
  // 서버 응답(또는 저장된 대화)에서 읽을 수 있는 것만 남긴다. 글자 길이와 개수 제한, 주소는 이 사이트만.
  function clean(c) {
    if (!c || typeof c !== 'object') return null;
    var out = { chip: s(c.chip, 30), title: s(c.title, 100), steps: [] };
    (Array.isArray(c.steps) ? c.steps.slice(0, 12) : []).forEach(function (x) {
      if (!x || typeof x !== 'object') return;
      var o = { f: s(x.f, 200), r: s(x.r, 60) }; if (!o.f && !o.r) return;
      if (x.note) o.note = s(x.note, 240); if (x.warn) o.warn = 1; out.steps.push(o);
    });
    if (!out.chip || !out.steps.length) return null;
    var t = c.table;
    if (t && typeof t === 'object' && Array.isArray(t.cols) && Array.isArray(t.rows)) {
      out.table = { cols: t.cols.slice(0, 5).map(function (x) { return s(x, 40); }), rows: [], more: Math.max(0, Math.min(999, Number(t.more) || 0)) };
      t.rows.slice(0, 12).forEach(function (r) { if (r && Array.isArray(r.c)) out.table.rows.push({ c: r.c.slice(0, 5).map(function (x) { return s(String(x), 60); }), use: r.use ? 1 : 0 }); });
      if (t.miss) out.table.miss = s(t.miss, 120);
      if (t.check) out.table.check = 1;
      if (t.foot && typeof t.foot === 'object') out.table.foot = { label: s(t.foot.label, 30), v: s(String(t.foot.v), 20), ok: t.foot.ok ? 1 : 0 };
    }
    var ch = c.chart;   // 내 파일 계산 카드의 그림(막대·선·원). 값은 코드가 계산해서 넣은 숫자
    if (ch && typeof ch === 'object' && /^(bar|line|pie)$/.test(ch.kind) && Array.isArray(ch.pts)) {
      var pts = [];
      ch.pts.slice(0, 24).forEach(function (q) { var x = q && typeof q.x === 'number' ? q.x : NaN; if (isFinite(x) && Math.abs(x) < 1e15) pts.push({ l: s(q.l, 40), v: s(String(q.v == null ? '' : q.v), 24), x: x }); });
      if (pts.length >= 2 && (ch.kind !== 'pie' || (pts.length <= 6 && pts.every(function (q) { return q.x > 0; })))) out.chart = { kind: ch.kind, pts: pts, hi: Number.isInteger(ch.hi) && ch.hi >= 0 && ch.hi < pts.length ? ch.hi : -1 };
    }
    var sr = c.source;
    if (sr && typeof sr === 'object') {
      out.source = { title: s(sr.title, 120), url: /^https:\/\/(www\.)?frenchfries777\.com\//.test(String(sr.url || '')) ? String(sr.url).slice(0, 300) : '' };
      if (sr.code) out.source.code = s(sr.code, 60);
    }
    if (c.est) out.est = s(c.est, 12);
    if (c.priv) out.priv = 1;   // 내 파일로 계산한 카드(js/csvcalc.js): 내 표의 행이 들어 있어 대화에 저장하지 않는다
    return out;
  }

  // 서버에 묻는다. 계산이 안 되면 null(던지지 않는다).
  // 서버 AI 가 모두 실패하면 서버가 { status:'plan', prompt } 를 주고, 화면이 Haiku 에게 계획만 받아 plan 으로 다시 보낸다(계산은 서버, 숫자는 Haiku 가 만들지 않음).
  // 돌려주는 값: 카드 { status, lead, card } | { needPlan: 프롬프트 } | null
  function ask(q, signal, plan) {
    var u = base();
    if (!u || !wanted(q)) return Promise.resolve(null);
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    if (signal) signal.addEventListener('abort', function () { ctl.abort(); });
    return fetch(u + '/calc', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify(plan ? { q: String(q).trim().slice(0, 300), plan: String(plan).slice(0, 4000) } : { q: String(q).trim().slice(0, 300) }) })
      .then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); })
      .then(function (j) {
        clearTimeout(timer);
        if (j && j.status === 'plan' && !plan && typeof j.prompt === 'string' && j.prompt) return { needPlan: j.prompt.slice(0, 12000) };
        if (!j || (j.status !== 'ok' && j.status !== 'partial') || typeof j.lead !== 'string' || !j.lead.trim()) return null;
        var card = clean(j.card), pure = typeof j.pure === 'string' && /^-?\d+(?:\.\d+)?$/.test(j.pure) ? j.pure : ''; return card ? { status: j.status, lead: j.lead.slice(0, 600), card: card, pure: pure } : null;
      }, function () { clearTimeout(timer); return null; });
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // ───────── 그림 (막대·선·원). 라이브러리 없이 SVG. 길이·각도는 모두 카드에 든 숫자에서만 나온다 ─────────
  var NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, text) { var e = document.createElementNS(NS, tag); if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, String(attrs[k])); }); if (text != null) e.textContent = text; return e; }
  var tw = function (t) { var w = 0; for (var i = 0; i < t.length; i++) w += t.charCodeAt(i) > 0x2e80 ? 12 : 6.6; return w; };   // 12px 글자의 대략 너비
  function fit(t, w) { if (tw(t) <= w) return t; while (t.length > 1 && tw(t + '…') > w) t = t.slice(0, -1); return t + '…'; }
  var round1 = function (v) { return Math.round(v * 10) / 10; };
  function chartW() { var iw = root.innerWidth || 600; return Math.max(240, Math.min(560, iw - 76)); }
  function barChart(ch, W) {
    var pts = ch.pts, n = pts.length, rowH = 26, Lw = 0, Vw = 0, lo = 0, hi = 0;
    pts.forEach(function (p) { Lw = Math.max(Lw, tw(p.l)); Vw = Math.max(Vw, tw(p.v)); lo = Math.min(lo, p.x); hi = Math.max(hi, p.x); });
    Lw = Math.min(Math.ceil(Lw) + 4, Math.round(W * 0.36)); Vw = Math.ceil(Vw) + 6;
    var x0b = Lw + 8, bw = Math.max(40, W - x0b - Vw - 4), range = (hi - lo) || 1, zero = x0b + (-lo / range) * bw;
    var svg = sv('svg', { 'class': 'ch ch-bar', viewBox: '0 0 ' + W + ' ' + (n * rowH + 2), width: W, height: n * rowH + 2, 'aria-hidden': 'true' });
    pts.forEach(function (p, i) {
      var y = 1 + i * rowH, w = Math.abs(p.x) / range * bw; if (p.x !== 0 && w < 2) w = 2;
      var g = sv('g'); g.appendChild(sv('title', null, p.l + ' ' + p.v));
      g.appendChild(sv('text', { 'class': 'ch-l', x: Lw, y: y + rowH / 2, 'text-anchor': 'end', 'dominant-baseline': 'central' }, fit(p.l, Lw)));
      var bx = p.x < 0 ? zero - w : zero;
      g.appendChild(sv('rect', { 'class': 'ch-b' + (i === ch.hi ? ' hi' : ''), x: round1(bx), y: y + 4, width: round1(w), height: rowH - 8, rx: 3 }));
      var onLeft = p.x < 0 && bx - 6 - tw(p.v) > Lw + 6;
      g.appendChild(sv('text', { 'class': 'ch-v', x: round1(onLeft ? bx - 6 : (p.x < 0 ? zero + 6 : bx + w + 6)), y: y + rowH / 2, 'text-anchor': onLeft ? 'end' : 'start', 'dominant-baseline': 'central' }, p.v));
      svg.appendChild(g);
    });
    if (lo < 0) svg.appendChild(sv('line', { 'class': 'ch-ax', x1: round1(zero), x2: round1(zero), y1: 0, y2: n * rowH + 2 }));
    return svg;
  }
  function lineChart(ch, W) {
    var pts = ch.pts, n = pts.length, H = 172, padX = 30, padT = 24, padB = 38, lo = Infinity, hi = -Infinity, imax = 0, imin = 0;
    pts.forEach(function (p, i) { if (p.x > hi) { hi = p.x; imax = i; } if (p.x < lo) { lo = p.x; imin = i; } });
    var yl = lo >= 0 ? 0 : lo, yh = hi <= 0 ? 0 : hi, range = (yh - yl) || 1;
    var X = function (i) { return padX + (W - 2 * padX) * i / (n - 1); }, Y = function (v) { return padT + (H - padT - padB) * (1 - (v - yl) / range); };
    var svg = sv('svg', { 'class': 'ch ch-line', viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true' });
    svg.appendChild(sv('line', { 'class': 'ch-ax', x1: 8, x2: W - 8, y1: round1(Y(yl)), y2: round1(Y(yl)) }));
    if (yl < 0 && yh >= 0) svg.appendChild(sv('line', { 'class': 'ch-ax dash', x1: 8, x2: W - 8, y1: round1(Y(0)), y2: round1(Y(0)) }));
    svg.appendChild(sv('polyline', { 'class': 'ch-ln', points: pts.map(function (p, i) { return round1(X(i)) + ',' + round1(Y(p.x)); }).join(' ') }));
    var lastLab = -1e9, showLab = {};   // 가로 이름: 처음과 끝은 꼭, 사이는 64px 이상 떨어진 것만
    pts.forEach(function (p, i) { if (i === 0 || (X(i) - lastLab >= 64 && (X(n - 1) - X(i) >= 64 || i === n - 1))) { showLab[i] = 1; lastLab = X(i); } });
    showLab[n - 1] = 1; if (n > 2 && X(n - 1) - lastLab < 64) { for (var q = n - 2; q > 0; q--) if (showLab[q] && X(n - 1) - X(q) < 64) delete showLab[q]; }
    pts.forEach(function (p, i) {
      var x = X(i), y = Y(p.x), valley = i > 0 && i < n - 1 && p.x < pts[i - 1].x && p.x < pts[i + 1].x, endLow = (i === 0 && p.x < pts[1].x) || (i === n - 1 && p.x < pts[n - 2].x);
      var showV = n <= 8 || i === imax || i === imin || i === n - 1, below = valley || endLow;
      var g = sv('g'); g.appendChild(sv('title', null, p.l + ' ' + p.v));
      g.appendChild(sv('circle', { 'class': 'ch-dot' + (i === ch.hi ? ' hi' : ''), cx: round1(x), cy: round1(y), r: 3.5 }));
      if (showV) g.appendChild(sv('text', { 'class': 'ch-v', x: round1(x + (i === 0 ? -2 : i === n - 1 ? 2 : 0)), y: round1(below ? y + 17 : y - 9), 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, p.v));
      if (showLab[i]) g.appendChild(sv('text', { 'class': 'ch-l', x: round1(x), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, fit(p.l, 70)));
      svg.appendChild(g);
    });
    return svg;
  }
  function pieChart(ch) {
    var pts = ch.pts, tot = 0; pts.forEach(function (p) { tot += p.x; });
    var wrap = el('div', 'ch ch-pie'), S = 132, R = 62, r = 38, c = S / 2, a = -Math.PI / 2;
    var svg = sv('svg', { viewBox: '0 0 ' + S + ' ' + S, width: S, height: S, 'aria-hidden': 'true' });
    var legend = el('ul', 'ch-lg');
    pts.forEach(function (p, i) {
      var da = p.x / tot * Math.PI * 2, b = a + da, big = da > Math.PI ? 1 : 0;
      var pc = round1(p.x / tot * 100), pt = function (rad, ang) { return round1(c + rad * Math.cos(ang)) + ' ' + round1(c + rad * Math.sin(ang)); };
      var d = 'M' + pt(R, a) + 'A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + pt(R, b - 0.0001) + 'L' + pt(r, b - 0.0001) + 'A' + r + ' ' + r + ' 0 ' + big + ' 0 ' + pt(r, a) + 'Z';
      var sl = sv('path', { 'class': 'ch-s ch-c' + i, d: d }); sl.appendChild(sv('title', null, p.l + ' ' + p.v + ' · ' + pc + '%')); svg.appendChild(sl);
      var li = el('li'); li.appendChild(el('i', 'ch-sw ch-c' + i)); li.appendChild(el('span', 'ch-ln1', p.l)); li.appendChild(el('b', '', p.v)); li.appendChild(el('em', '', pc + '%')); legend.appendChild(li);
      a = b;
    });
    wrap.appendChild(svg); wrap.appendChild(legend); return wrap;
  }
  // 카드의 chart → 그림 칸. 글은 textContent 로만 넣는다. 화면 읽기 프로그램에는 값 목록을 글로 준다.
  function chartEl(ch, ko) {
    var box = el('div', 'cc-chart'), W = chartW(), kn = ch.kind === 'pie' ? (ko ? /*i18n-skip*/ '원 그래프' : 'Pie chart') : ch.kind === 'line' ? (ko ? /*i18n-skip*/ '선 그래프' : 'Line chart') : (ko ? /*i18n-skip*/ '막대 그래프' : 'Bar chart');
    box.setAttribute('role', 'img'); box.setAttribute('aria-label', kn + ': ' + ch.pts.map(function (p) { return p.l + ' ' + p.v; }).join(', ').slice(0, 400));
    box.appendChild(ch.kind === 'pie' ? pieChart(ch) : ch.kind === 'line' ? lineChart(ch, W) : barChart(ch, W));
    return box;
  }

  // 카드 그리기(글은 모두 textContent 로만 넣는다)
  function build(card) {
    var c = clean(card); if (!c) return null;
    var ko = /[가-힣]/.test(c.chip), partial = c.chip.indexOf('일부') >= 0 || /Partly/i.test(c.chip);
    var root_ = el('div', 'calc-card'); root_.setAttribute('role', 'group'); root_.setAttribute('aria-label', c.chip);
    var head = el('div', 'cc-head'), chip = el('span', 'cc-chip' + (partial ? ' unk' : ''), '∑ ' + c.chip);
    head.appendChild(chip); head.appendChild(el('span', 'cc-title', c.title));
    if (c.est) head.appendChild(el('span', 'cc-tag', c.est));
    root_.appendChild(head);
    var steps = el('div', 'cc-steps');
    c.steps.forEach(function (x, i) {
      var row = el('div', 'cc-st' + (x.warn ? ' warn' : '')), f = el('span', 'cc-f', x.f);
      if (x.note) f.appendChild(el('small', '', x.note));
      row.appendChild(el('span', 'cc-n', String(i + 1))); row.appendChild(f); row.appendChild(el('span', 'cc-r', x.r)); steps.appendChild(row);
    });
    root_.appendChild(steps);
    if (c.chart || c.table || c.source) {
      var sec = el('div', 'cc-sec');
      if (c.chart) sec.appendChild(chartEl(c.chart, ko));
      if (c.table) {
        sec.appendChild(el('h4', '', ko ? '근거' : 'Source'));
        var wrap = el('div', 'cc-tw'), tb = el('table'), thead = el('thead'), tr = el('tr');
        c.table.cols.forEach(function (h, i) { tr.appendChild(el('th', i ? 'num' : '', h)); }); thead.appendChild(tr); tb.appendChild(thead);
        var body = el('tbody');
        c.table.rows.forEach(function (r) { var t2 = el('tr', r.use ? 'use' : ''); r.c.forEach(function (v, i) { t2.appendChild(el('td', i && /^[₩$-]?[\d.,%\s/×-]+[가-힣A-Za-z%]{0,3}$/.test(v) ? 'num' : '', v)); }); body.appendChild(t2); });
        if (c.table.miss) { var m = el('tr', 'miss'), td = el('td', '', c.table.miss); td.colSpan = c.table.cols.length || 1; m.appendChild(td); body.appendChild(m); }
        if (c.table.more) { var mr = el('tr', 'more'), md = el('td', '', '… +' + c.table.more); md.colSpan = c.table.cols.length || 1; mr.appendChild(md); body.appendChild(mr); }
        tb.appendChild(body);
        if (c.table.foot) { var tf = el('tfoot'), ft = el('tr'), fl = el('td', '', c.table.foot.label); fl.colSpan = Math.max(1, c.table.cols.length - 1); var fv = el('td', 'num'); fv.appendChild(el('span', c.table.foot.ok ? 'ok' : '', c.table.foot.v + (c.table.foot.ok ? ' ✓' : ''))); ft.appendChild(fl); ft.appendChild(fv); tf.appendChild(ft); tb.appendChild(tf); }
        if (c.table.check) { var tf2 = tb.querySelector('tfoot') || tb.appendChild(el('tfoot')), cr = el('tr'), cd = el('td', '', ko ? '자료에 적힌 계산값과 같음 ✓' : 'Matches the value written in the notes ✓'); cd.colSpan = c.table.cols.length || 1; cr.appendChild(cd); tf2.appendChild(cr); }
        wrap.appendChild(tb); sec.appendChild(wrap);
      }
      if (c.source && c.source.title) {
        var src = el('div', 'cc-src');
        if (c.source.url) { var a = el('a', '', c.source.title + ' ↗'); a.href = root.TaloricHost ? root.TaloricHost.map(c.source.url) : c.source.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; src.appendChild(a); } else src.appendChild(el('span', '', c.source.title));
        if (c.source.code) src.appendChild(el('code', '', c.source.code));
        sec.appendChild(src);
      }
      root_.appendChild(sec);
    }
    return root_;
  }
  // 말풍선(node) 아래에 카드를 붙인다(이미 있으면 다시 붙이지 않는다)
  function attach(node, card) {
    if (!node || node.querySelector(':scope > .calc-card')) return null;
    var e = build(card); if (!e) return null;
    var bubble = node.querySelector(':scope > .bubble'); if (bubble && bubble.nextSibling) node.insertBefore(e, bubble.nextSibling); else node.appendChild(e);
    return e;
  }
  var api = { enabled: enabled, wanted: wanted, ask: ask, clean: clean, build: build, attach: attach };
  root.TaloricCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
