/* 근거 보기 (TaloricEvidence): 답 아래 "근거 보기" 버튼을 누르면, 그 답을 쓰려고 읽은 자료 조각을 보여 준다.
   순위, 제목, 종류, 라이선스, 비슷한 정도(점수 막대와 기준선), 자료 글 일부, 그리고 답의 어느 문장과 글자가 겹치는지.
   기준선을 못 넘어 자료가 없거나, 검색이 안 됐거나, AI가 모른다고 한 답에는 "자료 없이 답함"을 보여 준다.
   - 자료의 글과 제목은 믿지 않는다: 전부 textContent 로만 넣고, 링크는 이 사이트와 한국어 위키백과 주소만(js/knowledge.js 의 safeUrl).
   - 저장한 대화에도 남긴다(msg.evidence). 불러올 때도 sanitize 로 다시 걸러낸다.
   - 근거 보기는 항상 켜져 있다(설정 스위치는 없앴고, 예전에 저장된 꺼짐 값은 무시한다).
   - 움직임은 없다(펼침도 바로). 그래서 "움직임 줄이기"에도 그대로 맞는다.
   답 신뢰도 배지(근거 충분 / 일부 추측 / 모름): 검색 점수, 기준선, 답 문장과 자료의 글자 겹침으로만 계산한다. AI 호출은 늘지 않는다.
   이전 답과 달라요: 같은 대화의 앞선 답과 비교해서(저장된 자료 id 와 판 지문 rev), 자료가 바뀌었거나 같은 질문에 다른 자료를 찾았으면 알린다.
   문장별 점검(기본 꺼짐): 자료와 거의 안 겹치는 문장을 "근거 약한 문장"으로 알린다. 이것도 글자 겹침 계산이라 AI 호출은 없다.
   순수 함수(build, sanitize, link, confidence, compare, ...)는 Node 에서도 돌아간다(test/evidence.test.js). */
