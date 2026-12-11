/* 새 사이트를 처음 조작하려 할 때 background.js 가 여는 허용 창. 여기서 「허용하고 시작」을 눌러야 그 사이트가 허용 목록에 들어간다(이 승인이 그 일의 시작 승인도 겸한다). */
'use strict';
var q = new URLSearchParams(location.search), host = String(q.get('host') || '').toLowerCase(), token = String(q.get('token') || '');
document.getElementById('host').textContent = host;
document.getElementById('goal').textContent = '「' + String(q.get('goal') || '').slice(0, 300) + '」';
var ok = document.getElementById('ok'), no = document.getElementById('no');
function send(v) { return chrome.runtime.sendMessage({ from: 'allow', token: token, ok: v }).catch(function () {}); }
ok.addEventListener('click', function () {
  if (!/^[a-z0-9.-]+$/.test(host)) return;
  ok.disabled = no.disabled = true;
  chrome.permissions.request({ origins: ['https://' + host + '/*'] }).then(function (granted) {
    if (!granted) return send(false);
    return chrome.storage.local.get('hosts').then(function (o) {
      var l = (o.hosts || []).filter(function (h) { return h !== host; }); l.push(host);
      return chrome.storage.local.set({ hosts: l });
    }).then(function () { return send(true); });
  }).catch(function () { send(false); });
});
no.addEventListener('click', function () { send(false); });
