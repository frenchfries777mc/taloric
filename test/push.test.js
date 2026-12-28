'use strict';
// 실행: node test/push.test.js   (앱을 닫아도 오는 알림: sw.js 의 push·notificationclick, js/push.js 의 허용 창·등록·알림함 열기)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m); n++; };
const flush = () => new Promise((r) => setTimeout(r, 5));

// ── 서비스 워커 ──
function loadSw(clients) {
  const handlers = {}, shown = [], opened = [], self = {
    registration: { scope: 'https://taloric.example/', showNotification: (t, o) => { shown.push({ t, o }); return Promise.resolve(); } },
    location: { origin: 'https://taloric.example' }, addEventListener: (k, f) => { handlers[k] = f; },
    clients: { matchAll: () => Promise.resolve(clients), openWindow: (u) => { opened.push(u); return Promise.resolve(); }, claim: () => Promise.resolve() },
    skipWaiting: () => Promise.resolve()
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), { self, URL, Request, Response, Promise, caches: {}, fetch: () => {} });
  return { handlers, shown, opened };
}
const evt = (extra) => { const w = []; return Object.assign({ waitUntil: (p) => w.push(p), done: () => Promise.all(w) }, extra); };
const mkClient = (state, url) => ({ visibilityState: state, url: url || 'https://taloric.example/', msgs: [], postMessage(m) { this.msgs.push(m); }, focus() { this.focused = true; return Promise.resolve(); } });

