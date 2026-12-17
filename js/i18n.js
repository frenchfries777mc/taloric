/* 화면 언어 (TaloricI18n): 한국어(기본), English, Español, 日本語, Français.
   글자는 코드와 HTML 에 한국어로 써 있다. 한국어가 아닌 언어일 때는 화면에 나타나는 한국어 글자(글 마디, placeholder, title, aria-label, alt)를
   js/i18n/<언어>.js 의 표에서 찾아 바꾼다(바뀌는 건 화면뿐이고 저장된 대화나 데이터는 그대로다). 표에 없는 글은 한국어로 남는다.
   - 같은 한국어가 제목과 단추에서 뜻이 다르면(예: 「연결」 = Connections / Connect) 표에 '키|btn' 을 따로 두고, 단추(button, .btn) 안에서만 그 번역을 쓴다.
   - 언어는 설정 > 화면에서 고른 값(localStorage taloric.lang)이고, 고른 적이 없으면 브라우저 언어(ko, en, es, ja, fr, 그 밖의 언어는 en)를 따른다.
     자동화 브라우저(navigator.webdriver)에서는 고른 값이 없으면 한국어다(기존 화면 시험이 한국어 글자를 보므로).
   - <head>에서 바로(defer 없이) 실행한다. 한국어가 아니면 그 언어 표를 바로 이어서 불러와서 첫 화면부터 그 언어로 그린다.
   - 표의 키는 한국어 원문이다. 키에 {0}, {1} 이 있으면 그 자리에 들어간 글(이름, 숫자)을 뽑아 번역문의 {0}, {1} 자리에 넣는다.
   - 대화 말풍선(.bubble), 입력칸, 코드는 건드리지 않는다. data-no-i18n 을 단 요소 안도 건드리지 않는다.
   - 화면 바꾸기는 MutationObserver 가 한다. 앱 코드는 이 파일을 몰라도 된다. */
