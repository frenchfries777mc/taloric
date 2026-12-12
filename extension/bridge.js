/* Taloric 페이지 ↔ 확장 다리. Taloric 주소(manifest 의 matches)에서만 돈다.
   페이지가 window.postMessage 로 {taloricExt:1, dir:'req', id, op, ...} 를 보내면 확장 배경(background.js)에 넘기고 답을 {dir:'res', id, ...} 로 돌려준다.
   허용 목록, 승인, 중단은 배경과 대상 탭의 화면이 직접 쥐고 있어서, 여기서는 모양만 거르고 전달만 한다. */
(function () {
  'use strict';
  if (window.__taloricBridge) return;
  window.__taloricBridge = 1;
  var OPS = { ping: 1, begin: 1, snap: 1, act: 1, end: 1 };
  function post(o) { window.postMessage(Object.assign({ taloricExt: 1 }, o), location.origin); }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n) : ''; }
  window.addEventListener('message', function (e) {
    if (e.source !== window || e.origin !== location.origin) return;
    var d = e.data;
    if (!d || d.taloricExt !== 1 || d.dir !== 'req' || typeof d.id !== 'number' || !OPS[d.op]) return;
    var msg = { from: 'taloric', op: d.op, sid: str(d.sid, 40), goal: str(d.goal, 300), url: str(d.url, 500), text: str(d.text, 300) };
    if (typeof d.sn === 'number') msg.sn = d.sn;
    if (d.a && typeof d.a === 'object') msg.a = { do: str(d.a.do, 12), n: typeof d.a.n === 'number' ? d.a.n : -1, text: str(d.a.text, 500), key: str(d.a.key, 12), dir: str(d.a.dir, 8), url: str(d.a.url, 500) };
    msg.say = str(d.say, 60); msg.risk = d.risk === true;
    var done = false;
    function res(r) { if (done) return; done = true; post(Object.assign({ dir: 'res', id: d.id }, r && typeof r === 'object' ? r : { ok: false, err: 'ext' })); }
    try { chrome.runtime.sendMessage(msg).then(res, function () { res({ ok: false, err: 'ext' }); }); } catch (x) { res({ ok: false, err: 'ext' }); }
  });
  post({ dir: 'hello', v: chrome.runtime.getManifest().version });
})();