(async () => {
  let sw = loadSw([]); let e = evt({ data: { json: () => ({ t: '지켜보기 새 릴리스', b: 'cli/cli v2', g: 'abc' }) } });
  sw.handlers.push(e); await e.done();
  eq(sw.shown.length, 1, '창이 없으면 알림을 띄운다'); eq([sw.shown[0].t, sw.shown[0].o.body, sw.shown[0].o.tag], ['지켜보기 새 릴리스', 'cli/cli v2', 'taloric-abc'], '제목·내용·태그');
  ok(/apple-touch-icon\.png$/.test(sw.shown[0].o.icon), '아이콘');

  e = evt({ data: { json: () => { throw new Error('bad'); } } }); sw.handlers.push(e); await e.done(); eq(sw.shown.length, 2, '내용이 깨져도 기본 알림은 띄운다(크롬은 알림 없이 끝나면 대신 띄운다)'); eq(sw.shown[1].t, 'Taloric', '기본 제목');
  e = evt({ data: { json: () => ({ t: 'x'.repeat(500), b: 'y'.repeat(900) }) } }); sw.handlers.push(e); await e.done(); ok(sw.shown[2].t.length === 100 && sw.shown[2].o.body.length === 200, '글이 길어도 자른다');
  e = evt({}); sw.handlers.push(e); await e.done(); eq(sw.shown[3].t, 'Taloric', '내용이 아예 없어도');

  const seen = mkClient('visible'); sw = loadSw([mkClient('hidden'), seen]); e = evt({ data: { json: () => ({ t: 'a' }) } }); sw.handlers.push(e); await e.done();
  eq(sw.shown.length, 0, '창이 보이고 있으면 알림을 또 띄우지 않는다'); eq(seen.msgs, [{ type: 'taloric-push', open: false }], '창에는 새로고침만 알린다');

  // 눌렀을 때
  const closed = []; const c1 = mkClient('hidden'); sw = loadSw([mkClient('hidden', 'https://other.example/'), c1]);
  e = evt({ notification: { close: () => closed.push(1) } }); sw.handlers.notificationclick(e); await e.done();
  ok(closed.length === 1 && c1.focused && sw.opened.length === 0, '열려 있는 Taloric 창이 있으면 그 창을 앞으로'); eq(c1.msgs, [{ type: 'taloric-push', open: true }], '알림함을 열라고 알린다');
  sw = loadSw([]); e = evt({ notification: { close() {} } }); sw.handlers.notificationclick(e); await e.done(); eq(sw.opened, ['https://taloric.example/?inbox=1'], '창이 없으면 새로 열고 알림함으로');

  // ── js/push.js 순수 ──
  const P = require('../js/push.js');
  eq(Array.from(P.b64uToBytes('AQID_w')), [1, 2, 3, 255], 'base64url 풀기'); ok(P.due(0, 1e12) && !P.due(1e12 - 1000, 1e12) && P.due(1e12 - 8 * 86400000, 1e12), '허용 창은 7일에 한 번');

  // ── js/push.js 브라우저처럼 ──
  function boot(opts) {
    opts = opts || {}; const store = {}, listeners = {}, calls = [], posts = [], inbox = []; let subscribed = opts.sub || null, asked = 0;
    const pm = { getSubscription: () => Promise.resolve(subscribed), subscribe: (o) => { calls.push(['subscribe', o.userVisibleOnly, Array.from(o.applicationServerKey).length]); subscribed = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'P', auth: 'A' } }) }; return Promise.resolve(subscribed); } };
    const swl = {}; const win = {
      navigator: { serviceWorker: { ready: Promise.resolve({ pushManager: pm }), addEventListener: (k, f) => { swl[k] = f; } }, userActivation: { isActive: !!opts.gesture } },
      PushManager: function () {}, Notification: { permission: opts.perm || 'default', requestPermission: () => { asked++; win.Notification.permission = opts.answer || 'granted'; return Promise.resolve(opts.answer || 'granted'); } },
      TaloricAuth: { state: () => ({ signedIn: opts.signedIn !== false }), onChange: (f) => { listeners.auth = f; } },
      TaloricOps: { post: (p, b) => { posts.push([p, b]); return Promise.resolve(p === 'pushkey' ? { s: 200, j: { key: 'BAUD' } } : { s: 200, j: { ok: true } }); } },
      TaloricWatch: { open: (t) => { inbox.push(t); return true; }, reload: () => inbox.push('reload') },
      localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
      location: { href: 'https://taloric.example/' + (opts.query || ''), pathname: '/', search: '', hash: '' }, history: { replaceState: (a, b, u) => calls.push(['replace', u]) },
      addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); }, removeEventListener: (k, f) => { listeners[k] = (listeners[k] || []).filter((x) => x !== f); },
      atob, Uint8Array, URL, Date, JSON, Promise, setInterval, clearInterval, setTimeout, String, Number, Math
    };
    win.document = {}; win.window = win; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/push.js'), 'utf8'), win);
    return { win, store, listeners, calls, posts, inbox, swl, asked: () => asked };
  }
  let b = boot({ gesture: true }); b.win.TaloricPush.ensure(); await flush();
  eq(b.asked(), 1, '방금 누른 뒤면 바로 브라우저 허용 창'); ok(b.store['taloric.v1.pushAsked'], '물어본 때를 적는다');
  eq(b.calls[0], ['subscribe', true, 3], '허용하면 구독(공개 열쇠로)'); eq(b.posts.map((x) => x[0]), ['pushkey', 'pushsub'], '서버에 등록'); eq(b.posts[1][1].endpoint, 'https://fcm.googleapis.com/x', '등록 값');
  b.win.TaloricPush.ensure(); await flush(); eq(b.asked(), 1, '이미 허용이면 또 묻지 않는다'); eq(b.posts.length, 2, '하루 한 번만 등록');

  b = boot({ gesture: false }); b.win.TaloricPush.ensure(); await flush();
  eq(b.asked(), 0, '방금 누른 게 아니면 바로 묻지 않고'); ok((b.listeners.pointerdown || []).length === 1, '다음 한 번 누를 때를 기다린다');
  b.listeners.pointerdown[0](); await flush(); eq(b.asked(), 1, '누르면 묻는다'); eq((b.listeners.pointerdown || []).length, 0, '기다림은 한 번');

  b = boot({ gesture: true, perm: 'denied' }); b.win.TaloricPush.ensure(); await flush(); ok(b.asked() === 0 && !b.posts.length, '거절한 브라우저에는 다시 묻지 않는다');
  b = boot({ gesture: true }); b.store['taloric.v1.pushAsked'] = String(Date.now() - 86400000); b.win.TaloricPush.ensure(); await flush(); eq(b.asked(), 0, '묻고 닫은 지 7일 안이면 다시 묻지 않는다');
  b = boot({ gesture: true, answer: 'default' }); b.win.TaloricPush.ensure(); await flush(); ok(b.asked() === 1 && !b.posts.length, '창을 그냥 닫으면 등록하지 않는다');
  b = boot({ gesture: true, signedIn: false }); b.win.TaloricPush.ensure(); await flush(); eq(b.asked(), 0, '로그인 안 했으면 아무것도 안 한다');
  // 설정 「알림」: 이 기기 켜기·끄기
  b = boot({ perm: 'granted' }); eq(await b.win.TaloricPush.status(), 'off', '허용했어도 등록이 없으면 꺼짐');
  b = boot({ perm: 'denied' }); eq(await b.win.TaloricPush.status(), 'blocked', '브라우저가 막았으면 blocked');
  let un = 0; b = boot({ perm: 'granted', sub: { endpoint: 'https://fcm.googleapis.com/x', unsubscribe: () => { un++; return Promise.resolve(true); }, toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'P', auth: 'A' } }) } });
  eq(await b.win.TaloricPush.status(), 'on', '등록돼 있으면 켜짐');
  eq(await b.win.TaloricPush.disable(), 'off', '끄면 꺼짐'); eq(un, 1, '구독을 푼다'); eq(b.posts.map((x) => x[0]).slice(-1), ['pushoff'], '서버에서도 지운다'); const nPosts = b.posts.length; eq(b.store['taloric.v1.pushOff'], '1', '끈 것을 기억');
  b.win.TaloricPush.ensure(); await b.win.TaloricPush.sync(); await flush(); ok(b.posts.length === nPosts && b.asked() === 0, '끈 기기는 다시 등록도 허용 창도 없다');
  b = boot({ gesture: true }); b.store['taloric.v1.pushOff'] = '1'; eq(await b.win.TaloricPush.enable(), 'on', '다시 켜면 허용 창 뒤 등록'); eq([b.asked(), b.store['taloric.v1.pushOff']], [1, '0'], '끈 기억을 지운다');
  const N = require('../js/notify.js');
  ok(N.allMuted(['follow'], ['follow', 'follow']) && !N.allMuted(['follow'], ['follow', 'change']) && !N.allMuted([], ['follow']) && !N.allMuted(['watch'], []), '새 알림이 전부 끈 종류일 때만 띵 안 함');
  ok(N.allMuted(['watch'], ['created', 'unreadable']) && N.allMuted(['sched'], ['schedule_fail']), '종류 이름은 묶음으로 본다');
  eq(N.toggled(['site'], 'follow', false), ['site', 'follow'], '끄면 목록에 더한다'); eq(N.toggled(['site', 'follow'], 'follow', true), ['site'], '켜면 뺀다');
  eq(N.GROUPS.map((g) => g[0]).sort(), ['follow', 'sched', 'site', 'watch'], '묶음 네 개');
  b = boot({ perm: 'granted' }); await flush(); eq(b.posts.map((x) => x[0]), ['pushkey', 'pushsub'], '이미 허용한 브라우저는 열 때 조용히 등록을 맞춘다'); eq(b.asked(), 0, '묻지 않는다');
  b = boot({ perm: 'granted', signedIn: false }); await flush(); eq(b.posts.length, 0, '로그인 전에는 등록하지 않는다'); b.win.TaloricAuth.state = () => ({ signedIn: true }); b.listeners.auth({ signedIn: true }); await flush(); eq(b.posts.length, 2, '로그인하면 등록');

  // 알림함 열기
  b = boot({ query: '?inbox=1' }); await new Promise((r) => setTimeout(r, 700)); ok(b.inbox.includes('inbox'), '알림을 눌러 들어오면 알림함을 연다'); ok(b.calls.some((c) => c[0] === 'replace'), '주소의 ?inbox=1 은 지운다');
  b = boot({}); b.swl.message({ data: { type: 'taloric-push', open: true } }); await new Promise((r) => setTimeout(r, 700)); ok(b.inbox.includes('inbox'), '열려 있던 창에 알림이 오면 알림함을 연다');
  b = boot({}); b.swl.message({ data: { type: 'taloric-push', open: false } }); eq(b.inbox, ['reload'], '보고 있는 창은 숫자만 새로 읽는다'); b.swl.message({ data: { type: 'other' } }); eq(b.inbox, ['reload'], '다른 메시지는 무시');

  // 연결: 만든 뒤 부르는 곳
  for (const f of ['js/watch.js', 'js/schedule.js', 'js/follow.js']) ok(/TaloricPush\.ensure\(\)/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f + ' 가 만든 뒤 ensure 를 부른다');
  ok(JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/bundle/manifest.json'), 'utf8')).bundles.some((x) => x.files.includes('js/push.js')), '묶음에 들어 있다');
  console.log('push.test.js: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
