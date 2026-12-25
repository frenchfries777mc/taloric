/* 앱을 닫아도 오는 알림(웹 푸시)의 화면 쪽. 설정 스위치도 설명 글도 없다: 알림을 부탁하는 일(감시·예약·지켜보기)을 만든 바로 그때
   브라우저의 알림 허용 창이 한 번 뜨고, 허용하면 이 기기가 서버에 등록된다. 끄는 것도 브라우저의 사이트 알림 설정에서 한다.
   - TaloricPush.ensure(): 감시·예약·지켜보기를 만든 뒤 부른다. 허용 창이 뜬 적이 7일 안이면 다시 묻지 않는다.
   - 이미 허용한 브라우저는 로그인할 때 조용히 등록만 다시 맞춘다(다른 계정으로 바뀐 기기, 새 열쇠 등).
   - 알림을 누르면 sw.js 가 이 창에 알림함을 열라고 알리거나(?inbox=1 로 새 창을 열기도 한다) 여기서 연다.
   서버 길: /connections/pushkey(공개 열쇠), pushsub(등록), pushoff(해제). 아이폰은 홈 화면에 설치한 앱에서만 알림 허용이 가능하다(브라우저 탭에서는 아무 일도 하지 않는다). */
(function (root) {
  'use strict';
  var ASK_KEY = 'taloric.v1.pushAsked', SYNC_KEY = 'taloric.v1.pushSync', OFF_KEY = 'taloric.v1.pushOff', WEEK = 7 * 24 * 3600 * 1000;

  function b64uToBytes(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var r = atob(s), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* 저장이 막혀도 그대로 간다 */ } return null; }
  var pure = { b64uToBytes: b64uToBytes, due: function (asked, now) { return !(asked && now - asked < WEEK); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof document === 'undefined') return;

  var nav = root.navigator, A = root.TaloricAuth;
  function supported() { return !!(nav && nav.serviceWorker && root.PushManager && root.Notification && A); }
  function signedIn() { return !!(A && A.state && A.state().signedIn); }
  function post(path, body) { var O = root.TaloricOps; return O && O.post ? O.post(path, body) : Promise.reject(new Error('noops')); }
  var busy = null;
  function userOff() { return store(OFF_KEY) === '1'; }   // 설정에서 이 기기 알림을 끈 사람: 허용 창도 다시 띄우지 않고 등록도 다시 하지 않는다

  // 이 기기를 서버에 등록한다(허용된 상태에서만 부른다)
  function sync() {
    if (userOff()) return Promise.resolve();
    if (busy) return busy;
    busy = nav.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) {
        if (sub) return sub;
        return post('pushkey', {}).then(function (r) {
          if (r.s !== 200 || !r.j || !r.j.key) return null;
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(r.j.key) });
        });
      });
    }).then(function (sub) {
      if (!sub) return;
      var j = sub.toJSON(), mark = (j.endpoint || '') + '|' + new Date().toISOString().slice(0, 10);   // 같은 기기는 하루에 한 번만 알린다
      if (store(SYNC_KEY) === mark) return;
      return post('pushsub', { endpoint: j.endpoint, keys: j.keys }).then(function (r) { if (r.s === 200 && r.j && r.j.ok) store(SYNC_KEY, mark); });
    }).catch(function () { /* 등록이 안 돼도 사이트는 그대로 쓴다 */ }).then(function () { busy = null; });
    return busy;
  }

  function ask() {
    store(ASK_KEY, String(Date.now()));
    var p; try { p = root.Notification.requestPermission(); } catch (e) { return Promise.resolve(); }
    return Promise.resolve(p).then(function (perm) { if (perm === 'granted') return sync(); }, function () { /* 창을 못 띄우면 다음에 */ });
  }

  function ensure() {
    if (!supported() || !signedIn() || userOff()) return;
    var perm = root.Notification.permission;
    if (perm === 'granted') { sync(); return; }
    if (perm !== 'default' || !pure.due(Number(store(ASK_KEY)) || 0, Date.now())) return;
    var act = nav.userActivation;
    if (act && act.isActive) { ask(); return; }
    // 사용자가 방금 누른 게 아니면(채팅으로 건 지켜보기처럼 답이 늦게 오는 경우) 다음 한 번 누를 때 묻는다
    var once = function () { root.removeEventListener('pointerdown', once, true); root.removeEventListener('keydown', once, true); ask(); };
    root.addEventListener('pointerdown', once, true); root.addEventListener('keydown', once, true);
  }

  // 설정 화면용: 이 기기 상태, 켜기, 끄기
  function status() {
    if (!supported()) return Promise.resolve('none');
    var perm = root.Notification.permission;
    if (perm === 'denied') return Promise.resolve('blocked');
    if (perm !== 'granted' || userOff()) return Promise.resolve('off');
    return nav.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) { return sub ? 'on' : 'off'; }, function () { return 'off'; });
  }
  function enable() {
    store(OFF_KEY, '0'); store(SYNC_KEY, '');
    if (!supported()) return Promise.resolve('none');
    var p; try { p = root.Notification.requestPermission(); } catch (e) { return Promise.resolve('off'); }
    return Promise.resolve(p).then(function (perm) { return perm === 'granted' ? sync().then(status) : status(); }, function () { return status(); });
  }
  function disable() {
    store(OFF_KEY, '1');
    if (!supported()) return Promise.resolve('none');
    return nav.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) {
        if (!sub) return;
        var ep = sub.endpoint;
        return sub.unsubscribe().then(function () { return post('pushoff', { endpoint: ep }); });
      });
    }).catch(function () { /* 해제가 안 돼도 이 기기는 다시 등록하지 않는다 */ }).then(status);
  }

  // 알림함 열기: 알림을 누르고 들어왔을 때(?inbox=1)와 열려 있던 창에 알림이 왔을 때
  function openInbox() {
    var tries = 0, t = setInterval(function () {
      tries++;
      if ((root.TaloricWatch && root.TaloricWatch.open('inbox')) || tries > 30) clearInterval(t);
    }, 500);
  }
  try {
    var u = new URL(root.location.href);
    if (u.searchParams.get('inbox') === '1') { u.searchParams.delete('inbox'); root.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); openInbox(); }
  } catch (e) { /* 주소를 못 읽어도 그대로 */ }
  if (nav && nav.serviceWorker) nav.serviceWorker.addEventListener('message', function (e) {
    var d = e && e.data; if (!d || d.type !== 'taloric-push') return;
    if (d.open) openInbox(); else if (root.TaloricWatch && root.TaloricWatch.reload) root.TaloricWatch.reload();   // 보고 있는 창은 알림함 숫자만 새로 읽는다
  });

  if (A && A.onChange) A.onChange(function (s) { if (s && s.signedIn && supported() && root.Notification.permission === 'granted') sync(); });
  if (supported() && signedIn() && root.Notification.permission === 'granted') sync();

  root.TaloricPush = { ensure: ensure, sync: sync, status: status, enable: enable, disable: disable, pure: pure };
})(typeof window !== 'undefined' ? window : globalThis);
