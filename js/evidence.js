/* 근거 보기 (TaloricEvidence): 답 아래 "근거 보기" 버튼을 누르면, 그 답을 쓰려고 읽은 자료 조각을 보여 준다.
   순위, 제목, 종류, 라이선스, 비슷한 정도(점수 막대와 기준선), 자료 글 일부, 그리고 답의 어느 문장과 글자가 겹치는지.
   기준선을 못 넘어 자료가 없거나, 검색이 안 됐거나, AI가 모른다고 한 답에는 "자료 없이 답함"을 보여 준다.
   - 자료의 글과 제목은 믿지 않는다: 전부 textContent 로만 넣고, 링크는 이 사이트와 한국어 위키백과 주소만(js/knowledge.js 의 safeUrl).
   - 저장한 대화에도 남긴다(msg.evidence). 불러올 때도 sanitize 로 다시 걸러낸다.
   - 설정 창의 스위치(#evSw)로 끌 수 있다. 기본은 켜짐. 끄면 새 답에 만들지도 저장하지도 않고, 이미 있던 것도 보이지 않는다.
   - 움직임은 없다(펼침도 바로). 그래서 "움직임 줄이기"에도 그대로 맞는다.
   순수 함수(build, sanitize, link, ...)는 Node 에서도 돌아간다(test/evidence.test.js). */
