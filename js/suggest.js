/* 서고 자동완성: 입력창에 두세 글자 치면 서고 글 제목이 위에 작은 목록으로 뜬다. 고르면 그 글 이름이 질문에 들어간다.
   Worker 의 /suggest 를 부른다(AI 없이 제목 글자 일치). config.js 의 knowledgeUrl 이 비어 있으면 아무것도 안 한다.
   목록이 떠 있을 때만 ↑ ↓ Tab Enter Esc 를 가로챈다. 아무것도 고르지 않은 Enter 는 그대로 보내기다. */
(function (root) {
  'use strict';
  var DELAY = 220, MAX_LEN = 60, cache = {};

  function cfgUrl() { var c = root.TALORIC_CONFIG || {}; return String(c.knowledgeUrl || '').replace(/\/+$/, ''); }
  // 넣을 글: "비콘폴(Beaconfall)" + "6. 몬스터" → "비콘폴(Beaconfall) 몬스터" (앞의 순서 번호는 뗀다)
  function pickText(it) { return (String(it.group || '') + (it.label ? ' ' + String(it.label).replace(/^\d+\.\s*/, '') : '')).trim(); }
  // 질문 끝의 찾은 말(term)을 고른 글로 바꾼다. 끝에서 못 찾으면 통째로 바꾼다.
  function merge(value, term, text) {
    var v = String(value), t = String(term || '').trim();
    var i = t ? v.toLowerCase().lastIndexOf(t.toLowerCase()) : -1;
    var head = i >= 0 && v.slice(i + t.length).trim() === '' ? v.slice(0, i) : '';
    return head + text + ' ';
  }
  function show(value) { var v = String(value || ''); return v.length >= 2 && v.length <= MAX_LEN && v.indexOf('\n') < 0 && v.charAt(0) !== '/'; }

  function init() {
    var input = document.getElementById('input'), composer = document.getElementById('composer');
    if (!input || !composer || !cfgUrl()) return;
    var panel = document.createElement('div');
    panel.className = 'sug-panel'; panel.id = 'sugPanel'; panel.setAttribute('role', 'listbox'); panel.setAttribute('aria-label', '서고 글'); panel.hidden = true;
    composer.appendChild(panel);
    var items = [], term = '', active = -1, timer = 0, ctrl = null, seq = 0;

    function close() { panel.hidden = true; panel.textContent = ''; items = []; active = -1; input.removeAttribute('aria-expanded'); }
    function mark() {
      Array.prototype.forEach.call(panel.children, function (el, i) { el.setAttribute('aria-selected', i === active ? 'true' : 'false'); el.classList.toggle('on', i === active); });
    }
    function pick(i) {
      var it = items[i]; if (!it) return;
      var t = term; close();
      input.value = merge(input.value, t, pickText(it));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* 선택을 못 옮겨도 입력은 된다 */ }
    }
    function render(list, t) {
      panel.textContent = '';
      items = list; term = t; active = -1;
      list.forEach(function (it, i) {
        var row = document.createElement('div');
        row.className = 'sug-row'; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', 'false');
        var a = document.createElement('span'); a.className = 'sug-main'; a.textContent = it.group || it.title;
        row.appendChild(a);
        if (it.label) { var b = document.createElement('span'); b.className = 'sug-sub'; b.textContent = it.label; row.appendChild(b); }
        row.addEventListener('mousedown', function (e) { e.preventDefault(); pick(i); });   // 입력창이 포커스를 잃기 전에 고른다
        panel.appendChild(row);
      });
      panel.hidden = !list.length;
      if (list.length) input.setAttribute('aria-expanded', 'true');
    }
    function ask(value) {
      var key = value.trim().toLowerCase();
      if (cache[key]) { render(cache[key].items, cache[key].term); return; }
      if (ctrl) ctrl.abort();
      ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var my = ++seq;
      fetch(cfgUrl() + '/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: value.trim() }), signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.ok ? r.json() : { items: [] }; })
        .then(function (j) {
          if (my !== seq || input.value.trim().toLowerCase() !== key) return;   // 그 사이 글이 바뀌었으면 버린다
          var list = j && Array.isArray(j.items) ? j.items.filter(function (x) { return x && typeof x.title === 'string'; }).slice(0, 4) : [];
          cache[key] = { items: list, term: String(j && j.term || value.trim()) };
          render(list, cache[key].term);
        })
        .catch(function () { /* 목록이 안 떠도 질문은 그대로 된다 */ });
    }
    input.addEventListener('input', function () {
      clearTimeout(timer);
      if (!show(input.value)) { seq++; close(); return; }
      timer = setTimeout(function () { ask(input.value); }, DELAY);
    });
    input.addEventListener('blur', function () { clearTimeout(timer); seq++; close(); });
    composer.addEventListener('keydown', function (e) {
      if (e.target !== input || panel.hidden || e.isComposing || e.keyCode === 229) return;
      var k = e.key, n = items.length;
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); active = k === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1); mark(); }
      else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (k === 'Tab' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); pick(active < 0 ? 0 : active); }
      else if (k === 'Enter' && !e.shiftKey && active >= 0) { e.preventDefault(); e.stopPropagation(); pick(active); }
    }, true);
    composer.addEventListener('submit', function () { clearTimeout(timer); seq++; close(); });
  }

  var api = { pickText: pickText, merge: merge, show: show };
  root.TaloricSuggest = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
