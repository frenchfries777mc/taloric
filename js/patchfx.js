/* 패치가 「나」한테 미치는 영향. "그사이 패치 뭐 바뀌었어?", "내 캐릭터 패치 있어?" 같은 질문이면,
   사이트 게임들의 패치노트(frenchfries777.com/games/…/patchnotes.json)를 읽어 마지막으로 본 날 이후 것만 모으고,
   그중 내가 하는 게임과 내가 쓰는 캐릭터에 닿는 항목에 표시를 붙여 카드로 보여 준다.
   AI 를 부르지 않는다(비용 0): 날짜 비교, 캐릭터 이름 찾기, "8초 → 7초" 같은 숫자 쌍 찾기는 모두 코드가 한다. 패치 글은 읽을 글자로만 쓰고 textContent 로만 그린다.
   내 정보(하는 게임, 쓰는 캐릭터)를 못 얻어도(로그인 전, 연동 전, 내 활동 꺼짐) 패치 카드는 그대로 나오고 표시만 빠진다. */
(function (root) {
  'use strict';
  var BASE = 'https://frenchfries777.com/games/';
  var GAMES = [
    { id: 'stickseum', name: 'Stickseum', re: /stick\s?seum|스틱\s?(시|세)움|스틱/i, file: 'stickseum/patchnotes.json' },
    { id: 'seumarena', name: 'SeumArena', re: /seum\s?arena|(세|스)움\s?아레나/i, file: 'seumarena/patchnotes.json' },
    { id: 'crownenvoy', name: 'Crown Envoy', re: /crown\s?envoy|크라운\s?엔보이/i, file: 'crownenvoy/patchnotes.json' },
    { id: 'beaconfall', name: 'Beaconfall', re: /beacon\s?fall|비콘\s?폴/i, file: 'beaconfall/patchnotes.json' },
    { id: 'isleport', name: 'Isleport', re: /isle\s?port|아일\s?포트/i, file: 'isleport/patchnotes.json' },
    { id: 'vowkeep', name: 'Vowkeep', re: /vow\s?keep|(보|바)우\s?킵/i, file: 'vowkeep/patchnotes.json' },
    { id: 'gatecrash', name: 'Gatecrash', re: /gate\s?crash|게이트\s?크래시/i, file: 'gatecrash/play/patchnotes.json' },
    { id: 'tumblecrown', name: 'Tumble Crown', re: /tumble\s?crown|텀블\s?크라운/i, file: 'prototypes/tumblecrown/patchnotes.json' },
    { id: 'hub', name: '허브', re: /허브|\bhub\b|사이트\s*(패치|업데이트)/i, file: 'patchnotes.json' }
  ];
  var SEEN_KEY = 'taloric.v1.patchSeen', FETCH_MS = 5000, DEFAULT_DAYS = 14, MAX_ENTRIES = 6, MAX_ITEMS = 6, MAX_ALL = 400;

  var doc = root.document;
  function cfg() { return root.TALORIC_CONFIG || {}; }
  function A() { return root.TaloricAuth; }
  function store(k, v) { try { if (v === undefined) return root.localStorage.getItem(k); root.localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 동작한다 */ } return null; }
  function clean(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function kstDay(ms) { return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

  // ---------- 질문 알아보기 (후보만 모은다. 어느 기능으로 갈지는 라우터의 하이쿠가 정한다) ----------
  var WORD = /패치|업데이트|바뀐|바뀌었|바뀐\s*거|변경\s*(사항|점|내역)|너프|버프|밸런스|patch|update|nerf|buff/i;
  var ME = /(내|나한테|나에게|내가|제)\s*(쓰는|하는|캐릭|게임|플레이|주력|판|기록)|그사이|그\s*동안|며칠\s*만|오랜만|마지막\s*(접속|으로\s*본|에\s*본)|이후|지난번|새\s*패치|새로\s*(나온|올라온)|뭐\s*바뀌|뭐가\s*바뀌|영향/i;
  function wants(q) { q = String(q || ''); return q.length > 0 && q.length <= 200 && WORD.test(q) && ME.test(q); }

  // 질문에서 기간: "최근 3일" "2주" "한 달" → 일수. 말이 없으면 null(마지막으로 본 날 이후)
  function period(q) {
    q = String(q || '');
    var m = q.match(/(\d{1,4})\s*(일|주|개월|달)/);
    if (m) { var n = Number(m[1]); return Math.min(365, Math.max(1, m[2] === '일' ? n : m[2] === '주' ? n * 7 : n * 30)); }
    if (/한\s*달|이번\s*달|지난\s*달/.test(q)) return 30;
    if (/일주일|한\s*주|이번\s*주|지난\s*주/.test(q)) return 7;
    return null;
  }
  function namedGames(q) { return GAMES.filter(function (g) { return g.re.test(String(q || '')); }); }

  // ---------- 패치노트 읽기와 고르기 ----------
  function parseNotes(j) {
    var list = j && Array.isArray(j.notes) ? j.notes : Array.isArray(j) ? j : [];
    return list.slice(0, MAX_ALL).filter(function (n) { return n && typeof n === 'object'; }).map(function (n, i) {
      return { i: i, date: /^\d{4}-\d{2}-\d{2}$/.test(String(n.date || '')) ? n.date : '', build: clean(n.build, 30), title: clean(n.title, 120),
        items: (Array.isArray(n.items) ? n.items : []).slice(0, 40).map(function (x) { return clean(x, 200); }).filter(Boolean) };
    }).filter(function (n) { return n.date && (n.title || n.items.length); }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.i - b.i; });
  }
  function fetchNotes(g, signal) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, FETCH_MS) : 0;
    if (signal && ctl) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', function () { ctl.abort(); }); }
    return root.fetch(BASE + g.file, { signal: ctl ? ctl.signal : undefined, cache: 'no-cache' }).then(function (r) {
      clearTimeout(timer); return r.ok ? r.json().then(parseNotes, function () { return []; }) : [];
    }, function () { clearTimeout(timer); return []; });
  }

  // 숫자 쌍 "8초 → 7초", "20% -> 15%", "8에서 7로": 앞뒤 값과 단위. 못 찾으면 null.
  function pair(text) {
    var m = String(text || '').match(/(\d+(?:\.\d+)?)\s*(초|%|배|칸|발|명|골드|코인|점|HP|hp)?\s*(?:→|->|=>|에서)\s*(\d+(?:\.\d+)?)\s*(초|%|배|칸|발|명|골드|코인|점|HP|hp)?/);
    if (!m) return null;
    var a = Number(m[1]), b = Number(m[3]);
    if (!isFinite(a) || !isFinite(b) || a === b) return null;
    return { a: m[1], b: m[3], unit: m[4] || m[2] || '', up: b > a, i: m.index, len: m[0].length };
  }

  // 내 정보: { games: {id: true}|null, chars: {한글이름: 판수} }
  function mineOf(chars, names) {
    var out = {};
    Object.keys(chars || {}).forEach(function (id) { var nm = names && names[id]; if (nm && chars[id] > 0) out[nm] = (out[nm] || 0) + chars[id]; });
    return out;
  }

  // 모은 패치노트(게임별 목록)와 내 정보로 카드 자료를 만든다. 순수 함수(시험용).
  // all: [{ g:{id,name}, notes:[...] }], opt: { since:'YYYY-MM-DD', mine:{games:{...}|null, chars:{이름:판수}} }
  function build(all, opt) {
    var since = opt.since, mine = opt.mine || {}, played = mine.games || null, chars = mine.chars || {}, names = Object.keys(chars);
    var entries = [], other = 0;
    all.forEach(function (x) {
      x.notes.filter(function (n) { return n.date >= since; }).forEach(function (n) {
        var gMine = played ? !!played[x.g.id] : null;
        if (played && !gMine && x.g.id !== 'hub') { other++; return; }
        var items = n.items.slice(0, MAX_ITEMS).map(function (t) {
          var hit = names.filter(function (nm) { return t.indexOf(nm) >= 0; }).sort(function (a, b) { return chars[b] - chars[a]; })[0] || '';
          return { text: t, pair: pair(t), mine: hit ? { name: hit, m: chars[hit] } : null };
        });
        entries.push({ game: x.g.id, gname: x.g.name, date: n.date, build: n.build, title: n.title, items: items, more: Math.max(0, n.items.length - MAX_ITEMS), hit: items.filter(function (i) { return i.mine; }).length, gMine: gMine });
      });
    });
    entries.sort(function (a, b) { return (b.hit > 0) - (a.hit > 0) || (b.date > a.date ? 1 : b.date < a.date ? -1 : 0); });
    var total = entries.length, shown = entries.slice(0, MAX_ENTRIES);
    return { since: since, total: total, entries: shown, hidden: total - shown.length, other: other, hits: entries.reduce(function (a, e) { return a + (e.hit > 0 ? 1 : 0); }, 0), personal: !!(played || names.length) };
  }

  function leadOf(d, days) {
    var span = days ? '최근 ' + days + '일' : d.since.slice(5).replace('-', '/') + ' 이후';
    if (!d.total) return span + ' 새 패치가 없어요.';
    var s = span + ' 패치가 ' + d.total + '건 있어요.';
    if (d.personal) s += d.hits ? ' 내가 쓰는 캐릭터에 닿는 건 ' + d.hits + '건이에요.' : ' 내가 쓰는 캐릭터에 닿는 건 없어요.';
    return s;
  }

  // ---------- 내 정보 얻기(실패해도 카드는 나온다) ----------
  function siteGames(signal) {
    var a = A();
    if (!a || !a.state || !a.state().signedIn || !a.token) return Promise.resolve(null);
    return a.token().then(function (t) {
      if (!t) return null;
      return root.fetch(String(cfg().knowledgeUrl || '').replace(/\/+$/, '') + '/connections/siteread', { method: 'POST', signal: signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ kind: 'today' }) })
        .then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
          var d = j && j.data; if (!d || typeof d !== 'object') return null;
          var g = {}; Object.keys(d.playtime || {}).concat(Object.keys(d.play_days || {})).forEach(function (k) { if (/^[a-z0-9_]{2,24}$/.test(k)) g[k] = true; });
          return Object.keys(g).length ? g : null;
        });
    }).catch(function () { return null; });
  }
  function myChars() {
    var C = root.TaloricCoach;
    return C && C.myChars ? C.myChars().catch(function () { return null; }) : Promise.resolve(null);
  }

  // 돌려주는 값: { lead, extra:{kind:'patch', data} } (카드를 못 만들면 lead 한 줄)
  function answer(q, signal) {
    var named = namedGames(q), days = period(q), today = kstDay(Date.now());
    var seen = String(store(SEEN_KEY) || ''), since;
    if (days) since = addDays(today, -(days - 1));
    else since = /^\d{4}-\d{2}-\d{2}$/.test(seen) ? seen : addDays(today, -(DEFAULT_DAYS - 1));
    var CC = root.TaloricCoachCalc, names = CC && CC.RULES ? CC.RULES.names : {};
    return Promise.all([siteGames(signal), myChars()]).then(function (R) {
      var targets = named.length ? named : GAMES;
      if (!named.length && R[0]) targets = GAMES.filter(function (g) { return R[0][g.id] || g.id === 'hub'; });
      return Promise.all(targets.map(function (g) { return fetchNotes(g, signal).then(function (notes) { return { g: g, notes: notes }; }); })).then(function (all) {
        if (signal && signal.aborted) return null;
        if (!all.some(function (x) { return x.notes.length; })) return { lead: '지금은 패치노트를 읽지 못했어요. 잠시 뒤에 다시 물어봐 주세요.' };
        var mine = { games: named.length ? null : R[0], chars: mineOf(R[1] && R[1].chars, names) };
        var d = build(all, { since: since, mine: mine });
        if (!d.total) {   // 새 패치가 없으면 가장 최근 패치를 대신 보여 준다
          d = build(all, { since: '0000-00-00', mine: mine });
          d.entries = d.entries.slice(0, 2); d.hidden = 0; d.recent = true;
          if (!d.entries.length) return { lead: leadOf({ total: 0, since: since }, days) };
          store(SEEN_KEY, today);
          return { lead: leadOf({ total: 0, since: since }, days) + ' 가장 최근 패치예요.', extra: { kind: 'patch', data: d } };
        }
        store(SEEN_KEY, today);
        return { lead: leadOf(d, days), extra: { kind: 'patch', data: d } };
      });
    });
  }

  // ---------- 카드 ----------
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function build_el(d) {
    var card = el('div', 'pf-card');
    card.setAttribute('role', 'group'); card.setAttribute('aria-label', '패치 영향');
    d.entries.forEach(function (e) {
      var row = el('div', 'pf-row' + (e.hit ? ' me' : ''));
      var head = el('div', 'pf-head');
      head.appendChild(el('span', 'pf-g', e.gname + (e.build ? ' ' + e.build : '')));
      head.appendChild(el('span', 'pf-d', e.date.slice(5).replace('-', '/')));
      row.appendChild(head);
      if (e.title) row.appendChild(el('div', 'pf-t', e.title));
      e.items.forEach(function (it) {
        var li = el('div', 'pf-i' + (it.mine ? ' me' : '')), tx = el('span', 'pf-tx');
        if (it.pair) {   // 바뀐 숫자("8초 → 7초")를 글 안에서 강조한다
          tx.appendChild(doc.createTextNode(it.text.slice(0, it.pair.i)));
          tx.appendChild(el('b', 'pf-z', it.text.slice(it.pair.i, it.pair.i + it.pair.len)));
          tx.appendChild(doc.createTextNode(it.text.slice(it.pair.i + it.pair.len)));
        } else tx.textContent = it.text;
        li.appendChild(tx);
        if (it.mine) li.appendChild(el('span', 'pf-me', '내 ' + it.mine.name + ' · 쓴 ' + it.mine.m + '판'));
        row.appendChild(li);
      });
      if (e.more) row.appendChild(el('div', 'pf-more', '그 밖에 ' + e.more + '건'));
      card.appendChild(row);
    });
    var foot = [];
    if (d.hidden) foot.push('패치 ' + d.hidden + '건 더 있어요');
    if (d.other) foot.push('내가 안 하는 게임 ' + d.other + '건은 뺐어요');
    if (foot.length) card.appendChild(el('div', 'pf-foot', foot.join(' · ')));
    return card;
  }
  function attach(node, d) {
    if (!node || !d || !doc || !d.entries || !d.entries.length) return null;
    var c = build_el(d), bubble = node.querySelector(':scope > .bubble');
    if (bubble && bubble.nextSibling) node.insertBefore(c, bubble.nextSibling); else node.appendChild(c);
    return c;
  }

  var api = { wants: wants, answer: answer, attach: attach, build: build, period: period, pair: pair, parseNotes: parseNotes, namedGames: namedGames, leadOf: leadOf, mineOf: mineOf, GAMES: GAMES, SEEN_KEY: SEEN_KEY };
  root.TaloricPatchFx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