(function (root) {
  'use strict';
  var KEY = 'taloric.lang', LANGS = ['ko', 'en', 'es', 'ja', 'fr'];
  var NAMES = { ko: '한국어', en: 'English', es: 'Español', ja: '日本語', fr: 'Français' };
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-label'];   // data-label: 기다리는 말풍선의 상태 글(CSS 가 그린다)
  var SKIP = '.bubble, textarea, script, style, code, pre, [data-no-i18n], [contenteditable="true"]';
  var SKIP_ATTR = 'script, style, [data-no-i18n], [contenteditable="true"]';   // 속성은 말풍선 안에 있어도 바꾼다(기다리는 말풍선의 data-label)
  var doc = root.document;

  function stored() { try { var v = root.localStorage.getItem(KEY); return LANGS.indexOf(v) >= 0 ? v : null; } catch (e) { return null; } }
  function fromBrowser() {
    var nav = root.navigator || {};
    if (nav.webdriver) return 'ko';   // 자동화 브라우저(기존 화면 시험)는 한국어로 둔다. js/landing-gate.js 와 같다. 시험에서 고르려면 localStorage taloric.lang
    var list = nav.languages && nav.languages.length ? nav.languages : [nav.language || ''];
    for (var i = 0; i < list.length; i++) {
      var c = String(list[i] || '').slice(0, 2).toLowerCase();
      if (LANGS.indexOf(c) >= 0) return c;
    }
    return list[0] ? 'en' : 'ko';   // 지원하지 않는 언어(독일어 등)는 영어로, 언어 정보가 아예 없으면 한국어
  }
  var cur = stored() || fromBrowser();
  markLang(); function markLang() { try { if (doc && doc.documentElement) doc.documentElement.lang = cur; } catch (e) { /* 무시 */ } }   // html lang 을 화면 언어와 맞춘다(글꼴 규칙 :lang(ko), 화면 읽기 프로그램)

  // ---- 표: 언어별 { 한국어: 번역 } 와 {0} 이 있는 틀 ----
  var maps = {}, tpls = {}, listeners = [], pending = {};
  function esc(s) { return s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'); }
  function add(lang, table) {
    var m = maps[lang] = maps[lang] || {}, t = tpls[lang] = tpls[lang] || [];
    for (var k in table) {
      if (!Object.prototype.hasOwnProperty.call(table, k)) continue;
      if (/\{#?\d+\}/.test(k)) {
        // {0} 은 아무 글, {#0} 은 숫자(1,234 와 0.5 도)만 끼워 넣는다. 숫자 자리가 아닌 글이 틀에 걸려 단어가 잘리는 일을 막는다.
        var parts = k.split(/\{#?\d+\}/), holes = k.match(/\{#?\d+\}/g) || [], order = holes.map(function (x) { return +x.replace(/[{}#]/g, ''); }), re = '^';
        parts.forEach(function (p, i) { re += esc(p).replace(/\{/g, '\\{').replace(/\}/g, '\\}') + (i < holes.length ? (holes[i].indexOf('#') > 0 ? '(\\d[\\d,.]*)' : '([^\\n]+?)') : ''); });
        t.push({ re: new RegExp(re + '$'), order: order, out: table[k].replace(/\{#(\d+)\}/g, '{$1}'), lit: parts.join('').length });
      } else m[k] = table[k];
    }
    t.sort(function (a, b) { return b.lit - a.lit; });   // 고정 글이 긴 틀을 먼저 본다(「질문 {0}번 · 마지막 {1}」이 「질문 {0}번 · {1}」에 가로채이지 않게)
    if (lang === cur && ready) rescan();
  }
  function tr(s, lang, ctx) {   // ctx: '|btn' 이면 단추 안에서만 쓰는 번역(키|btn)을 먼저 찾는다
    lang = lang || cur;
    if (lang === 'ko' || !s) return s;
    var m = maps[lang]; if (!m) return s;
    if (ctx && Object.prototype.hasOwnProperty.call(m, s + ctx)) return m[s + ctx];
    if (Object.prototype.hasOwnProperty.call(m, s)) return m[s];
    var t = tpls[lang] || [];
    for (var i = 0; i < t.length; i++) {
      var r = t[i].re.exec(s);
      if (!r) continue;
      var args = []; for (var j = 0; j < t[i].order.length; j++) args[t[i].order[j]] = tr(r[j + 1], lang);
      return t[i].out.replace(/\{(\d+)\}/g, function (x, n) { return args[+n] != null ? args[+n] : x; });
    }
    return s;
  }

  // 코드가 만든 봇 말(고정 문장 + 이름·숫자 끼움)을 번역한다. 말풍선은 다른 말(AI 답)과 섞이면 안 되어서, 글 전체가 표의 글과 정확히 맞을 때만(여러 줄이면 모든 줄이 맞을 때만) 바꾸고
  // 하나라도 안 맞으면 원문 그대로 둔다. 목록 앞 기호(- , 1. )는 떼고 맞춘다. 저장된 글은 그대로이고 화면에 그릴 때만 바뀐다.
  // 「A. B. C.」처럼 코드가 한 줄에 이어 붙인 문장들: 마침표로 끊어 문장마다 맞으면(전부 맞을 때만) 번역해서 다시 잇는다
  function trSent(s, lang) {
    var w = tr(s, lang); if (w !== s && !/[가-힣]/.test(w)) return w;   // 한국어가 하나도 안 남게 번역됐으면 그대로
    var body = s.replace(/\.\s*$/, ''); if (body === s) return w;
    var parts = body.split('. '), ja = lang === 'ja', ok = true;
    var out = parts.map(function (p) { var t = tr(p, lang); if (t === p || /[가-힣]/.test(t)) ok = false; return t; });
    return ok ? out.join(ja ? '。' : '. ') + (ja ? '。' : '.') : w;
  }
  function msg(s, lang) {   // lang 은 시험용(없으면 지금 화면 언어)
    lang = lang || cur;
    if (lang === 'ko' || !s || typeof s !== 'string' || !/[가-힣]/.test(s)) return s;
    var whole = trSent(s, lang); if (whole !== s) return whole;
    var lines = s.split('\n'); if (lines.length < 2) return s;
    // 첫 줄이 틀에 맞고 뒤에 오는 것이 목록(- 로 시작하는 줄, 이름·제목 같은 남의 글)이나 빈 줄 뒤의 본문이면 그 부분은 그대로 둔다(맞는 줄만 번역)
    var any = false, bad = false, rest = false, out = lines.map(function (l) {
      if (!/[가-힣]/.test(l)) { if (any && !l.trim()) rest = true; return l; }
      if (rest) return l;
      var m = /^(\s*(?:[-*\u2022]|\d+[.)])\s+)?([\s\S]*?)(\s*)$/.exec(l), t = trSent(m[2], lang);
      if (t === m[2]) { if (any && m[1]) return l; bad = true; return l; }
      any = true; return (m[1] || '') + t + m[3];
    });
    return bad || !any ? s : out.join('\n');
  }

  // ---- 화면 바꾸기. 원래 한국어 글을 따로 기억해 두어서, 언어를 다시 바꿀 때 그 글에서 시작한다 ----
  var origText = new WeakMap(), lastText = new WeakMap(), origAttr = new WeakMap(), lastAttr = new WeakMap();
  function skipped(el) { return !!(el && el.closest && el.closest(SKIP)); }
  function skippedAttr(el) { return !!(el && el.closest && el.closest(SKIP_ATTR)); }
  function doText(n) {
    var p = n.parentElement; if (skipped(p)) return;
    var cur0 = n.data;
    if (lastText.has(n) && lastText.get(n) === cur0) return;   // 우리가 쓴 글 그대로
    origText.set(n, cur0);
    var lead = /^\s*/.exec(cur0)[0], tail = /\s*$/.exec(cur0)[0], core = cur0.slice(lead.length, cur0.length - tail.length);
    if (!core || !/[가-힣]/.test(core)) { lastText.delete(n); return; }
    var out = tr(core, null, p && p.closest && p.closest('button, .btn') ? '|btn' : '');
    if (out === core) { lastText.delete(n); return; }
    out = lead + out + tail; lastText.set(n, out); n.data = out;
  }
  function doAttrs(el) {
    if (el.nodeType !== 1 || skippedAttr(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i], v = el.getAttribute(a); if (v == null) continue;
      var last = lastAttr.get(el) || {};
      if (last[a] === v) continue;
      var o = origAttr.get(el) || {}; o[a] = v; origAttr.set(el, o);
      if (!/[가-힣]/.test(v)) { delete last[a]; continue; }
      var out = tr(v); if (out === v) { delete last[a]; continue; }
      last[a] = out; lastAttr.set(el, last); el.setAttribute(a, out);
    }
  }
  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) { doText(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (node.nodeType === 1) { if (skippedAttr(node)) return; doAttrs(node); }
    var w = doc.createTreeWalker(node, 1 | 4), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }
  // 언어를 바꿀 때: 기억해 둔 한국어 원문에서 다시 번역한다(한국어면 원문으로 되돌린다)
  function rescan() {
    if (!doc || !doc.documentElement) return;
    doc.documentElement.setAttribute('lang', cur);
    var w = doc.createTreeWalker(doc.documentElement, 1 | 4), n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) {
        if (!origText.has(n) || !(lastText.has(n) && lastText.get(n) === n.data)) { doText(n); continue; }
        var o = origText.get(n); lastText.delete(n); n.data = o; doText(n);
      } else if (n.nodeType === 1 && origAttr.has(n)) {
        var oa = origAttr.get(n), la = lastAttr.get(n) || {};
        for (var a in oa) if (la[a] != null && n.getAttribute(a) === la[a]) { delete la[a]; n.setAttribute(a, oa[a]); }
        doAttrs(n);
      } else if (n.nodeType === 1) doAttrs(n);
    }
    if (doc.head) { var t = doc.querySelector('title'); if (t && t.firstChild) doText(t.firstChild); }
  }

  var ready = false;
  function start() {
    if (!doc || !root.MutationObserver) return;
    ready = true;
    if (cur !== 'ko') walk(doc.documentElement);
    new root.MutationObserver(function (recs) {
      if (cur === 'ko') return;
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        if (r.type === 'childList') { for (var j = 0; j < r.addedNodes.length; j++) walk(r.addedNodes[j]); }
        else if (r.type === 'characterData') doText(r.target);
        else if (r.type === 'attributes') doAttrs(r.target);
      }
    }).observe(doc, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  // ---- 언어 표 불러오기 ----
  function load(lang, done) {
    if (lang === 'ko' || maps[lang]) { done(); return; }
    if (pending[lang]) { pending[lang].push(done); return; }
    pending[lang] = [done];
    var s = doc.createElement('script'); s.src = 'js/i18n/' + lang + '.js';
    var fin = function () { var q = pending[lang]; delete pending[lang]; q.forEach(function (f) { f(); }); };
    s.onload = fin; s.onerror = fin;
    doc.head.appendChild(s);
  }
  function set(lang) {
    if (LANGS.indexOf(lang) < 0 || lang === cur) return;
    try { root.localStorage.setItem(KEY, lang); } catch (e) { /* 저장이 막혀도 이 탭에서는 바뀐다 */ }
    load(lang, function () {
      cur = lang; markLang(); rescan();
      listeners.slice().forEach(function (f) { try { f(cur); } catch (e) { /* 듣는 쪽 오류는 무시 */ } });
      try { doc.dispatchEvent(new CustomEvent('taloric:lang', { detail: cur })); } catch (e) { /* 무시 */ }
      sync();
    });
  }

  // 설정 > 화면의 언어 고르기(name="lang" 라디오)를 현재 언어에 맞춘다
  function sync() {
    if (!doc) return;
    var r = doc.querySelectorAll('input[name="lang"]');
    for (var i = 0; i < r.length; i++) r[i].checked = r[i].value === cur;
  }
  function bind() {
    sync();
    doc.addEventListener('change', function (e) { var t = e.target; if (t && t.name === 'lang' && t.type === 'radio') set(t.value); });
  }

  var api = {
    LANGS: LANGS, NAMES: NAMES, add: add, t: function (s) { return tr(s); }, msg: msg, lang: function () { return cur; }, set: set,
    onChange: function (f) { listeners.push(f); }, _tr: tr
  };
  root.TaloricI18n = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  if (doc) {
    // 한국어가 아니면 표를 바로 이어서 불러온다(이 스크립트 다음 줄이 읽히기 전에 실행되어서 첫 화면부터 그 언어다)
    if (cur !== 'ko' && doc.readyState === 'loading') doc.write('<script src="js/i18n/' + cur + '.js"><\/script>');
    else if (cur !== 'ko') load(cur, function () { rescan(); });
    doc.documentElement.setAttribute('lang', cur);
    start();
    doc.addEventListener('DOMContentLoaded', function () { if (cur !== 'ko') walk(doc.documentElement); bind(); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
