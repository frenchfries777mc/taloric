/* 계산 답변 카드 (knowledge Worker 의 /calc). 숫자 질문이면 서버가 표에서 값을 꺼내 코드로 계산한 결과를 준다.
   화면은 결과 문장(lead)을 말풍선에 쓰고, 그 밑에 계산 카드(단계, 근거 표, 출처)를 붙인다. AI 를 거치지 않으니 숫자가 지어지지 않는다.
   서버가 못 계산하면(status: none) 아무 일도 없었던 것처럼 평소 답으로 간다. 설정 스위치는 없다. */
(function (root) {
  'use strict';
  var TIMEOUT = 22000;
  var NUM = /확률|퍼센트|%|몇\s*(?:번|개|마리|판|회|명|레벨|렙|초|분|시간|골드|원|배|칸|턴)|평균|합계|합쳐|합이|다\s*합|총\s*\S{0,10}(?:비용|가격|합|경험치|시간|양|값|골드)|비용|가격|경험치|xp|쿨타임|쿨다운|dps|얼마|계산|기대|전부\s*최대|최대로\s*(?:올|강화)|probab|chance|odds|how\s+(?:many|much|long)|average|total|cost|price|cooldown|expected|\bsum\b|per\s+(?:minute|hour|second)/i;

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
        var card = clean(j.card); return card ? { status: j.status, lead: j.lead.slice(0, 600), card: card } : null;
      }, function () { clearTimeout(timer); return null; });
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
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
    if (c.table || c.source) {
      var sec = el('div', 'cc-sec');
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
