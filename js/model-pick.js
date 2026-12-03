/* 입력창의 모델 고르기. 채팅 답을 어느 Taloric 모델이 쓸지 사용자가 고른다(Taloric Metis 1.0 / Taloric Fledge 1.0). (TaloricModelPick)
   고른 값은 이 브라우저에 저장하고(다른 환경설정과 같은 방식), 기본은 Metis 다. 글자는 전부 textContent 로만 넣는다. */
(function (root) {
  'use strict';
  var KEY = 'taloric.chatModel';
  var MODELS = [{ id: 'metis', name: 'Taloric Metis 1.0' }, { id: 'fledge', name: 'Taloric Fledge 1.0' }];
  function read() { try { return root.localStorage.getItem(KEY); } catch (e) { return null; } }
  var cur = read() === 'fledge' ? 'fledge' : 'metis';
  function get() { return cur; }
  function nameOf(id) { for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) return MODELS[i].name; return MODELS[0].name; }
  function set(id) {
    cur = id === 'fledge' ? 'fledge' : 'metis';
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
    btn.title = nameOf(cur);
    btn.setAttribute('aria-label', '모델 고르기: ' + nameOf(cur));
    var rows = panel.querySelectorAll('[data-model]');
    for (var i = 0; i < rows.length; i++) { var on = rows[i].getAttribute('data-model') === cur; rows[i].setAttribute('aria-checked', on ? 'true' : 'false'); rows[i].classList.toggle('on', on); }
  }
  function close() { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  function open() { panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); var on = panel.querySelector('.on'); if (on) on.focus(); }
  MODELS.forEach(function (m) {
    var b = doc.createElement('button');
    b.type = 'button'; b.className = 'mp-opt'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('data-model', m.id); b.textContent = m.name;
    b.addEventListener('click', function () { set(m.id); close(); btn.focus(); });
    panel.appendChild(b);
  });
  btn.addEventListener('click', function () { if (panel.hidden) open(); else close(); });
  doc.addEventListener('click', function (e) { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) close(); });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { close(); btn.focus(); } });
  paint();
})(typeof window !== 'undefined' ? window : this);
