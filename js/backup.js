/* 덮어쓰기 전의 옛 파일을 서버(Cloudflare R2, worker/backup)에 맡기고 되찾는다. 로그인했을 때만 쓴다. (TaloricBackup)
   서버에 오르는 것은 AI가 덮어쓰려는 파일의 옛 내용뿐이고, 30일 뒤에 지워진다. */
(function () {
  'use strict';
  var cfg = window.TALORIC_CONFIG || {};

  function base() { return String(cfg.backupUrl || '').replace(/\/$/, ''); }
  function available() { return !!(base() && window.TaloricAuth && window.TaloricAuth.state().signedIn); }

  function call(method, path, body) {
    return window.TaloricAuth.token().then(function (t) {
      if (!t) throw new Error('login');
      var opt = { method: method, headers: { authorization: 'Bearer ' + t } };
      if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
      return fetch(base() + path, opt);
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('http ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  window.TaloricBackup = {
    available: available,
    put: function (o) { return call('POST', '/v1/backups', { folder: o.folder, path: o.path, content: o.content, bom: !!o.bom }).then(function (j) { return j.id; }); },
    get: function (id) { return call('GET', '/v1/backups/' + encodeURIComponent(id)); },
    list: function () { return call('GET', '/v1/backups').then(function (j) { return j.items || []; }); },
    remove: function (id) { return call('DELETE', '/v1/backups/' + encodeURIComponent(id)); },
    removeAll: function () { return call('DELETE', '/v1/backups'); }
  };
})();
