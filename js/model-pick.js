/* 입력창의 모델 고르기. 채팅 답을 어느 Taloric 모델이 쓸지 사용자가 고른다(이름과 버전은 js/model-versions.js 에서 온다). (TaloricModelPick)
   같은 팝업 아래쪽에 말투(인격) 7가지도 고른다(js/persona.js). 단추는 늘리지 않는다.
   고른 값은 이 브라우저에 저장하고(다른 환경설정과 같은 방식), 기본은 Metis 다. 글자는 전부 textContent 로만 넣는다. */
(function (root) {
  'use strict';
  var KEY = 'taloric.chatModel';
  var MV = root.TaloricModelVersions || (typeof require === 'function' ? require('./model-versions.js') : null);
  var MODELS = ['metis', 'fledge', 'finch'].map(function (id) { return { id: id, name: MV.name(id) }; });
  function read() { try { return root.localStorage.getItem(KEY); } catch (e) { return null; } }
  function valid(id) { return id === 'fledge' || id === 'finch' ? id : 'metis'; }
  var cur = valid(read());
  function get() { return cur; }
  function nameOf(id) { for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) return MODELS[i].name; return MODELS[0].name; }
  function set(id) {
    cur = valid(id);
    try { root.localStorage.setItem(KEY, cur); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ }
    paint();
  }
  var api = { get: get, set: set, name: function () { return nameOf(cur); }, models: MODELS };
  root.TaloricModelPick = api;

  var doc = root.document;
  if (!doc) return;
  var btn = doc.getElementById('modelBtn'), panel = doc.getElementById('modelPanel');
  if (!btn || !panel) return;
  function paint() {
    if (!btn || !panel) return;   // 화면이 없는 곳(시험)에서는 그릴 것이 없다
    var PE = root.TaloricPersona, label = nameOf(cur) + (PE && PE.get() !== 'lunes' ? ' · ' + PE.meta().day : '');
    btn.title = label;
    btn.setAttribute('aria-label', '모델과 말투 고르기: ' + label);
    var rows = panel.querySelectorAll('[data-model]');
    for (var i = 0; i < rows.length; i++) { var on = rows[i].getAttribute('data-model') === cur; rows[i].setAttribute('aria-checked', on ? 'true' : 'false'); rows[i].classList.toggle('on', on); }
    var prs = panel.querySelectorAll('[data-persona]');
    for (var j = 0; j < prs.length; j++) { var pon = !!PE && prs[j].getAttribute('data-persona') === PE.get(); prs[j].setAttribute('aria-checked', pon ? 'true' : 'false'); prs[j].classList.toggle('on', pon); }
  }
  function close() { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  // 단추 바로 위에 붙이고, 화면 옆으로 나가지 않게 한다. 입력창 줄(.pill) 위로 8px 띄운다.
  function place() {
    var box = panel.offsetParent || panel.parentNode, pill = btn.parentNode, cb = box.getBoundingClientRect(), bb = btn.getBoundingClientRect(), pb = pill.getBoundingClientRect();
    var left = bb.left - cb.left - 4, max = cb.width - panel.offsetWidth - 12;
    panel.style.left = Math.max(12, Math.min(left, max)) + 'px';
    panel.style.bottom = (cb.bottom - pb.top + 8) + 'px';
  }
  function open() { panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); place(); var on = panel.querySelector('.on'); if (on) on.focus(); }
  MODELS.forEach(function (m) {
    var b = doc.createElement('button');
    b.type = 'button'; b.className = 'mp-opt'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('data-model', m.id); b.textContent = m.name;
    b.addEventListener('click', function () { set(m.id); close(); btn.focus(); });
    panel.appendChild(b);
  });
  if (root.TaloricPersona) {
    var hr = doc.createElement('div'); hr.className = 'mp-sep'; hr.setAttribute('role', 'separator'); panel.appendChild(hr);
    root.TaloricPersona.list.forEach(function (p) {
      var b = doc.createElement('button');
      b.type = 'button'; b.className = 'mp-opt'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('data-persona', p.id); b.title = p.name;
      b.textContent = p.day;   // 팝업에는 요일 이름과 그 오른쪽 짧은 설명이 보인다(마우스를 올리면 이름이 뜬다)
      if (p.desc) { var d = doc.createElement('span'); d.className = 'mp-desc'; d.textContent = p.desc; b.appendChild(d); }
      b.addEventListener('click', function () { root.TaloricPersona.set(p.id); paint(); close(); btn.focus(); });
      panel.appendChild(b);
    });
  }
  btn.addEventListener('click', function () { if (panel.hidden) open(); else close(); });
  doc.addEventListener('click', function (e) { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) close(); });
  doc.addEventListener('keydown', function (e) {
    if (panel.hidden) return;
    if (e.key === 'Escape') { close(); btn.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      var rows = [].slice.call(panel.querySelectorAll('[data-model], [data-persona]')), i = rows.indexOf(doc.activeElement);
      i = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i < 0 ? rows.length - 1 : (i + rows.length - 1) % rows.length);
      rows[i].focus(); e.preventDefault();
    }
  });
  root.addEventListener('resize', function () { if (!panel.hidden) place(); });
  paint();
})(typeof window !== 'undefined' ? window : this);