(function (root) {
  'use strict';

  var KEY_CONF = 'taloric.v1.evconf', KEY_DIFF = 'taloric.v1.evdiff', KEY_CHECK = 'taloric.v1.evcheck';
  // 신뢰도: 1등 점수가 기준선보다 STRONG_GAP 이상 높고, 문장 중 SUPPORT_MIN 아래인 것이 WEAK_SHARE 이하면 "근거 충분"
  var STRONG_GAP = 0.05, STRONG_NO_MIN = 0.85, SUPPORT_MIN = 0.3, WEAK_SHARE = 0.34, WEAK_MAX = 5, MIN_SENT = 2;
  // 이전 답과 비교: 질문이 SAME_Q 이상 비슷하면 같은 질문, 답이 SAME_A 이상 비슷하면 달라진 게 아니라고 본다
  var SAME_Q = 0.6, SAME_A = 0.75, REV_OK = /^[0-9A-Za-z_-]{6,16}$/, DIFF_KINDS = ['changed', 'source', 'found'];
  var MAX_ITEMS = 5, SNIPPET = 240, SAID_MAX = 2, SAID_LEN = 90, SAID_MIN = 0.4, SAID_MIN_GRAMS = 6;
  var STATES = ['ok', 'none', 'failed', 'declined'], KINDS = ['site', 'game', 'tool', 'wp', 'web'];
  var CONF_MARK = { high: '●', part: '◐', none: '○' };
  var KIND_NAME = { site: '사이트 위키', game: '게임', tool: '도구', wp: 'Wikipedia', web: '웹' };

  function K() { return root.TaloricKnowledge || null; }
  function clean(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function num01(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1 ? Math.round(v * 1000) / 1000 : null; }
  function safeUrl(u) { var k = K(); return k && k.safeUrl ? k.safeUrl(u) : ''; }
  function webUrl(u) { var W = root.TaloricWeb; return W && W.safeUrl ? W.safeUrl(u) : ''; }   // 웹에서 읽은 글의 주소(https 공개 이름만)
  function safeLicense(l) { return /^[A-Za-z0-9 .\-]{1,30}$/.test(String(l || '')) ? String(l) : ''; }

  // ---- 설정(기본은 켜짐) ----
  function enabled() { return true; }   // 설정 스위치를 없앴다: 예전에 저장된 꺼짐 값은 무시한다
  // 신뢰도 배지와 "이전 답과 달라요"는 기본 켜짐, 문장별 점검은 기본 꺼짐
  function flag(key, dflt) { try { var v = root.localStorage.getItem(key); return v == null ? dflt : v === '1'; } catch (e) { return dflt; } }
  function setFlag(key, v) { try { root.localStorage.setItem(key, v ? '1' : '0'); } catch (e) { /* 이 탭에서는 동작 */ } }
  function confOn() { return flag(KEY_CONF, true); }
  function diffOn() { return flag(KEY_DIFF, true); }
  function checkOn() { return flag(KEY_CHECK, false); }
  // 신뢰도를 캐릭터 표정으로 보이기: 항상 켜져 있다(설정 스위치를 없앴고, 예전에 저장된 꺼짐 값은 무시한다). 그림만 바뀌고 AI 호출은 없다.
  function faceOn() { return true; }
  var FACE = { high: 'happy', part: 'tilt', none: 'shy' };

  // ---- 답의 문장과 자료 조각이 글자로 얼마나 겹치는지(추정) ----
  // 두 글자씩 끊은 조각(bigram)의 집합. 띄어쓰기, 문장부호, 마크다운 기호는 빼고 소문자로 맞춘다.
  function grams(s) {
    var t = String(s || '').toLowerCase().replace(/[^0-9a-zㄱ-ㆎ가-힣぀-ヿ一-鿿]+/g, ''), set = {}, n = 0;
    for (var i = 0; i + 1 < t.length; i++) { var g = t.substr(i, 2); if (!set[g]) { set[g] = 1; n++; } }
    return { set: set, n: n };
  }
  function sentences(text) {
    var t = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>|]/g, ''), parts = t.match(/[^.!?。\n]+[.!?。]?/g) || [];
    return parts.map(function (p) { return p.replace(/^\s*(?:[-•]|\d+[.)])\s*/, '').trim(); }).filter(function (p) { return p; });
  }
  // 문장 글자 조각 중 자료 조각에도 있는 비율(contain)이 SAID_MIN 이상인 문장을 자료마다 최대 SAID_MAX 개. 못 찾아도 괜찮다(빈 목록).
  function link(answer, passages) {
    var sents = sentences(answer).map(function (s) { return { s: s, g: grams(s) }; }).filter(function (x) { return x.g.n >= SAID_MIN_GRAMS; });
    return (passages || []).map(function (p) {
      var pg = grams(p), hits = [];
      sents.forEach(function (x) {
        var hit = 0; for (var g in x.g.set) if (pg.set[g]) hit++;
        var r = hit / x.g.n;
        if (r >= SAID_MIN) hits.push({ s: x.s, r: r });
      });
      hits.sort(function (a, b) { return b.r - a.r; });
      return hits.slice(0, SAID_MAX).map(function (h) { return clean(h.s, SAID_LEN); });
    });
  }

  // 답의 문장마다, 전달한 자료 조각들 중 가장 많이 겹치는 정도(0~1). 글자 조각이 너무 적은 짧은 문장은 판단하지 않는다.
  function support(answer, passages) {
    var pgs = (passages || []).map(grams);
    return sentences(answer).map(function (s) { return { s: s, g: grams(s) }; }).filter(function (x) { return x.g.n >= SAID_MIN_GRAMS; }).map(function (x) {
      var best = 0;
      pgs.forEach(function (pg) { var hit = 0; for (var g in x.g.set) if (pg.set[g]) hit++; if (hit / x.g.n > best) best = hit / x.g.n; });
      return { s: x.s, r: best };
    });
  }
  function jaccard(a, b) {
    var A = grams(a), B = grams(b), inter = 0;
    for (var g in A.set) if (B.set[g]) inter++;
    var uni = A.n + B.n - inter;
    return uni ? inter / uni : 0;
  }

  // ---- 답 신뢰도(AI 호출 없이 계산) ----
  // level: high 근거 충분 / part 일부 추측 / none 모름. why 는 이유 한 줄.
  function confidence(ev) {
    if (!ev || typeof ev !== 'object') return null;
    if (ev.state === 'failed') return { level: 'none', label: '모름', why: '자료를 찾지 못해서 이 답은 자료로 확인하지 못했어요.' };
    if (ev.state === 'none') return { level: 'none', label: '모름', why: '기준을 넘는 자료가 없어서 이 답은 자료로 확인하지 못했어요.' };
    if (ev.state === 'declined') return { level: 'none', label: '모름', why: 'AI가 자료로는 답하기 어렵다고 했어요.' };
    var used = (ev.items || []).filter(function (it) { return it.sent !== false; }), top = null;
    used.forEach(function (it) { if (typeof it.score === 'number' && (top == null || it.score > top)) top = it.score; });
    if (!used.length) return { level: 'none', label: '모름', why: '근거로 쓴 자료가 없어요.' };
    var strong = top == null ? false : ev.min != null ? top >= ev.min + STRONG_GAP : top >= STRONG_NO_MIN;
    var cov = ev.cov && ev.cov.n >= MIN_SENT ? ev.cov : null, weakShare = cov ? cov.w / cov.n : 0;
    if (!strong) return { level: 'part', label: '일부 추측', why: top == null ? '자료와 비슷한 정도를 알 수 없어요.' : '가장 비슷한 자료도 기준선(' + (ev.min != null ? ev.min.toFixed(2) : '?') + ')에 가까워서 확실하지 않아요.' };
    if (weakShare > WEAK_SHARE) return { level: 'part', label: '일부 추측', why: '답의 문장 ' + cov.n + '개 중 ' + cov.w + '개가 자료와 거의 겹치지 않아요.' };
    return { level: 'high', label: '근거 충분', why: '기준선을 넉넉히 넘는 자료를 읽었고, 답의 문장들이 자료와 대체로 겹쳐요.' };
  }

  // ---- 이전 답과 비교 ----
  // 같은 대화의 앞선 답들(저장된 근거가 있는 것만): [{ q: 그때 질문, text: 그때 답, ev: 그때 근거 }]
  function history(messages) {
    var out = [], q = '';
    (messages || []).forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      if (m.role === 'user') q = String(m.text || '');
      else if (m.role === 'bot' && m.evidence) { var ev = sanitize(m.evidence); if (ev) out.push({ q: q, text: String(m.text || ''), ev: ev }); }
    });
    return out;
  }
  function usedItems(ev) { return (ev.items || []).filter(function (it) { return it.sent !== false && it.id; }); }
  // 새 근거 ev 와 앞선 답들 prev(history 의 결과), 새 질문 q, 새 답 text 를 비교해서 알릴 일이 있으면 { kind, title, url, prev } 를 돌려준다.
  //  changed: 이전 답이 인용한 같은 글의 판(rev)이 그 사이 바뀜 / source: 같은 질문인데 1등 자료가 다름 / found: 같은 질문인데 이전에는 자료가 없었음
  // 새 답이 이전 답과 거의 같으면(글자 겹침 SAME_A 이상) 알리지 않는다. 가장 최근 답부터 본다.
  function compare(prev, ev, q, text) {
    if (!ev || ev.state !== 'ok' || !prev || !prev.length) return null;
    var cur = usedItems(ev); if (!cur.length) return null;
    for (var i = prev.length - 1; i >= 0; i--) {
      var p = prev[i];
      if (p.text && text && jaccard(p.text, text) >= SAME_A) continue;
      var old = usedItems(p.ev), byId = {};
      cur.forEach(function (it) { if (!byId[it.id]) byId[it.id] = it; });
      for (var j = 0; j < old.length; j++) {
        var o = old[j], n = byId[o.id];
        if (n && o.rev && n.rev && o.rev !== n.rev) return { kind: 'changed', title: n.title, url: n.url || '', prev: o.title };
      }
      if (q && p.q && jaccard(p.q, q) >= SAME_Q) {
        if (p.ev.state === 'none' || p.ev.state === 'failed') return { kind: 'found', title: cur[0].title, url: cur[0].url || '', prev: '' };
        var seen = false; old.forEach(function (o2) { if (byId[o2.id]) seen = true; });
        if (old.length && !seen) return { kind: 'source', title: cur[0].title, url: cur[0].url || '', prev: old[0].title };
      }
    }
    return null;
  }
  function diffText(d) {
    if (!d) return '';
    if (d.kind === 'changed') return '인용한 자료 “' + d.title + '”가 이전 답 뒤에 바뀌었어요. 이번 답은 바뀐 내용을 따라요.';
    if (d.kind === 'source') return '같은 질문에 이번에는 다른 자료 “' + d.title + '”를 찾았어요' + (d.prev ? '(이전: “' + d.prev + '”).' : '.');
    if (d.kind === 'found') return '이전에는 자료를 찾지 못했는데 이번에는 “' + d.title + '”를 찾았어요.';
    return '';
  }
  function cleanDiff(d) {
    if (!d || typeof d !== 'object' || DIFF_KINDS.indexOf(d.kind) < 0) return null;
    var o = { kind: d.kind, title: clean(d.title, 80) || '(제목 없음)', prev: clean(d.prev, 80) }, url = safeUrl(d.url);
    if (url) o.url = url;
    return o;
  }

  // ---- 검색 결과(lookup 의 돌려준 값)와 답 글에서 저장할 근거 만들기 ----
  // opts: { declined: AI가 모른다고 답했는지, answer: 최종 답 글 }. 검색을 안 한 대화(꺼져 있거나 자료 질문이 아님)는 null.
  function build(found, opts) {
    opts = opts || {};
    if (!found || typeof found !== 'object' || !Array.isArray(found.results)) return null;
    var kn = K(), top = num01(found.top), min = num01(found.min), mineN = found.results.filter(function (r) { return r && r.mine; }).length, sent = Math.max(0, (parseInt(found.sent, 10) || 0) - mineN);   // 맨 앞의 자주 찾는 자료(mine)는 근거 목록에서 빠지니 넣은 수에서도 뺀다
    if (found.failed) return { v: 1, state: 'failed', top: null, min: null, sent: 0, items: [] };
    var all = found.results.filter(function (r) { return r && typeof r === 'object' && !r.mine; }), webs = all.filter(function (r) { return r.web; }).slice(0, 3);   // 웹에서 읽은 글(js/web.js)은 서고 글 뒤에 따로 붙고, 서고 글이 많아도 밀려나지 않는다
    var list = all.filter(function (r) { return !r.web; }).slice(0, MAX_ITEMS - webs.length).concat(webs);
    var said = opts.answer ? link(opts.answer, list.map(function (r) { return String(r.text || ''); })) : [];
    var isSent = function (i) { return list[i].web || i < sent || !sent && !('sent' in found); };
    var items = list.map(function (r, i) {
      var url = r.web ? webUrl(r.url) : safeUrl(r.url), kind = r.web ? 'web' : kn && kn.kindOf ? kn.kindOf(r, url) : 'site', o = {
        rank: i + 1, title: clean(r.title, 80) || '(제목 없음)', heading: clean(r.heading, 60), kind: KINDS.indexOf(kind) >= 0 ? kind : 'site',
        score: num01(r.score), snippet: clean(r.text, SNIPPET), sent: isSent(i)
      };
      var id = clean(r.id || r.doc_id, 120), rev = String(r.rev || '');
      if (id) o.id = id;
      if (id && REV_OK.test(rev)) o.rev = rev;
      if (url) o.url = url;
      var lic = safeLicense(r.license); if (lic) o.license = lic;
      if (said[i] && said[i].length) o.said = said[i];
      return o;
    });
    var state = !items.length ? 'none' : opts.declined ? 'declined' : 'ok';
    var out = { v: 1, state: state, top: top, min: min, sent: Math.min(sent, items.length), items: items };
    // 답 문장과 AI에게 전달한 자료의 겹침(신뢰도와 문장별 점검에 쓴다). 문장이 없으면(짧은 답) 안 붙인다.
    var sup = opts.answer && state === 'ok' ? support(opts.answer, list.filter(function (r, i) { return isSent(i); }).map(function (r) { return String(r.text || ''); })) : [];
    if (sup.length) {
      var weak = sup.filter(function (x) { return x.r < SUPPORT_MIN; });
      out.cov = { n: Math.min(sup.length, 99), w: Math.min(weak.length, 99) };
      if (opts.check && weak.length) out.weak = weak.slice(0, WEAK_MAX).map(function (x) { return clean(x.s, SAID_LEN); });
    }
    var df = state === 'ok' ? cleanDiff(compare(opts.prev, out, opts.q, opts.answer)) : null;
    if (df) out.diff = df;
    return out;
  }

  // 저장돼 있던 근거를 다시 걸러서 돌려준다(이상한 모양이면 null)
  function sanitize(ev) {
    if (!ev || typeof ev !== 'object' || STATES.indexOf(ev.state) < 0 || !Array.isArray(ev.items)) return null;
    var kn = K(), out = { v: 1, state: ev.state, top: num01(ev.top), min: num01(ev.min), sent: Math.max(0, Math.min(MAX_ITEMS, parseInt(ev.sent, 10) || 0)), items: [] };
    ev.items.slice(0, MAX_ITEMS).forEach(function (r, i) {
      if (!r || typeof r !== 'object') return;
      var url = r.kind === 'web' ? webUrl(r.url) : safeUrl(r.url), o = {
        rank: i + 1, title: clean(r.title, 80) || '(제목 없음)', heading: clean(r.heading, 60), kind: KINDS.indexOf(r.kind) >= 0 ? r.kind : (kn && kn.kindOf ? kn.kindOf({}, url) : 'site'),
        score: num01(r.score), snippet: clean(r.snippet, SNIPPET), sent: r.sent !== false
      };
      var id = clean(r.id, 120); if (id) o.id = id;
      if (id && REV_OK.test(String(r.rev || ''))) o.rev = String(r.rev);
      if (url) o.url = url;
      var lic = safeLicense(r.license); if (lic) o.license = lic;
      if (Array.isArray(r.said)) { var sd = r.said.slice(0, SAID_MAX).map(function (x) { return clean(x, SAID_LEN); }).filter(Boolean); if (sd.length) o.said = sd; }
      out.items.push(o);
    });
    if (ev.cov && typeof ev.cov === 'object') {
      var cn = Math.max(0, Math.min(99, parseInt(ev.cov.n, 10) || 0)), cw = Math.max(0, Math.min(cn, parseInt(ev.cov.w, 10) || 0));
      if (cn) out.cov = { n: cn, w: cw };
    }
    if (Array.isArray(ev.weak)) { var wk = ev.weak.slice(0, WEAK_MAX).map(function (x) { return clean(x, SAID_LEN); }).filter(Boolean); if (wk.length) out.weak = wk; }
    var df = cleanDiff(ev.diff); if (df) out.diff = df;
    if (out.state === 'none' && out.items.length) out.state = 'ok';
    if (out.state === 'ok' && !out.items.length) out.state = 'none';
    return out;
  }

  // 펼친 패널의 첫 줄 설명(화면과 시험이 같이 쓴다)
  function headline(ev) {
    var f = function (v) { return v == null ? '' : v.toFixed(2); };
    if (ev.state === 'failed') return { label: '자료 없이 답함', note: '자료를 찾는 데 실패해서, 이 답은 검색한 자료 없이 나왔어요. 사실과 다를 수 있으니 확인해 보세요.' };
    if (ev.state === 'none') return {
      label: '자료 없이 답함',
      note: '기준을 넘는 자료를 찾지 못했어요.' + (ev.top != null ? ' 가장 비슷한 자료도 ' + f(ev.top) + '점' + (ev.min != null ? '이라 기준 ' + f(ev.min) + '점에 못 미쳤어요.' : '이었어요.') : '') + ' 이 답은 자료로 확인한 내용이 아니에요.'
    };
    if (ev.state === 'declined') return { label: '자료가 부족하다고 답함', note: '자료를 읽었지만 AI가 답에 쓸 만한 내용이 없다고 했어요. 아래는 읽었던 자료예요.' };
    return { label: '읽은 자료 ' + ev.items.length + '개', note: '이 답을 쓰려고 AI가 읽은 자료예요. 점수는 질문과 자료의 뜻이 얼마나 비슷한지(0~1)이고, 높다고 해서 답이 꼭 맞다는 뜻은 아니에요.' };
  }

  // ---- 화면 ----
  function doc() { return root.document; }
  function el(tag, cls, text) { var e = doc().createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function itemNode(it, min) {
    var li = el('li', 'ev-item'), head = el('div', 'ev-head');
    head.appendChild(el('span', 'ev-rank', '#' + it.rank));
    var t;
    if (it.url) { t = el('a', 'ev-ttl', it.title + (it.heading ? ' › ' + it.heading : '')); t.href = root.TaloricHost ? root.TaloricHost.map(it.url) : it.url; t.target = '_blank'; t.rel = 'noopener noreferrer'; }
    else t = el('span', 'ev-ttl', it.title + (it.heading ? ' › ' + it.heading : ''));
    head.appendChild(t);
    li.appendChild(head);
    var meta = el('div', 'ev-meta');
    meta.appendChild(el('span', 'ev-kind', KIND_NAME[it.kind] || KIND_NAME.site));
    meta.appendChild(el('span', 'ev-lic', it.license || (it.kind === 'web' ? '인터넷 글' : '자체 자료')));
    li.appendChild(meta);
    if (it.score != null) {
      var row = el('div', 'ev-score'), bar = el('span', 'ev-bar'), fill = el('i'), val = el('span', 'ev-val', it.score.toFixed(2));
      bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', '비슷한 정도 ' + it.score.toFixed(2) + (min != null ? ', 기준 ' + min.toFixed(2) : ''));
      fill.style.width = Math.round(it.score * 100) + '%';
      bar.appendChild(fill);
      if (min != null) { var tick = el('b', 'ev-min'); tick.style.left = Math.round(min * 100) + '%'; tick.title = '기준선 ' + min.toFixed(2); bar.appendChild(tick); }
      if (min != null && it.score < min) { li.classList.add('weak'); row.appendChild(bar); row.appendChild(val); row.appendChild(el('span', 'ev-flag', '기준 아래')); }
      else { row.appendChild(bar); row.appendChild(val); }
      li.appendChild(row);
    }
    if (it.snippet) { var q = el('blockquote', 'ev-snip', it.snippet + (it.snippet.length >= SNIPPET ? '…' : '')); li.appendChild(q); }
    if (it.said && it.said.length) {
      var s = el('div', 'ev-said'); s.appendChild(el('span', 'ev-sl', '답에서 글자가 겹치는 문장(추정)'));
      it.said.forEach(function (x) { s.appendChild(el('span', 'ev-sq', '“' + x + '”')); });
      li.appendChild(s);
    }
    if (it.sent === false) li.appendChild(el('div', 'ev-unsent', '글이 길어서 쓰지 못했어요.'));
    return li;
  }

  // ---- 답 속 문장에 올리면 그 문장의 근거 원문 조각이 뜬다 ----
  // 근거 보기의 "겹치는 문장"(item.said)을 말풍선 글에서 찾아 점선으로 표시하고, 마우스를 올리거나 눌러서(키보드는 포커스) 그 자료의 제목과 원문 조각을 작은 카드로 보여 준다.
  // 말풍선 글에서 못 찾는 문장(링크, 코드 안, 서식이 섞여 어긋난 것)은 그냥 표시하지 않는다. 글과 제목은 textContent 로만 넣는다.
  var MARK_MAX = 6;
  function markText(bub) {
    var d = doc(), w = d.createTreeWalker(bub, 4, null), segs = [], norm = '', n, prevSp = true;   // 4 = SHOW_TEXT
    while ((n = w.nextNode())) {
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest('pre, code, .ev-s')) continue;
      var t = n.nodeValue;
      for (var i = 0; i < t.length; i++) {
        var sp = /\s/.test(t[i]);
        if (sp && prevSp) continue;
        norm += sp ? ' ' : t[i]; segs.push({ node: n, off: i }); prevSp = sp;
      }
    }
    return { norm: norm, segs: segs };
  }
  function mark(node, ev) {
    var d = doc(); if (!d || !node || !ev || ev.state !== 'ok' || !node.querySelector) return 0;
    var bub = node.querySelector(':scope > .bubble'); if (!bub || bub.querySelector('.ev-s')) return 0;
    var pairs = [];
    ev.items.forEach(function (it) { if (it.sent !== false && it.snippet) (it.said || []).forEach(function (x) { pairs.push({ s: x, it: it }); }); });
    if (!pairs.length) return 0;
    var m = markText(bub), found = [];
    pairs.forEach(function (pr) {
      var q = pr.s.replace(/\s+/g, ' ').trim(); if (q.length < 6) return;
      var at = m.norm.indexOf(q); if (at < 0) return;
      var end = at + q.length;
      if (found.some(function (f) { return at < f.end && end > f.at; })) return;
      found.push({ at: at, end: end, it: pr.it });
    });
    found = found.slice(0, MARK_MAX).sort(function (a, b) { return b.at - a.at; });   // 뒤쪽부터 감싸야 앞쪽 위치가 안 밀린다
    found.forEach(function (f, gi) {
      var by = [];   // 글 노드마다 [시작, 끝)
      for (var k = f.at; k < f.end; k++) {
        var sg = m.segs[k], last = by[by.length - 1];
        if (last && last.node === sg.node) last.to = sg.off + 1;   // 줄어든 공백도 같은 노드 안에서 이어 붙인다
        else by.push({ node: sg.node, from: sg.off, to: sg.off + 1 });
      }
      by.reverse().forEach(function (r, bi) {
        var tn = r.node;
        if (r.to < tn.nodeValue.length) tn.splitText(r.to);
        var mid = r.from > 0 ? tn.splitText(r.from) : tn, sp = el('span', 'ev-s'); if (f.it.kind === 'web') sp.setAttribute('data-k', 'web');
        mid.parentNode.insertBefore(sp, mid); sp.appendChild(mid);
        sp.setAttribute('data-g', String(gi));
        if (bi === by.length - 1) sp.tabIndex = 0;   // 키보드는 각 문장의 첫 조각만 멈춘다
        sp._ev = f.it;
      });
    });
    if (found.length) wirePop(bub);
    return found.length;
  }
  var pop = null, popFor = null;
  function hidePop() { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); pop = null; popFor = null; }
  function showPop(sp) {
    var it = sp._ev; if (!it) return;
    var g = sp.getAttribute('data-g'); if (popFor === g && pop) return;
    hidePop();
    var d = doc(), b = el('div', 'ev-pop'); b.setAttribute('role', 'tooltip');
    b.appendChild(el('b', null, it.title + (it.heading ? ' › ' + it.heading : '')));
    b.appendChild(el('span', 'ev-pop-meta', (KIND_NAME[it.kind] || KIND_NAME.site) + ' · ' + (it.license || (it.kind === 'web' ? '인터넷 글' : '자체 자료'))));
    b.appendChild(el('span', 'ev-pop-q', it.snippet + (it.snippet.length >= SNIPPET ? '…' : '')));
    d.body.appendChild(b);
    pop = b; popFor = g; popSp = sp; place();
  }
  var popSp = null;
  function place() {   // 스크롤하거나 크기가 바뀌어도 문장 곁에 붙어 있는다
    if (!pop || !popSp) return;
    var r = popSp.getBoundingClientRect(), W = root.innerWidth || 800, H = root.innerHeight || 600, bw = pop.offsetWidth, bh = pop.offsetHeight;
    var x = Math.max(8, Math.min(r.left, W - bw - 8)), y = r.bottom + 6;
    if (y + bh > H - 8 && r.top - bh - 6 > 8) y = r.top - bh - 6;
    pop.style.left = x + 'px'; pop.style.top = y + 'px';
  }
  function wirePop(bub) {
    if (bub._evWired) return; bub._evWired = true;
    var touch = false;
    function span(e) { return e.target && e.target.closest ? e.target.closest('.ev-s') : null; }
    function group(sp) { var gi = sp.getAttribute('data-g'); return bub.querySelectorAll('.ev-s[data-g="' + gi + '"]'); }
    function lit(sp, on) { Array.prototype.forEach.call(group(sp), function (x) { x.classList.toggle('on', on); }); }
    bub.addEventListener('pointerdown', function (e) { touch = e.pointerType !== 'mouse'; });
    bub.addEventListener('pointerover', function (e) { var sp = span(e); if (sp && e.pointerType === 'mouse') { lit(sp, true); showPop(sp); } });
    bub.addEventListener('pointerout', function (e) { var sp = span(e); if (sp && e.pointerType === 'mouse') { lit(sp, false); hidePop(); } });
    bub.addEventListener('click', function (e) {
      var sp = span(e); if (!sp || !touch) return;
      if (popFor === sp.getAttribute('data-g')) { lit(sp, false); hidePop(); } else { bub.querySelectorAll('.ev-s.on').forEach(function (x) { x.classList.remove('on'); }); lit(sp, true); showPop(sp); }
    });
    bub.addEventListener('focusin', function (e) { var sp = span(e); if (sp && !touch) { lit(sp, true); showPop(sp); } });
    bub.addEventListener('focusout', function (e) { var sp = span(e); if (sp) { lit(sp, false); hidePop(); } });
    bub.addEventListener('keydown', function (e) { touch = false; if (e.key === 'Escape') hidePop(); });
  }
  if (root.document) { root.document.addEventListener('scroll', place, true); root.addEventListener('resize', place); root.document.addEventListener('pointerdown', function (e) { if (pop && !(e.target && e.target.closest && e.target.closest('.ev-s'))) { Array.prototype.forEach.call(root.document.querySelectorAll('.ev-s.on'), function (x) { x.classList.remove('on'); }); hidePop(); } }, true); }

  // node(.msg) 맨 아래에 "근거 보기" 접이식을 붙인다. ev 는 build/sanitize 를 거친 것. 켜져 있지 않거나 없으면 아무것도 안 한다.
  function render(node, ev) {
    ev = sanitize(ev);
    if (ev && root.TaloricArt) root.TaloricArt.apply(node, ev);   // 게임 자료로 답한 글에 이름 앞 그림(js/art.js). 근거 보기를 이미 붙인 답이어도 한 번만 붙는다
    if (!ev || !enabled() || !node || node.querySelector(':scope > .evidence')) return null;
    // 서고에서 찾은 자료가 없으면(자료 없이 아는 대로 답한 글) 「자료 없이 답함 · 근거 보기」 띠와 「모름」 표시를 아예 붙이지 않고, 표정은 자신 있는 쪽으로 둔다(오너 Dec 25).
    if (ev.state === 'none' || ev.state === 'failed') { node.setAttribute('data-face', FACE.high); return null; }
    var box = el('div', 'evidence'), id = 'ev' + Math.random().toString(36).slice(2, 8), none = ev.state === 'none' || ev.state === 'failed';
    var btn = el('button', 'ev-btn'), panel = el('div', 'ev-panel'), row = el('div', 'ev-row'), cf = confOn() ? confidence(ev) : null;
    btn.type = 'button'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', id);
    btn.textContent = none ? '자료 없이 답함 · 근거 보기' : '근거 보기 · 자료 ' + ev.items.length + '개';
    if (none) box.classList.add('none');
    var fc = confidence(ev); if (fc) node.setAttribute('data-face', FACE[fc.level]);   // 캐릭터 표정(js/app.js 의 avatarState 가 읽는다). 배지를 꺼도 표정은 그대로다.
    panel.id = id; panel.hidden = true; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', '답의 근거');
    var h = headline(ev), hd = el('div', 'ev-h');
    hd.appendChild(el('b', null, h.label)); hd.appendChild(el('span', null, h.note));
    panel.appendChild(hd);
    if (cf) { var cr = el('div', 'ev-confrow'); cr.appendChild(el('span', 'ev-conf ' + cf.level, CONF_MARK[cf.level] + ' ' + cf.label)); cr.appendChild(el('span', null, cf.why)); panel.appendChild(cr); }
    var weak = checkOn() && ev.weak && ev.weak.length ? ev.weak : null;
    if (weak) {
      var wb = el('div', 'ev-weak'); wb.appendChild(el('b', null, '근거가 약한 문장 ' + weak.length + '개(추정)'));
      weak.forEach(function (x) { wb.appendChild(el('span', 'ev-sq', '“' + x + '”')); });
      wb.appendChild(el('span', 'ev-sl', '자료와 글자가 거의 겹치지 않는 문장이에요. 틀렸다는 뜻은 아니고, 자료로 확인하지 못했다는 뜻이에요.'));
      panel.appendChild(wb);
    }
    if (ev.items.length) {
      var ol = el('ol', 'ev-list');
      ev.items.forEach(function (it) { ol.appendChild(itemNode(it, ev.min)); });
      panel.appendChild(ol);
      if (ev.items.some(function (it) { return it.said; })) panel.appendChild(el('p', 'ev-note', '겹치는 문장은 낱말이 얼마나 겹치는지로 짐작한 것이라 틀릴 수 있어요.'));
    }
    btn.addEventListener('click', function () { var on = panel.hidden; panel.hidden = !on; btn.setAttribute('aria-expanded', String(on)); });
    row.appendChild(btn);
    if (cf) { var bd = el('span', 'ev-conf ' + cf.level, CONF_MARK[cf.level] + ' ' + cf.label); bd.title = cf.why; row.appendChild(bd); }
    if (weak) { var wf = el('span', 'ev-conf part', '확인 필요 ' + weak.length); wf.title = '자료와 거의 겹치지 않는 문장이 있어요. 근거 보기에서 확인해 보세요.'; row.appendChild(wf); }
    box.appendChild(row);
    if (ev.diff && diffOn()) {
      var dn = el('div', 'ev-diff'); dn.setAttribute('role', 'note');
      dn.appendChild(el('b', null, '이전 답과 달라요'));
      dn.appendChild(el('span', null, ' ' + diffText(ev.diff)));
      if (ev.diff.url) { var da = el('a', 'ev-ttl', '새 자료 보기'); da.href = root.TaloricHost ? root.TaloricHost.map(ev.diff.url) : ev.diff.url; da.target = '_blank'; da.rel = 'noopener noreferrer'; dn.appendChild(da); }
      box.appendChild(dn);
    }
    box.appendChild(panel);
    node.appendChild(box);
    mark(node, ev);   // 답 속 문장에 올리면 근거 원문이 뜬다
    return box;
  }

  // ---- 설정 창 스위치(index.html 의 #confSw, #diffSw, #chkSw) ----
  function mount() {
    [['confSw', 'confNote', confOn, function (v) { setFlag(KEY_CONF, v); }, '켜져 있어요. 답 아래에 "근거 충분 / 일부 추측 / 모름" 표시가 나와요.', '꺼져 있어요. 신뢰도 표시를 숨겨요.'],
     ['diffSw', 'diffNote', diffOn, function (v) { setFlag(KEY_DIFF, v); }, '켜져 있어요. 앞선 답과 달라지면 이유와 새 자료를 알려 줘요.', '꺼져 있어요. 앞선 답과 달라져도 알리지 않아요.'],
     ['chkSw', 'chkNote', checkOn, function (v) { setFlag(KEY_CHECK, v); }, '켜져 있어요. 새 답에서 자료와 거의 안 겹치는 문장을 "근거가 약한 문장"으로 알려 줘요. AI를 더 부르지는 않아요.', '꺼져 있어요(기본). 켜면 새 답부터 근거가 약한 문장을 알려 줘요.']].forEach(function (c) {
      var sw = doc().getElementById(c[0]), note = doc().getElementById(c[1]);
      if (!sw) return;
      function paint() { var on = c[2](); sw.setAttribute('aria-checked', String(on)); if (note) note.textContent = on ? c[4] : c[5]; }
      sw.addEventListener('click', function () { c[3](!c[2]()); paint(); });
      paint();
    });
  }

  var api = { enabled: enabled, confOn: confOn, faceOn: faceOn, FACE: FACE, diffOn: diffOn, checkOn: checkOn, confidence: confidence, compare: compare, history: history, diffText: diffText, support: support, build: build, sanitize: sanitize, link: link, grams: grams, sentences: sentences, headline: headline, render: render, mark: mark, LIMITS: { items: MAX_ITEMS, snippet: SNIPPET } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.TaloricEvidence = api; if (root.document) root.document.addEventListener('DOMContentLoaded', mount); }
})(typeof window !== 'undefined' ? window : globalThis);
