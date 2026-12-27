/* 연결 페이지(connect.html): 연결이 필요한 서비스를 한 줄씩 보여 준다. 줄은 이름, 상태 한 줄, 단추 하나(연결 또는 해제). 설정 스위치도 설명 글도 없다.
   설계: /taloric-connectors/design.md §0.1. 서비스마다 「어댑터」 하나가 줄을 맡는다: { id, name, order, needLogin, status(), connect(ui), disconnect() }.
   다른 서비스(FF777, Supabase, Cloudflare …)는 TaloricConnect.register({...}) 로 줄을 더하고, Worker 에 등록된 토큰 서비스는 /connections/list 의 available 로 줄이 자동으로 생긴다
   (토큰 만드는 주소는 TaloricConnect.serviceInfo[서비스] = { tokenUrl } 로 알려 준다).
   사용자가 쓴 글과 서버가 준 글은 항상 textContent 로만 넣는다. 키와 토큰은 입력 칸 밖에 보이지 않고, 연결한 뒤 칸을 비운다. */
(function (root) {
  'use strict';
  var doc = root.document;
  var A = function () { return root.TaloricAuth; };
  var $ = function (id) { return doc.getElementById(id); };
  var adapters = [], serviceInfo = { supabase: { name: 'Supabase', order: 21, tokenUrl: 'https://supabase.com/dashboard/account/tokens' }, cloudflare: { name: 'Cloudflare', order: 22, tokenUrl: 'https://dash.cloudflare.com/profile/api-tokens' }, huggingface: { name: 'Hugging Face', order: 23, tokenUrl: 'https://huggingface.co/settings/tokens/new?tokenType=fineGrained' }, notion: { name: 'Notion', order: 24, tokenUrl: 'https://www.notion.so/profile/integrations' }, google: { name: 'Google', order: 32, tokenUrl: 'https://developers.google.com/oauthplayground/', keyLabel: '클라이언트ID:클라이언트시크릿:리프레시토큰 (콜론으로 이어서)' }, deepl: { name: 'DeepL', order: 30, tokenUrl: 'https://www.deepl.com/your-account/keys', keyLabel: 'DeepL API 인증 키' }, papago: { name: 'Papago', order: 31, tokenUrl: 'https://www.ncloud.com/product/aiService/papagoTranslation', keyLabel: '클라이언트ID:시크릿 (콜론으로 이어서)' }, steam: { name: 'Steam', order: 27, tokenUrl: 'https://steamcommunity.com/dev/apikey', keyLabel: 'Steam ID 17자리 또는 프로필 주소 (키가 있으면 API키:Steam ID)' }, youtube: { name: 'YouTube', order: 28, tokenUrl: 'https://console.cloud.google.com/apis/credentials', keyLabel: 'YouTube Data API 키 (없어도 자막 요약은 돼요)' }, discord: { name: 'Discord', order: 29, tokenUrl: 'https://support.discord.com/hc/articles/228383668', keyLabel: '웹훅 주소 (채널 설정 > 연동 > 웹후크)' }, dropbox: { name: 'Dropbox', order: 26, tokenUrl: 'https://www.dropbox.com/developers/apps', keyLabel: '액세스 토큰 (또는 앱키:앱시크릿:리프레시토큰)' }, kaggle: { name: 'Kaggle', order: 25, tokenUrl: 'https://www.kaggle.com/settings', keyLabel: 'kaggle.json 내용 그대로 (또는 사용자이름:키)' }, spotify: { name: 'Spotify', order: 33, oauthOnly: true }, slack: { name: 'Slack', order: 37, oauthOnly: true }, todoist: { name: 'Todoist', order: 38, oauthOnly: true }, solvedac: { name: 'solved.ac', order: 44, group: 'name', plain: true, keyLabel: 'solved.ac 아이디' }, codeforces: { name: 'Codeforces', order: 45, group: 'name', plain: true, keyLabel: 'Codeforces 핸들' }, anilist: { name: 'AniList', order: 46, group: 'name', plain: true, keyLabel: 'AniList 사용자 이름' }, opendota: { name: 'OpenDota', order: 47, group: 'name', plain: true, keyLabel: 'Steam 친구 코드 또는 Steam64 번호 (숫자)' }, speedrun: { name: 'Speedrun.com', order: 48, group: 'name', plain: true, keyLabel: 'Speedrun.com 이름' }, devto: { name: 'Dev.to', order: 49, group: 'name', plain: true, keyLabel: 'Dev.to 사용자 이름' }, lemmy: { name: 'Lemmy', order: 50, group: 'name', plain: true, keyLabel: '이름@서버 (예: name@lemmy.world)' }, chesscom: { name: 'Chess.com', order: 40, group: 'name', plain: true, keyLabel: 'Chess.com 아이디' }, lichess: { name: 'Lichess', order: 41, group: 'name', plain: true, keyLabel: 'Lichess 아이디' }, bluesky: { name: 'Bluesky', order: 42, group: 'name', plain: true, keyLabel: 'Bluesky 핸들 (예: name.bsky.social)' }, mastodon: { name: 'Mastodon', order: 43, group: 'name', plain: true, keyLabel: '이름@서버 (예: name@mastodon.social)' }, notepia: { name: 'Notepia', order: 12, group: 'login', oneClick: true } }, started = false, lastFocus = null, dlgState = null;
  // 로그인+허용(OAuth) 연결에 쓰는 것: 서비스별 「앱 만들기」 주소(관리자가 앱 정보를 한 번 넣을 때 창의 링크)와 상태
  var oauthOf = {}, isAdmin = false, ST_KEY = 'taloric.v1.oaSt', DONE_KEY = 'taloric.v1.oaDone', ACK_KEY = 'taloric.v1.oaAck', ST_TTL = 10 * 60 * 1000;
  var APP_URL = { notion: 'https://www.notion.so/profile/integrations', dropbox: 'https://www.dropbox.com/developers/apps', discord: 'https://discord.com/developers/applications', google: 'https://console.cloud.google.com/apis/credentials', spotify: 'https://developer.spotify.com/dashboard', slack: 'https://api.slack.com/apps', todoist: 'https://developer.todoist.com/appconsole.html' };
  Object.keys(APP_URL).forEach(function (k) { if (serviceInfo[k]) serviceInfo[k].appUrl = APP_URL[k]; });

  function cfg() { return root.TALORIC_CONFIG || {}; }
  function base() { return String(cfg().knowledgeUrl || '').replace(/\/+$/, ''); }
  function signedIn() { var a = A(); return !!(a && a.state && a.state().signedIn); }
  // 서버(지식 Worker)의 /connections/* 를 로그인 토큰으로 부른다. 돌려주는 값: { s, j }
  function call(path, body) {
    var a = A();
    return (a && a.token ? a.token() : Promise.resolve('')).then(function (t) {
      if (!t || !base()) { var e = new Error('login'); e.code = 'login'; throw e; }
      return root.fetch(base() + '/connections/' + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(body || {}) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j || {} }; }); });
  }

  // 서버(지식 Worker)의 /web/* 를 로그인 토큰으로 부른다(전용 계정). 돌려주는 값: { s, j }
  function webCall(op, body) {
    var a = A();
    return (a && a.token ? a.token() : Promise.resolve('')).then(function (t) {
      if (!t || !base()) { var e = new Error('login'); e.code = 'login'; throw e; }
      return root.fetch(base() + '/web/' + op, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(body || {}) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j || {} }; }); });
  }

  // ---------- 어댑터 ----------
  function register(a) {
    if (!a || !a.id || typeof a.status !== 'function') return;
    adapters = adapters.filter(function (x) { return x.id !== a.id; });
    adapters.push({ id: String(a.id), name: String(a.name || a.id), order: a.order == null ? 50 : a.order, needLogin: !!a.needLogin, status: a.status, connect: a.connect, disconnect: a.disconnect, confirmDisconnect: a.confirmDisconnect });
    adapters.sort(function (x, y) { return x.order - y.order; });
    if (started) render();
  }
  function builtin() {
    var GH = root.TaloricGitHub, ghSetup = false;   // 앱이 없을 때(관리자만 보임) 누르면 앱 만들기. 팝업이 막히지 않게 누르는 순간엔 기다리지 않는다
    if (GH) register({
      id: 'github', name: 'GitHub', order: 10, needLogin: true,
      status: function () { return GH.status().then(function (s) { if (!s || s.anon || (!s.configured && !s.admin)) return { hidden: true }; ghSetup = !s.configured; return { linked: !!s.linked, sub: !s.configured ? '앱을 아직 만들지 않았어요' : s.linked ? '연결됨 · ' + s.login : '연결 안 됨' }; }); },
      connect: function (ui) { var ok = ghSetup ? GH.startSetup(ui.say) : GH.startConnect(ui.say); if (!ok) return ui.say('새 탭을 열지 못했어요. 팝업을 허용해 주세요.'); GH.onDone(function () { render(); }); },
      disconnect: function () { return GH.unlink(); }
    });
    var K = root.TaloricAIKey;
    if (K) K.PROVIDERS.forEach(function (p, i) {
      register({
        id: 'ai-' + p.id, name: p.name + ' 키', order: 30 + i,
        status: function () { var it = K.list().filter(function (x) { return x.provider === p.id; })[0]; return Promise.resolve(it ? { linked: true, sub: '연결됨 · …' + it.last4 + (it.model && it.model !== p.model ? ' · ' + it.model : '') } : { linked: false, sub: '연결 안 됨' }); },
        connect: function () { openDialog({ title: p.name + ' 키 연결', keyLabel: 'API 키', model: p.model || '', needModel: true, submit: function (v) { return K.save(p.id, v.key, v.model).then(function (r) { return r.ok ? { ok: true } : { error: keyError(r.error) }; }); } }); },
        disconnect: function () { return K.remove(p.id); }
      });
    });
  }
  function keyError(c) { return { key: '키가 맞지 않아요.', model: '모델 이름을 확인해 주세요.', net: '인터넷 연결이 끊겼어요.', store: '이 브라우저에 키를 저장하지 못했어요.', rejected: '연결하지 못했어요. 토큰을 확인해 주세요.', token: '토큰 모양이 맞지 않아요.', login: '먼저 로그인해 주세요.' }[c] || '연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'; }

  // Worker 가 연결을 받는 서비스는 목록에서 알아내 어댑터로 만든다(이미 같은 id 가 있으면 그것을 쓴다)
  var serverRows = {};
  function loadServer() {
    if (!signedIn()) { serverRows = {}; return Promise.resolve(); }
    return call('list', {}).then(function (r) {
      if (r.s !== 200) return;
      var items = {}; (r.j.items || []).forEach(function (it) { items[it.service] = it; });
      serverRows = items; isAdmin = !!r.j.admin; oauthOf = {};
      (r.j.available || []).forEach(function (av) { if (av.oauth === 'ready' || av.oauth === 'setup') oauthOf[av.service] = av.oauth; });
      (r.j.available || []).forEach(function (av) {
        if (adapters.some(function (x) { return x.id === av.service && !x.server; })) return;
        var info = serviceInfo[av.service] || {};
        var a = {
          id: av.service, name: info.name || av.name || av.service, order: info.order == null ? 20 : info.order, needLogin: true, server: true,
          status: function () { var it = serverRows[av.service]; return Promise.resolve(it ? { linked: true, sub: '연결됨' + (it.label ? ' · ' + it.label : '') } : { linked: false, sub: '연결 안 됨' }); },
          connect: function (ui) { connectService(av.service, a.name, ui || { say: function () {} }); },
          disconnect: function () { return call('remove', { service: av.service }).then(function (x) { if (x.s !== 200) throw new Error('http'); delete serverRows[av.service]; }); }
        };
        var had = adapters.filter(function (x) { return x.id === av.service; })[0];
        if (!had) { adapters.push(a); adapters.sort(function (x, y) { return x.order - y.order; }); }
      });
      return loadAccts();
    }, function () { /* 줄이 안 보일 뿐이다 */ });
  }

  // 전용 계정(관리자만 보임): Taloric 이 사이트에 로그인할 때 쓰는 공용 계정. 아이디·비밀번호는 두 칸 창에서 넣으면 Oracle 서버 금고로만 가고 다시 보이지 않는다.
  var acctRows = {};
  function addAcctNote(why, again) {
    adapters = adapters.filter(function (x) { return x.id !== 'acct-off'; });
    adapters.push({ id: 'acct-off', name: '전용 계정', order: 60, needLogin: true, server: true,
      status: function () { return Promise.resolve({ linked: false, sub: again ? '다시 확인했어요 · 아직 연결 안 됨' : why }); },
      // 눌렀을 때: 서버가 그새 이어졌는지 다시 묻고, 그대로면 다시 확인했다는 말과 이유를 보여 준다
      connect: function (ui) { (ui && ui.say || function () {})('확인하는 중이에요…'); loadAccts(true).then(function () { render(); }); },
      disconnect: function () { return Promise.resolve(); } });
    adapters.sort(function (x, y) { return x.order - y.order; });
  }
  function loadAccts(again) {
    adapters = adapters.filter(function (x) { return !/^acct-/.test(x.id); });
    if (!isAdmin) return Promise.resolve();
    return webCall('sites', {}).then(function (r) {
      // 관리자인데 목록을 못 받았거나 비었으면 줄이 사라지지 않게 이유만 보여 준다(일반 사용자에게는 아무것도 안 만든다)
      var why = r.s !== 200 ? '서버 응답이 오지 않았어요' : !r.j.admin ? '관리자로 확인되지 않았어요' : r.j.off ? '서버 연결 안 됨' : !(r.j.sites || []).length ? '등록할 사이트가 없어요' : '';
      if (why) { addAcctNote(why, again); return; }
      (r.j.sites || []).forEach(function (site) {
        if (!site || !/^[a-z][a-z0-9-]{1,23}$/.test(String(site.id))) return;
        acctRows[site.id] = site;
        var a = {
          id: 'acct-' + site.id, name: String(site.label || site.id).slice(0, 40) + ' 전용 계정', order: 60, needLogin: true, server: true,
          status: function () { var row = acctRows[site.id], on = !!row.ready; return Promise.resolve({ linked: on, sub: !on ? '계정 없음' : row.check === 'ok' ? '계정 있음 · 로그인 확인됨' : row.check === 'bad_pw' ? '계정 있음 · 그 아이디는 있는데 비밀번호가 안 맞아요' : row.check === 'no_user' ? '계정 있음 · 그런 아이디가 사이트에 없어요' : '계정 있음' }); },
          // 서버가 사이트에 계정을 만들 수 있는 사이트(create)는 「연결」만 누르면 된다. 아이디·비밀번호를 사람이 만들거나 기억하지 않는다.
          connect: function (ui) { if (!site.create) return openAcctDialog(site); (ui && ui.say || function () {})('계정을 만드는 중이에요…'); webCall('acct_create', { site: site.id }).then(function (r) { if (r.s === 200 && r.j && r.j.ok) { acctRows[site.id].ready = true; acctRows[site.id].check = r.j.check || ''; } else (ui && ui.say || function () {})(r.j && r.j.err === 'exists' ? '이미 계정이 있어요.' : r.s === 403 ? '관리자만 할 수 있어요.' : '계정을 만들지 못했어요.'); loadAccts(true).then(function () { render(); }); }, function () { (ui && ui.say || function () {})('계정을 만들지 못했어요.'); }); },
          confirmDisconnect: site.create ? '해제하면 저장된 전용 계정이 지워져요. 다시 연결하면 새 계정을 만들어요.' : '해제하면 저장된 아이디·비밀번호가 지워지고, 다시 직접 넣어야 해요.',
          disconnect: function () { return webCall('acct_del', { site: site.id }).then(function (x) { if (x.s !== 200) throw new Error('http'); acctRows[site.id].ready = false; }); }
        };
        adapters = adapters.filter(function (x) { return x.id !== a.id; }); adapters.push(a);
      });
      adapters.sort(function (x, y) { return x.order - y.order; });
    }, function () { addAcctNote('서버 응답이 오지 않았어요', again); });
  }
  function openAcctDialog(site) {
    openDialog({
      title: String(site.label || site.id) + ' 전용 계정', plain: true, keyLabel: '아이디', needModel: true, model2: { label: '비밀번호', secret: true, empty: '비밀번호를 넣어 주세요.' }, emptyKey: '아이디를 넣어 주세요.',
      submit: function (v) {
        return webCall('acct_set', { site: site.id, user: v.key, pass: v.model }).then(function (r) {
          return r.s === 200 && r.j.ok ? { ok: true } : { error: r.s === 403 ? '관리자만 할 수 있어요.' : r.s === 400 ? '아이디나 비밀번호 모양이 맞지 않아요.' : r.s === 503 ? '지금은 저장할 수 없어요.' : '저장하지 못했어요.' };
        });
      }
    });
  }

  // ---------- 줄 ----------
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var GROUPS = [{ id: 'login', title: '로그인으로 연결' }, { id: 'name', title: '계정 이름으로 연결' }, { id: 'token', title: '토큰·키 붙여넣기' }, { id: 'acct', title: '전용 계정' }];
  // 로그인→허용으로 되는 서비스(Worker 가 oauth 를 알려 준 것, GitHub, FF777)는 로그인, 이름만 넣는 서비스는 이름, 나머지는 토큰·키
  function groupOf(a) {
    var si = serviceInfo[a.id] || {};
    if (/^acct-/.test(a.id)) return 'acct';
    if (si.group) return si.group;
    return oauthOf[a.id] || a.id === 'github' || a.id === 'ff777' ? 'login' : 'token';
  }
  var seq = 0;
  function render() {
    var my = ++seq, rows = $('rows'), inn = signedIn();
    var list = adapters.filter(function (a) { return inn || !a.needLogin; });
    Promise.all(list.map(function (a) { return Promise.resolve(a.status()).then(function (s) { return s || { hidden: true }; }, function () { return { hidden: true }; }); })).then(function (sts) {
      if (my !== seq) return;
      rows.textContent = '';
      // 구분 제목만 나누어 보여 준다(줄 모양은 그대로): 로그인으로 바로 되는 것 / 계정 이름만 넣는 것 / 토큰·키를 붙여 넣는 것
      var order = list.map(function (a, i) { return { a: a, s: sts[i], g: groupOf(a) }; }).filter(function (x) { return !x.s.hidden; });
      var kinds = GROUPS.filter(function (g) { return order.some(function (x) { return x.g === g.id; }); });
      order = [].concat.apply([], kinds.map(function (g) { return order.filter(function (x) { return x.g === g.id; }); }));
      var lastG = '';
      order.forEach(function (x) {
        var a = x.a, s = x.s;
        if (kinds.length > 1 && x.g !== lastG) { lastG = x.g; rows.appendChild(el('h2', 'conn-sec', GROUPS.filter(function (g) { return g.id === x.g; })[0].title)); }
        var row = el('div', 'row'), t = el('div', 't'), b = el('button', 'btn' + (s.linked ? '' : ' pri'), s.linked ? '해제' : '연결'), sub = el('span', s.linked ? 'on' : '', s.sub || '');
        row.setAttribute('data-id', a.id); row.setAttribute('data-linked', s.linked ? '1' : '0');
        t.appendChild(el('b', null, s.name || a.name)); t.appendChild(sub); row.appendChild(t); b.type = 'button'; row.appendChild(b); rows.appendChild(row);
        var say = function (m) { sub.textContent = m; sub.className = ''; };
        b.addEventListener('click', function () {
          if (s.linked && a.confirmDisconnect && !b.getAttribute('data-sure')) {   // 지워지는 것이 되돌릴 수 없는 줄은 한 번 더 말해 주고 누르게 한다
            b.setAttribute('data-sure', '1'); b.textContent = '지금 해제'; say(a.confirmDisconnect); return;
          }
          if (s.linked) {
            b.disabled = true;
            Promise.resolve(a.disconnect && a.disconnect()).then(function () { render(); }, function () { b.disabled = false; say('해제하지 못했어요.'); });
          } else if (a.connect) { lastFocus = b; a.connect({ say: say, refresh: render }); }
        });
      });
      $('loginRow').hidden = inn || !adapters.some(function (a) { return a.needLogin; });
      if (flash) { var fr = rows.querySelector('[data-id="' + flash.id + '"] .t span'); if (fr && flash.msg) fr.textContent = flash.msg; flash = null; }
    });
  }


  // ---------- 로그인 → 허용 (OAuth) ----------
  // 서비스가 로그인+허용을 지원하면(Worker 목록의 oauth) 새 탭에서 그 서비스 로그인 창으로 가고, 허용하면 돌아와 연결이 끝난다.
  // 아직 Taloric 앱 정보가 없으면(setup) 관리자는 한 번 넣는 창이 열리고, 다른 사람은 예전 토큰 붙여넣기로 간다.
  function store(k, v) { try { if (v === undefined) return root.localStorage.getItem(k); if (v === null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 동작한다 */ } return null; }
  function randHex() { var v = ''; try { var a = new Uint8Array(12); root.crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) v += ('0' + a[i].toString(16)).slice(-2); } catch (e) { v = ''; } return v; }
  function sha256(s) { return root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
  function connectService(service, name, ui) {
    var mode = oauthOf[service];
    if ((serviceInfo[service] || {}).oneClick) return oneClick(service, ui);   // 같은 로그인으로 바로 되는 서비스(Notepia): 토큰도 창도 없이 「연결」 한 번
    if (mode === 'ready') return startOAuth(service, ui);
    if (mode === 'setup' && isAdmin) return openAppDialog(service, name, ui);
    if ((serviceInfo[service] || {}).oauthOnly) return ui.say('아직 연결을 준비하지 못했어요.');   // 토큰을 붙여 넣는 방법이 없는 서비스
    openTokenDialog(service, name);
  }
  function oneClick(service, ui) {
    ui.say('연결하는 중이에요…');
    call('put', { service: service, token: 'login' }).then(function (r) { if (r.s === 200 && r.j && r.j.ok) return loadServer().then(render); ui.say('연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }, function () { ui.say('연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); });
  }
  function startOAuth(service, ui) {
    var st = randHex(); if (!st) return ui.say('이 브라우저에서는 연결할 수 없어요.');
    var w = null; try { w = root.open('', '_blank'); } catch (e) { w = null; }
    if (!w) return ui.say('새 탭을 열지 못했어요. 팝업을 허용해 주세요.');
    try { w.opener = null; } catch (e) { /* 무시 */ }
    store(ST_KEY, st + '|' + Date.now() + '|' + service); store(DONE_KEY, null);
    var fail = function (m) { try { w.close(); } catch (e) { /* 무시 */ } store(ST_KEY, null); ui.say(m || '연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); };
    sha256(st).then(function (h) { return call('oauthstart', { service: service, st_hash: h, next: root.location.origin + root.location.pathname }); }).then(function (r) {
      if (r.s === 200 && /^https:\/\//.test(String(r.j.url))) { w.location.href = r.j.url; return; }
      fail(r.j && r.j.error === 'unconfigured' ? '아직 연결을 준비하지 못했어요.' : '');
    }, function () { fail(''); });
    var off = function (e) { if (e.key !== DONE_KEY || !e.newValue) return; root.removeEventListener('storage', off); store(ACK_KEY, String(Date.now())); try { var v = JSON.parse(e.newValue); flash = v && !v.ok ? { id: service, msg: v.msg } : null; } catch (x) { flash = null; } loadServer().then(render); };
    root.addEventListener('storage', off);
  }
  var flash = null;
  var OA_ERR = { err_cancel: '연결을 취소했어요.', err_off: '아직 연결을 준비하지 못했어요.', err_code: '연결하지 못했어요. 다시 해 주세요.', err_check: '허용은 됐지만 계정을 확인하지 못했어요. 서비스 앱의 권한 설정을 확인해 주세요.', err_fail: '연결하지 못했어요. 다시 해 주세요.' };
  // 서비스에서 돌아온 새 탭: 주소 끝의 #oacb=표 를 읽어 내 브라우저가 시작한 것이 맞는지(st) 확인하고 끝낸다
  function consumeOAuth() {
    var m = /^#oacb=(err_[a-z]+(?:\.[a-z0-9_]{1,40})?|v1\.[\w-]+\.[\w-]+)$/.exec(String(root.location && root.location.hash || ''));
    if (!m) return false;
    try { root.history.replaceState(null, '', root.location.pathname + root.location.search); } catch (e) { /* 무시 */ }
    var tag = m[1], p = String(store(ST_KEY) || '').split('|'), st = p[0], svc = p[2] || '';
    store(ST_KEY, null);
    // 이 탭은 서비스에서 돌아온 임시 탭이다: 화면을 숨기고, 원래 Taloric 탭이 결과를 받았다고 알려 오면 스스로 닫는다(원래 탭이 없거나 닫히지 않으면 그냥 보여 준다)
    var shown = false, show = function () { if (shown) return; shown = true; try { doc.documentElement.style.visibility = ''; } catch (e) { /* 무시 */ } };
    try { doc.documentElement.style.visibility = 'hidden'; } catch (e) { /* 무시 */ }
    setTimeout(show, 15000);
    var onAck = function (e) { if (e.key !== ACK_KEY || !e.newValue) return; root.removeEventListener('storage', onAck); try { root.close(); } catch (x) { /* 무시 */ } setTimeout(show, 400); };
    var done = function (ok, msg) { root.addEventListener('storage', onAck); setTimeout(show, 2500); store(DONE_KEY, JSON.stringify({ ok: !!ok, msg: msg || '', t: Date.now() })); if (!ok) flash = { id: svc, msg: msg }; };
    if (/^err_/.test(tag)) { var tp = tag.split('.'); done(false, /rate_limit|http429/.test(tp[1] || '') ? '서비스가 요청이 몰렸다고 막았어요. 1분쯤 뒤에 다시 해 주세요.' : (OA_ERR[tp[0]] || OA_ERR.err_fail) + (tp[1] ? ' (' + tp[1] + ')' : '')); return true; }
    if (!st || Date.now() - Number(p[1]) > ST_TTL) { done(false, '시간이 지났어요. 다시 연결해 주세요.'); return true; }
    var t0 = Date.now();
    (function go() {
      if (!signedIn()) { if (Date.now() - t0 < 8000) return setTimeout(go, 150); return done(false, 'Taloric에 로그인해 주세요.'); }
      call('oauthfinish', { ticket: tag, st: st }).then(function (r) {
        if (r.s === 200 && r.j.ok) { done(true, ''); loadServer().then(render); }
        else done(false, r.j && r.j.error === 'stale' ? '시간이 지났어요. 다시 연결해 주세요.' : '연결하지 못했어요. 다시 해 주세요. (' + (r.j && /^[a-z]{2,12}$/.test(String(r.j.error)) ? r.j.error : 'http' + r.s) + ')');
        render();
      }, function () { done(false, '연결하지 못했어요. 다시 해 주세요.'); render(); });
    })();
    return true;
  }
  function openAppDialog(service, name, ui) {
    var info = serviceInfo[service] || {};
    openDialog({
      title: name + ' 앱 정보', keyLabel: '클라이언트 ID', needModel: true, model2: { label: '클라이언트 시크릿', secret: true, empty: '시크릿을 붙여 넣어 주세요.' }, link: /^https:\/\//.test(String(info.appUrl || '')) ? info.appUrl : '',
      submit: function (v) {
        return call('oauthapp', { service: service, client_id: v.key, client_secret: v.model }).then(function (r) { return r.s === 200 && r.j.ok ? { ok: true, next: function () { if (ui && oauthOf[service] === 'ready') startOAuth(service, ui); } } : { error: r.s === 403 ? '관리자만 할 수 있어요.' : '저장하지 못했어요. 값을 확인해 주세요.' }; });
      }
    });
  }

  // ---------- 키·토큰 창 ----------
  function showErr(t) { $('dlgErr').textContent = t || ''; $('dlgErr').className = 'err'; $('dlgErr').hidden = !t; }
  function openDialog(st) {
    dlgState = st; lastFocus = lastFocus || doc.activeElement;
    $('dlgTitle').textContent = st.title; $('keyLabel').textContent = st.keyLabel || '키';
    $('fKey').type = st.plain ? 'text' : 'password'; $('fKey').value = ''; $('fModel').value = st.model || ''; $('modelWrap').hidden = !st.needModel;
    var m2 = st.model2 || { label: '모델', secret: false }; $('modelLabel').textContent = m2.label; $('fModel').type = m2.secret ? 'password' : 'text'; $('fModel').maxLength = m2.secret ? 4000 : 80;
    var link = $('dlgLink'); link.hidden = !st.link; if (st.link) link.href = st.link;
    $('dlgGo').textContent = '연결'; $('dlgGo').disabled = false; $('dlgCancel').textContent = '취소'; showErr('');
    $('dlgBack').hidden = false; $('fKey').focus();
  }
  function closeDialog() {
    $('dlgBack').hidden = true; $('fKey').value = ''; $('fModel').value = ''; dlgState = null;   // 키 원문을 화면에 남기지 않는다
    if (lastFocus && lastFocus.focus && doc.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }
  function submit() {
    var st = dlgState; if (!st) return;
    var v = { key: $('fKey').value.trim(), model: $('fModel').value.trim(), force: !!st.force };
    if (!v.key) { showErr(st.emptyKey || (st.model2 ? 'ID를 붙여 넣어 주세요.' : '키를 붙여 넣어 주세요.')); return $('fKey').focus(); }
    if (st.needModel && !v.model && !st.optional2) { showErr(st.model2 && st.model2.empty || '모델 이름을 적어 주세요.'); return $('fModel').focus(); }
    $('dlgGo').disabled = true; showErr('');
    Promise.resolve(st.submit(v)).then(function (r) {
      if (r && r.wide) { st.force = true; $('dlgGo').textContent = '그래도 연결'; $('dlgGo').disabled = false; $('dlgErr').textContent = r.wide; $('dlgErr').className = 'warn'; $('dlgErr').hidden = false; return; }
      if (r && r.ok) { closeDialog(); return loadServer().then(render).then(function () { if (r.next) r.next(); }); }
      showErr((r && r.error) || keyError()); $('dlgGo').disabled = false;
    }, function (e) { showErr(keyError(e && e.code === 'login' ? 'login' : 'net')); $('dlgGo').disabled = false; });
  }
  function openTokenDialog(service, name) {
    var info = serviceInfo[service] || {};
    openDialog({
      title: name + ' 연결', plain: !!info.plain, keyLabel: String(info.keyLabel || '토큰'), link: /^https:\/\//.test(String(info.tokenUrl || '')) ? info.tokenUrl : '',
      submit: function (v) {
        return call('put', { service: service, token: v.key, force: v.force }).then(function (r) {
          if (r.s === 200 && r.j.ok) return { ok: true };
          if (r.s === 200 && r.j.error === 'wide') return { wide: '이 토큰은 ' + (r.j.label || '넓은 범위') + ' 권한이에요.' };
          return { error: keyError(r.j && r.j.error === 'rejected' ? 'rejected' : r.j && r.j.error === 'token' ? 'token' : '') };
        });
      }
    });
  }

  // ---------- 시작 ----------
  function init() {
    if (!doc || !$('rows') || started) return;
    started = true;
    builtin();
    $('dlgCancel').addEventListener('click', closeDialog);
    $('dlgGo').addEventListener('click', submit);
    $('fKey').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!$('modelWrap').hidden && !$('fModel').value.trim()) $('fModel').focus(); else submit(); } });
    $('fModel').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    $('dlgBack').addEventListener('mousedown', function (e) { if (e.target === $('dlgBack')) closeDialog(); });
    $('loginBtn').addEventListener('click', function () { if (root.TaloricLogin) root.TaloricLogin.open({ reason: '연결은 로그인하면 쓸 수 있어요.' }); });
    doc.addEventListener('keydown', function (e) {
      if ($('dlgBack').hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); closeDialog(); return; }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call($('dlg').querySelectorAll('a[href], button, input'), function (n) { return !n.disabled && !n.hidden && n.getClientRects().length > 0; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    root.addEventListener('storage', function (e) { if (e.key === (root.TaloricAIKey && root.TaloricAIKey.META)) render(); });
    var hashDone = false;
    function openHash() {   // 채팅의 「연결」 단추로 왔으면(#supabase, #cloudflare) 줄이 생긴 뒤 토큰 창을 연다. 이미 연결돼 있으면 열지 않는다.
      var sv = /^#(supabase|cloudflare|huggingface|notion|kaggle|dropbox|steam|youtube|discord|deepl|papago|google|spotify|slack|todoist|chesscom|lichess|bluesky|mastodon|solvedac|codeforces|anilist|opendota|speedrun|devto|lemmy|notepia)$/.exec(String(root.location && root.location.hash || ''));
      if (!sv || hashDone || !signedIn()) return;
      var row = adapters.filter(function (x) { return x.id === sv[1]; })[0];
      if (!row) return;
      hashDone = true; if (!serverRows[sv[1]]) row.connect({ say: function () {}, refresh: render });
    }
    function paint() { return loadServer().then(function () { render(); openHash(); }); }
    consumeOAuth();
    paint();
    var a = A(); if (a) { if (a.onChange) a.onChange(paint); if (a.init) a.init(); }
    // 채팅에서 "키 연결" 단추로 왔으면(#claude, #openai, #gemini) 그 키 창을 바로 연다
    var m = /^#(claude|openai|gemini)$/.exec(String(root.location && root.location.hash || ''));
    if (m && root.TaloricAIKey && !root.TaloricAIKey.has(m[1])) { var row = adapters.filter(function (x) { return x.id === 'ai-' + m[1]; })[0]; if (row) row.connect({ say: function () {}, refresh: render }); }
  }

  var api = { register: register, serviceInfo: serviceInfo, render: render, call: call, openDialog: openDialog, _adapters: function () { return adapters; }, _init: init };
  root.TaloricConnect = api;
  if (doc) { if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init(); }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
