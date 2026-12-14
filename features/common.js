/* 세 시안이 같이 쓰는 도우미: 언어 고르기(Taloric 과 같은 taloric.lang 값), 글 꺼내기, 픽셀 아이콘, 표시 딱지 */
window.TLC = (function () {
  var L = ['ko', 'en', 'es', 'ja', 'fr'];
  function pick() {
    try { var v = localStorage.getItem('taloric.lang'); if (L.indexOf(v) >= 0) return v; } catch (e) {}
    var n = (navigator.language || 'ko').slice(0, 2).toLowerCase();
    return L.indexOf(n) >= 0 ? n : 'en';
  }
  var lang = pick();
  function t(a) { return (a && (a[L.indexOf(lang)] || a[0])) || ''; }
  function ui(k, n) { var s = t(TL.ui[k]); return n == null ? s : s.replace('{n}', n); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function set(l) { if (L.indexOf(l) < 0) return; lang = l; try { localStorage.setItem('taloric.lang', l); } catch (e) {} document.documentElement.lang = l; }
  var COL = { g: 'var(--px-g,#22b14c)', l: 'var(--px-l,#b5e61d)', k: 'var(--px-k,#000)' };
  function icon(id, cls) {
    var rows = TL.icons[id] || [], r = '';
    rows.forEach(function (row, y) {
      for (var x = 0; x < row.length; x++) { var c = COL[row[x]]; if (c) r += '<rect x="' + x + '" y="' + y + '" width="1.02" height="1.02" fill="' + c + '"/>'; }
    });
    return '<svg class="' + (cls || 'px') + '" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">' + r + '</svg>';
  }
  function badge(b) { return b ? '<span class="bd bd-' + b + '">' + esc(ui(b)) + '</span>' : ''; }
  function langSelect(id) {
    return '<label class="lang"><span class="vh">' + esc(ui('lang')) + '</span><select id="' + id + '">' +
      TL.langs.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === lang ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>';
  }
  document.documentElement.lang = lang;
  return { t: t, ui: ui, esc: esc, set: set, icon: icon, badge: badge, langSelect: langSelect, get lang() { return lang; } };
})();
