/* 아이콘 창: 지금 보는 사이트를 허용/해제하고, 허용한 사이트 목록을 보고, 하던 일을 중단한다. 허용은 이 창의 단추를 누를 때만 된다. */
'use strict';
var cur = document.getElementById('cur'), list = document.getElementById('list'), BLOCKED = ['taloric.frenchfries777.com', 'tlrc.frenchfries777.com', 'chromewebstore.google.com', 'chrome.google.com'];
function el(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
function btn(text, fn) { var b = el('button', text, 'b'); b.type = 'button'; b.addEventListener('click', fn); return b; }
function hosts() { return chrome.storage.local.get('hosts').then(function (o) { return o.hosts || []; }); }
function drop(h) { return hosts().then(function (l) { return chrome.storage.local.set({ hosts: l.filter(function (x) { return x !== h; }) }); }).then(function () { return chrome.permissions.remove({ origins: ['https://' + h + '/*'] }).catch(function () {}); }).then(render); }
function add(h) { return chrome.permissions.request({ origins: ['https://' + h + '/*'] }).then(function (ok) { if (!ok) return; return hosts().then(function (l) { if (l.indexOf(h) < 0) l.push(h); return chrome.storage.local.set({ hosts: l }); }); }).then(render); }
function render() {
  Promise.all([hosts(), chrome.tabs.query({ active: true, currentWindow: true })]).then(function (r) {
    var l = r[0], t = r[1][0], h = '';
    try { var u = new URL(t && t.url); if (u.protocol === 'https:') h = u.hostname.toLowerCase(); } catch (e) { h = ''; }
    cur.textContent = '';
    if (h && BLOCKED.indexOf(h) < 0) {
      var row = el('li'); row.appendChild(el('span', h));
      row.appendChild(l.indexOf(h) >= 0 ? btn('해제', function () { drop(h); }) : btn('허용', function () { add(h); }));
      var ul = el('ul'); ul.appendChild(row); cur.appendChild(ul);
    }
    list.textContent = '';
    l.filter(function (x) { return x !== h; }).forEach(function (x) { var row = el('li'); row.appendChild(el('span', x)); row.appendChild(btn('해제', function () { drop(x); })); list.appendChild(row); });
  });
}
document.getElementById('stop').addEventListener('click', function () { chrome.runtime.sendMessage({ from: 'popup', op: 'stopAll' }).then(function () { window.close(); }); });
render();
