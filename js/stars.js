/* 내 별자리 (TaloricStars): 답 아래 👍/👎 옆의 별 단추. 누르면 그 질문의 주제가 별 하나로 저장되고(비슷한 주제는 같은 별이 되어 횟수만 는다),
   답 아래에 작은 별자리 카드가 붙는다. 카드의 지도를 누르면 내 별 전체가 창으로 열린다(탭은 따로 없다).
   주제 이름과 묶음은 브라우저의 Haiku 가 한 번 뽑는다(JSON). 별 위치는 저장하지 않고 묶음과 만든 순서로 계산한다(layout, 같은 별은 늘 같은 자리).
   서버(taloric-knowledge Worker 의 /stars)가 저장한다: 주제 이름, 묶음, 횟수, 마지막 시각, 질문 한 줄 3개(연락처·번호·비밀 값은 서버가 뺀다). 본인만 읽는다.
   화면에 넣는 글은 전부 textContent 로만 넣는다. 순수 함수(parseTopic, topicPrompt, layout, ago, edgesOf)는 Node 에서도 돈다(test/stars.test.js). */
(function (root) {
  'use strict';
  var GROUPS = ['게임', '코딩', '음악', '역사', '과학', '수학', '언어', '생활', '기타'], TIMEOUT = 10000;
  // 묶음마다 정해진 자리(가로세로 비율). 별이 늘어도 묶음은 제자리에 있다.
  var SLOTS_WIDE = [[.2, .32], [.64, .26], [.5, .5], [.25, .78], [.76, .7], [.1, .6], [.88, .4], [.45, .14], [.6, .88]];
  var SLOTS_TALL = [[.3, .2], [.7, .38], [.3, .55], [.68, .68], [.35, .85], [.75, .15], [.2, .4], [.8, .9], [.5, .05]];

  function cfgUrl() { var c = root.TALORIC_CONFIG || {}; return String(c.knowledgeUrl || '').replace(/\/+$/, ''); }
  function signedIn() { return !!(root.TaloricAuth && root.TaloricAuth.state && root.TaloricAuth.state().signedIn); }
  function available() { return !!cfgUrl() && signedIn(); }
  function doc() { return root.document; }
  function el(tag, cls, text) { var e = doc().createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) { var e = doc().createElementNS(NS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }

  // ---- 순수 함수 ----
  function clip(s, n) { return Array.from(String(s == null ? '' : s).replace(/\s+/g, ' ').trim()).slice(0, n).join(''); }
  // Haiku 에게 주제 이름과 묶음을 묻는 글
  function topicPrompt(question, answer) {
    var p = '아래 질문의 주제를 별자리의 별 이름으로 정해 주세요. 한 줄 JSON 만 쓰세요.\n' +
      '{"topic":"2~14자 명사구","group":"' + GROUPS.join('|') + ' 중 하나"}\n' +
      '주제는 질문 문장이 아니라 이름이에요(예: 마인크래프트 레드스톤, 파이썬 반복문, 임진왜란). 같은 주제는 늘 같은 이름으로 쓰세요.\n\n' +
      '질문: ' + clip(question, 200);
    if (answer) p += '\n답의 앞부분: ' + clip(answer, 160);
    var G = root.TaloricGuard;
    return G && G.wrap ? G.wrap(p) : p;
  }
  // Haiku 의 답에서 {topic, group} 을 꺼낸다. 모양이 이상하면 null.
  function parseTopic(text) {
    var m = /\{[^{}]*\}/.exec(String(text == null ? '' : text));
    if (!m) return null;
    var j; try { j = JSON.parse(m[0]); } catch (e) { return null; }
    if (!j || typeof j.topic !== 'string') return null;
    var topic = clip(j.topic.replace(/[<>"'`\\]+/g, ' '), 14);
    if (!topic) return null;
    return { topic: topic, group: GROUPS.indexOf(j.group) >= 0 ? j.group : '기타' };
  }
  function sizeOf(count) { return Math.round(12 + Math.min(Math.max(count || 1, 1), 9) * 1.9) | 1; }
  function hash(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000003; return h; }
  // 별 자리 계산: 묶음의 자리(고정) + 묶음 안에서는 만든 순서대로 나선으로 퍼진다. 반환: { pos: {id:[x,y]}, groups: [{name,x,y}] }
  function layout(stars, W, H) {
    var tall = W < H * .8, slots = tall ? SLOTS_TALL : SLOTS_WIDE;
    var u = tall ? W * .15 : Math.min(W * .12, H * .17), pad = 18;
    var by = {};
    (stars || []).forEach(function (s) { var g = GROUPS.indexOf(s.group) >= 0 ? s.group : '기타'; (by[g] = by[g] || []).push(s); });
    var pos = {}, groups = [];
    GROUPS.forEach(function (g, gi) {
      var list = by[g]; if (!list) return;
      list = list.slice().sort(function (a, b) { return String(a.created || '').localeCompare(String(b.created || '')) || (a.id < b.id ? -1 : 1); });
      var c = slots[gi], cx = c[0] * W, cy = c[1] * H, seed = gi * 1.7, top = Infinity, sx = 0;
      list.forEach(function (s, i) {
        var x = cx, y = cy;
        if (i > 0) { var a = i * 2.399 + seed, r = u * (1.1 + 0.6 * Math.sqrt(i - 1)); x = cx + Math.cos(a) * r; y = cy + Math.sin(a) * r * .85; }
        x = Math.max(pad, Math.min(W - pad, x)); y = Math.max(pad + 40, Math.min(H - pad - 14, y));
        pos[s.id] = [Math.round(x), Math.round(y)]; sx += x; if (y < top) top = y;
      });
      groups.push({ name: g, x: Math.round(sx / list.length), y: Math.round(Math.max(pad + 24, top - 32)) });
    });
    return { pos: pos, groups: groups };
  }
  function ago(iso, now) {
    var t = Date.parse(iso); if (!isFinite(t)) return '';
    var d = Math.floor(((now == null ? Date.now() : now) - t) / 86400000);
    if (d <= 0) return '오늘'; if (d === 1) return '어제'; if (d < 7) return d + '일 전';
    if (d < 30) return Math.floor(d / 7) + '주 전'; return Math.floor(d / 30) + '달 전';
  }
  // 서버가 준 별 하나를 다시 거른다
  function cleanStar(o) {
    if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(o.id) || typeof o.topic !== 'string') return null;
    return { id: o.id, topic: clip(o.topic, 40), group: GROUPS.indexOf(o.group) >= 0 ? o.group : '기타', count: Math.max(1, Math.min(9999, Number(o.count) || 1)),
      questions: (Array.isArray(o.questions) ? o.questions : []).filter(function (q) { return typeof q === 'string'; }).slice(0, 3).map(function (q) { return clip(q, 80); }),
      last: typeof o.last === 'string' ? o.last : '', created: typeof o.created === 'string' ? o.created : '' };
  }
  function edgesOf(list, stars) {
    var ids = {}; (stars || []).forEach(function (s) { ids[s.id] = 1; });
    return (Array.isArray(list) ? list : []).filter(function (e) { return Array.isArray(e) && ids[e[0]] && ids[e[1]]; }).map(function (e) { return [e[0], e[1]]; });
  }

  // ---- 서버 ----
  function api(method, path, body) {
    var A = root.TaloricAuth, base = cfgUrl();
    if (!base || !A || !A.token) return Promise.reject(Object.assign(new Error('별자리 서버가 꺼져 있어요.'), { code: 'off' }));
    return A.token().then(function (t) {
      if (!t) throw Object.assign(new Error('로그인하면 쓸 수 있어요.'), { code: 'auth' });
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
      return fetch(base + path, { method: method, signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: body === undefined ? undefined : JSON.stringify(body) })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (j) {
            if (!res.ok) throw Object.assign(new Error(typeof j.message === 'string' && j.message ? j.message : res.status === 404 || res.status === 502 || res.status === 503 ? '별자리를 아직 쓸 수 없어요.' : '별을 달지 못했어요.'), { code: j.error || 'http' });
            return j;
          });
        }, function () { throw Object.assign(new Error('서버에 연결하지 못했어요.'), { code: 'net' }); })
        .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
    });
  }
  function pickTopic(question, answer) {
    var fallback = { topic: clip(question, 14), group: '기타' };
    var A = root.TaloricAgent;
    if (!A || !A.complete) return Promise.resolve(fallback);
    return A.complete(topicPrompt(question, answer)).then(function (text) { return parseTopic(text) || fallback; }, function () { return fallback; });
  }

  // ---- 그림 ----
  function starIcon() {
    var s = svg('svg', { viewBox: '0 0 7 7', 'class': 'cs-ico', 'aria-hidden': 'true', focusable: 'false' });
    s.appendChild(svg('rect', { x: 3, y: 0, width: 1, height: 7 })); s.appendChild(svg('rect', { x: 0, y: 3, width: 7, height: 1 })); s.appendChild(svg('rect', { x: 2, y: 2, width: 3, height: 3 }));
    return s;
  }
  function starDot(x, y, size, cls) {
    var d = el('span', 'cs-st ' + (cls || '')); d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.width = d.style.height = size + 'px'; d.appendChild(starIcon()); return d;
  }
  function lines(pts, pairs, hi) {
    var s = svg('svg', { 'class': 'cs-ed', 'aria-hidden': 'true' });
    pairs.forEach(function (p) {
      var a = pts[p[0]], b = pts[p[1]]; if (!a || !b) return;
      s.appendChild(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], 'class': p[0] === hi || p[1] === hi ? 'on' : '' }));
    });
    return s;
  }

  // 답 아래 작은 별자리: 방금 단 별과 가까운 별들
  var MINI_AT = [[122, 28], [138, 70], [98, 90], [30, 84]];
  function miniMap(res) {
    var m = el('button', 'cs-map'); m.type = 'button'; m.setAttribute('aria-label', '내 별자리 크게 보기');
    var me = res.star.id, pts = {}, pairs = [];
    pts[me] = [64, 52];
    var list = (res.near || []).slice(0, 4);
    list.forEach(function (n, i) { pts[n.id] = MINI_AT[i]; if (n.score == null || n.score >= .45) pairs.push([me, n.id]); });
    m.appendChild(lines(pts, pairs, me));
    list.forEach(function (n) { m.appendChild(starDot(pts[n.id][0], pts[n.id][1], Math.max(10, Math.round(sizeOf(n.count) * .8)), n.count < 4 ? 'old' : '')); });
    m.appendChild(starDot(64, 52, Math.round(sizeOf(res.star.count) * 1.15), 'hi new'));
    return m;
  }
  function miniCard(res, onClose) {
    var c = el('div', 'cs-mini'), tx = el('div', 'cs-tx'), x = el('button', 'cs-x', '×');
    var map = miniMap(res);
    map.onclick = function () { openSky({ focus: res.star.id }); };
    tx.appendChild(el('b', '', res.star.topic));
    tx.appendChild(el('span', '', '질문 ' + res.star.count + '번 · ' + res.star.group));
    x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.onclick = onClose;
    c.appendChild(map); c.appendChild(tx); c.appendChild(x);
    return c;
  }

  // ---- 단추 ----
  // 👍/👎 줄(box)에 별 단추를 붙인다. msg.st 에 별 번호가 남아 있으면 눌린 채로 보인다(다시 누르면 되돌린다).
  function attach(box, msg, ctx) {
    if (!available() || !box || !msg || box.querySelector('.fb-btn.star')) return null;
    ctx = ctx || {};
    var btn = el('button', 'fb-btn star'), note = box.querySelector('.fb-note'), card = null, busy = false;
    btn.type = 'button'; btn.title = '내 별자리에 달기'; btn.setAttribute('aria-label', '내 별자리에 달기'); btn.appendChild(starIcon());
    function say(t) { if (note) note.textContent = t || ''; }
    function paint() { var on = !!msg.st; btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on)); }
    function drop() { if (card && card.parentNode) card.parentNode.removeChild(card); card = null; }
    function add() {
      var q = ctx.question ? clip(ctx.question(msg), 300) : '';
      if (!q) { say('질문을 찾지 못했어요'); return; }
      busy = true; btn.disabled = true; say('별 다는 중…');
      pickTopic(q, msg.text).then(function (t) { return api('POST', '/stars', { topic: t.topic, group: t.group, question: q }); }).then(function (r) {
        var star = cleanStar(r && r.star); if (!star) throw new Error('별을 달지 못했어요.');
        msg.st = star.id; if (ctx.save) ctx.save();
        busy = false; btn.disabled = false; paint(); say('별을 달았어요');
        drop(); card = miniCard({ star: star, near: (r.near || []).map(cleanStar2) }, drop);
        if (box.parentNode) box.parentNode.insertBefore(card, box.nextSibling);
      }, function (e) { busy = false; btn.disabled = false; paint(); say((e && e.message) || '별을 달지 못했어요.'); });
    }
    function undo() {
      busy = true; btn.disabled = true; say('되돌리는 중…');
      api('POST', '/stars/' + msg.st + '/undo').then(function () { msg.st = null; if (ctx.save) ctx.save(); busy = false; btn.disabled = false; drop(); paint(); say('별을 뺐어요'); },
        function (e) { busy = false; btn.disabled = false; say((e && e.message) || '되돌리지 못했어요.'); });
    }
    function cleanStar2(n) { var s = cleanStar({ id: n && n.id, topic: n && n.topic, group: n && n.group, count: n && n.count }); if (s) s.score = typeof n.score === 'number' ? n.score : null; return s; }
    btn.onclick = function () { if (busy) return; if (msg.st) undo(); else add(); };
    paint();
    box.insertBefore(btn, note || null);
    return btn;
  }

  // ---- 큰 별자리 창 ----
  var win = null;
  function closeSky() { if (win && win.scrim.parentNode) win.scrim.parentNode.removeChild(win.scrim); if (win && win.back && win.back.focus) win.back.focus(); win = null; doc().removeEventListener('keydown', onKey, true); }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); closeSky(); } }
  function ask(topic) {
    var ta = doc().getElementById('input'); if (!ta) return;
    ta.value = topic + ' 에 대해 더 알려줘'; ta.dispatchEvent(new root.Event('input', { bubbles: true })); closeSky(); ta.focus();
  }
  function openSky(opt) {
    if (win || !available()) return;
    opt = opt || {};
    var scrim = el('div', 'cs-scrim'), box = el('div', 'cs-win'), head = el('h1', '', '내 별자리'), sum = el('span', '', ''), x = el('button', 'cs-x', '×'), sky = el('div', 'cs-sky'), card = el('aside', 'cs-card');
    x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.onclick = closeSky;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '내 별자리');
    head.appendChild(sum); box.appendChild(head); box.appendChild(x); box.appendChild(sky); box.appendChild(card); scrim.appendChild(box);
    scrim.onclick = function (e) { if (e.target === scrim) closeSky(); };
    card.hidden = true;
    doc().body.appendChild(scrim);
    win = { scrim: scrim, back: doc().activeElement };
    doc().addEventListener('keydown', onKey, true); x.focus();
    var stars = [], edges = [], sel = opt.focus || null;
    function draw() {
      sky.textContent = '';
      var open = !!sel && stars.some(function (s) { return s.id === sel; }), FW = sky.clientWidth || 800, FH = sky.clientHeight || 520, phone = FW < 560;
      var W = open && !phone ? FW - 360 : FW, H = open && phone ? FH - 300 : FH;
      var L = layout(stars, W, H), pairs = edgesOf(edges, stars);
      sky.appendChild(lines(L.pos, pairs, sel));
      L.groups.forEach(function (g) { var n = el('div', 'cs-cn', g.name); n.style.left = g.x + 'px'; n.style.top = g.y + 'px'; sky.appendChild(n); });
      stars.forEach(function (s) {
        var p = L.pos[s.id]; if (!p) return;
        var b = el('button', 'cs-star' + (s.count >= 3 ? ' lab' : '') + (s.count < 4 ? ' old' : '') + (s.id === sel ? ' sel' : ''));
        b.type = 'button'; b.style.left = p[0] + 'px'; b.style.top = p[1] + 'px'; b.style.width = b.style.height = sizeOf(s.count) + 'px';
        b.setAttribute('aria-label', s.topic + ', 질문 ' + s.count + '번'); b.appendChild(starIcon()); b.appendChild(el('span', 'cs-lb', s.topic));
        b.onclick = function () { sel = s.id; draw(); };
        sky.appendChild(b);
      });
      var groupsUsed = L.groups.length;
      sum.textContent = stars.length ? '별 ' + stars.length + '개 · 별자리 ' + groupsUsed + '개' : '';
      card.hidden = !open;
      if (open) fill(stars.filter(function (s) { return s.id === sel; })[0]);
    }
    function fill(s) {
      card.textContent = '';
      var cx = el('button', 'cs-x', '×'), del = el('button', 'cs-del', ''), ul = el('ul', ''), go = el('button', 'btn pri', '이 주제로 묻기');
      cx.type = 'button'; cx.setAttribute('aria-label', '닫기'); cx.onclick = function () { sel = null; draw(); };
      del.type = 'button'; del.setAttribute('aria-label', '이 별 지우기'); del.title = '이 별 지우기';
      del.appendChild(trashIcon());
      var armed = false;
      del.onclick = function () {
        if (!armed) { armed = true; del.classList.add('confirm'); del.textContent = '지울까요?'; return; }
        api('DELETE', '/stars/' + s.id).then(function () { stars = stars.filter(function (y) { return y.id !== s.id; }); sel = null; draw(); }, function () { armed = false; del.classList.remove('confirm'); del.textContent = ''; del.appendChild(trashIcon()); });
      };
      s.questions.forEach(function (q) { ul.appendChild(el('li', '', q)); });
      go.type = 'button'; go.onclick = function () { ask(s.topic); };
      card.appendChild(el('h2', '', s.topic)); card.appendChild(el('p', 'cs-meta', '질문 ' + s.count + '번 · 마지막 ' + ago(s.last)));
      card.appendChild(ul); card.appendChild(go); card.appendChild(del); card.appendChild(cx);
    }
    api('GET', '/stars').then(function (r) {
      stars = (r.stars || []).map(cleanStar).filter(Boolean); edges = r.edges || []; draw();
    }, function () { sky.textContent = ''; });
    root.addEventListener('resize', function rs() { if (!win) { root.removeEventListener('resize', rs); return; } draw(); });
  }
  function trashIcon() {
    var s = svg('svg', { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    s.appendChild(svg('path', { d: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3' })); return s;
  }

  var apiOut = { attach: attach, open: openSky, topicPrompt: topicPrompt, parseTopic: parseTopic, layout: layout, ago: ago, sizeOf: sizeOf, cleanStar: cleanStar, edgesOf: edgesOf, GROUPS: GROUPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = apiOut; else root.TaloricStars = apiOut;
})(typeof window !== 'undefined' ? window : globalThis);