(function (root) {
  'use strict';

  var KEY = 'taloric.v1.evidence';
  var MAX_ITEMS = 5, SNIPPET = 240, SAID_MAX = 2, SAID_LEN = 90, SAID_MIN = 0.4, SAID_MIN_GRAMS = 6;
  var STATES = ['ok', 'none', 'failed', 'declined'], KINDS = ['site', 'game', 'tool', 'wp'];
  var KIND_NAME = { site: '사이트 위키', game: '게임', tool: '도구', wp: 'Wikipedia' };

  function K() { return root.TaloricKnowledge || null; }
  function clean(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function num01(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1 ? Math.round(v * 1000) / 1000 : null; }
  function safeUrl(u) { var k = K(); return k && k.safeUrl ? k.safeUrl(u) : ''; }
  function safeLicense(l) { return /^[A-Za-z0-9 .\-]{1,30}$/.test(String(l || '')) ? String(l) : ''; }

  // ---- 설정(기본은 켜짐) ----
  function enabled() { try { return root.localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
  function setEnabled(v) { try { root.localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }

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

  // ---- 검색 결과(lookup 의 돌려준 값)와 답 글에서 저장할 근거 만들기 ----
  // opts: { declined: AI가 모른다고 답했는지, answer: 최종 답 글 }. 검색을 안 한 대화(꺼져 있거나 자료 질문이 아님)는 null.
  function build(found, opts) {
    opts = opts || {};
    if (!found || typeof found !== 'object' || !Array.isArray(found.results)) return null;
    var kn = K(), top = num01(found.top), min = num01(found.min), sent = Math.max(0, parseInt(found.sent, 10) || 0);
    if (found.failed) return { v: 1, state: 'failed', top: null, min: null, sent: 0, items: [] };
    var list = found.results.filter(function (r) { return r && typeof r === 'object'; }).slice(0, MAX_ITEMS);
    var said = opts.answer ? link(opts.answer, list.map(function (r) { return String(r.text || ''); })) : [];
    var items = list.map(function (r, i) {
      var url = safeUrl(r.url), kind = kn && kn.kindOf ? kn.kindOf(r, url) : 'site', o = {
        rank: i + 1, title: clean(r.title, 80) || '(제목 없음)', heading: clean(r.heading, 60), kind: KINDS.indexOf(kind) >= 0 ? kind : 'site',
        score: num01(r.score), snippet: clean(r.text, SNIPPET), sent: i < sent || !sent && !('sent' in found)
      };
      if (url) o.url = url;
      var lic = safeLicense(r.license); if (lic) o.license = lic;
      if (said[i] && said[i].length) o.said = said[i];
      return o;
    });
    var state = !items.length ? 'none' : opts.declined ? 'declined' : 'ok';
    return { v: 1, state: state, top: top, min: min, sent: Math.min(sent, items.length), items: items };
  }

  // 저장돼 있던 근거를 다시 걸러서 돌려준다(이상한 모양이면 null)
  function sanitize(ev) {
    if (!ev || typeof ev !== 'object' || STATES.indexOf(ev.state) < 0 || !Array.isArray(ev.items)) return null;
    var kn = K(), out = { v: 1, state: ev.state, top: num01(ev.top), min: num01(ev.min), sent: Math.max(0, Math.min(MAX_ITEMS, parseInt(ev.sent, 10) || 0)), items: [] };
    ev.items.slice(0, MAX_ITEMS).forEach(function (r, i) {
      if (!r || typeof r !== 'object') return;
      var url = safeUrl(r.url), o = {
        rank: i + 1, title: clean(r.title, 80) || '(제목 없음)', heading: clean(r.heading, 60), kind: KINDS.indexOf(r.kind) >= 0 ? r.kind : (kn && kn.kindOf ? kn.kindOf({}, url) : 'site'),
        score: num01(r.score), snippet: clean(r.snippet, SNIPPET), sent: r.sent !== false
      };
      if (url) o.url = url;
      var lic = safeLicense(r.license); if (lic) o.license = lic;
      if (Array.isArray(r.said)) { var sd = r.said.slice(0, SAID_MAX).map(function (x) { return clean(x, SAID_LEN); }).filter(Boolean); if (sd.length) o.said = sd; }
      out.items.push(o);
    });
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
    if (it.url) { t = el('a', 'ev-ttl', it.title + (it.heading ? ' › ' + it.heading : '')); t.href = it.url; t.target = '_blank'; t.rel = 'noopener noreferrer'; }
    else t = el('span', 'ev-ttl', it.title + (it.heading ? ' › ' + it.heading : ''));
    head.appendChild(t);
    li.appendChild(head);
    var meta = el('div', 'ev-meta');
    meta.appendChild(el('span', 'ev-kind', KIND_NAME[it.kind] || KIND_NAME.site));
    meta.appendChild(el('span', 'ev-lic', it.license || '자체 자료'));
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
    if (it.sent === false) li.appendChild(el('div', 'ev-unsent', '글이 길어서 AI에게는 전달하지 못했어요.'));
    return li;
  }

  // node(.msg) 맨 아래에 "근거 보기" 접이식을 붙인다. ev 는 build/sanitize 를 거친 것. 켜져 있지 않거나 없으면 아무것도 안 한다.
  function render(node, ev) {
    ev = sanitize(ev);
    if (!ev || !enabled() || !node || node.querySelector(':scope > .evidence')) return null;
    var box = el('div', 'evidence'), id = 'ev' + Math.random().toString(36).slice(2, 8), none = ev.state === 'none' || ev.state === 'failed';
    var btn = el('button', 'ev-btn'), panel = el('div', 'ev-panel');
    btn.type = 'button'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', id);
    btn.textContent = none ? '자료 없이 답함 · 근거 보기' : '근거 보기 · 자료 ' + ev.items.length + '개';
    if (none) box.classList.add('none');
    panel.id = id; panel.hidden = true; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', '답의 근거');
    var h = headline(ev), hd = el('div', 'ev-h');
    hd.appendChild(el('b', null, h.label)); hd.appendChild(el('span', null, h.note));
    panel.appendChild(hd);
    if (ev.items.length) {
      var ol = el('ol', 'ev-list');
      ev.items.forEach(function (it) { ol.appendChild(itemNode(it, ev.min)); });
      panel.appendChild(ol);
      if (ev.items.some(function (it) { return it.said; })) panel.appendChild(el('p', 'ev-note', '겹치는 문장은 낱말이 얼마나 겹치는지로 짐작한 것이라 틀릴 수 있어요.'));
    }
    btn.addEventListener('click', function () { var on = panel.hidden; panel.hidden = !on; btn.setAttribute('aria-expanded', String(on)); });
    box.appendChild(btn); box.appendChild(panel);
    node.appendChild(box);
    return box;
  }

  // ---- 설정 창 스위치(index.html 의 #evSw) ----
  function mount() {
    var sw = doc().getElementById('evSw'), note = doc().getElementById('evNote');
    if (!sw) return;
    function paint() {
      var on = enabled();
      sw.setAttribute('aria-checked', String(on));
      if (note) note.textContent = on ? '켜져 있어요. 답 아래 "근거 보기"를 누르면 읽은 자료를 볼 수 있어요.' : '꺼져 있어요. 답 아래에 근거 보기가 나오지 않고, 새 답의 근거는 저장하지 않아요.';
    }
    sw.addEventListener('click', function () { setEnabled(!enabled()); paint(); });
    paint();
  }

  var api = { enabled: enabled, setEnabled: setEnabled, build: build, sanitize: sanitize, link: link, grams: grams, sentences: sentences, headline: headline, render: render, LIMITS: { items: MAX_ITEMS, snippet: SNIPPET } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.TaloricEvidence = api; if (root.document) root.document.addEventListener('DOMContentLoaded', mount); }
})(typeof window !== 'undefined' ? window : globalThis);
