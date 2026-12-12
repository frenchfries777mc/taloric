/* Taloric 손: 배경(서비스 워커).
   Taloric 페이지(bridge.js)가 보낸 부탁을 받아 허용한 사이트의 탭 하나를 한 단계씩 움직인다. 이 파일이 쥐고 있는 안전장치:
   - 허용 목록: 사용자가 허용 창(allow.html)이나 아이콘 창(popup.html)에서 직접 허용한 https 사이트만. 목록은 이 브라우저에만 있다.
   - 일마다 승인: 허용한 사이트라도 일을 시작할 때 대상 탭 화면에서 사용자가 「시작」을 눌러야 한다(새 사이트는 허용 창이 그 승인을 겸한다).
   - 한 번에 한 일, 최대 40단계, 10분 가만히 있으면 끝. 허용하지 않은 주소로 넘어가면 바로 멈춘다.
   - Taloric 페이지 자신과 크롬 웹스토어는 조작하지 않는다.
   클릭·입력의 위험 판단과 단계마다의 승인은 대상 탭 안(agent.js)에서 한다. */
'use strict';
const TALORIC = ['taloric.frenchfries777.com', 'tlrc.frenchfries777.com'];
const BLOCKED = TALORIC.concat(['chromewebstore.google.com', 'chrome.google.com']);
const MAX_STEPS = 40, IDLE_MS = 10 * 60 * 1000, ALLOW_MS = 150000;
const hostOf = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.hostname.toLowerCase() : ''; } catch (e) { return ''; } };
const blocked = (h) => !h || BLOCKED.indexOf(h) >= 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
// 서비스 워커는 30초 가만히 있으면 꺼지니, 사용자를 기다리는 동안 깨워 둔다
const keep = () => { const t = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000); return () => clearInterval(t); };

const hosts = async () => ((await chrome.storage.local.get('hosts')).hosts || []).filter((h) => typeof h === 'string');
const getSess = async () => (await chrome.storage.session.get('sess')).sess || null;
const setSess = (s) => (s ? chrome.storage.session.set({ sess: s }) : chrome.storage.session.remove('sess'));
async function isAllowed(h) {
  if (blocked(h)) return false;
  if ((await hosts()).indexOf(h) < 0) return false;
  try { return await chrome.permissions.contains({ origins: ['https://' + h + '/*'] }); } catch (e) { return false; }
}
async function ask(tabId, msg) {
  try { return await chrome.tabs.sendMessage(tabId, Object.assign({ from: 'bg' }, msg), { frameId: 0 }); } catch (e) { return null; }
}
async function waitComplete(tabId, ms) {
  const end = Date.now() + ms;
  await sleep(150);
  while (Date.now() < end) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t || t.status === 'complete') return;
    await sleep(200);
  }
}
// 대상 탭에 화면 쪽 코드를 넣는다(이미 있으면 그대로). 새 문서면 일 표시줄도 다시 띄운다.
async function ensureOn(s, quiet) {
  let r = await ask(s.tabId, { op: 'hi' });
  if (!r) {
    try { await chrome.scripting.executeScript({ target: { tabId: s.tabId }, files: ['agent.js'] }); } catch (e) { return null; }
    r = await ask(s.tabId, { op: 'hi' });
  }
  if (r && !r.started && !quiet) await ask(s.tabId, { op: 'start', goal: s.goal, sid: s.sid, n: s.n });
  return r;
}
async function finish(s, msg) {
  await setSess(null);
  if (s) await ask(s.tabId, { op: 'end', msg: msg || '' });
}
async function alive(sid) {
  const s = await getSess();
  if (!s || !sid || s.sid !== sid) return null;
  if (Date.now() - s.t > IDLE_MS) { await finish(s, '오래 쉬어서 끝냈어요'); return null; }
  return s;
}

// ---- 허용 창 ----
const pending = new Map();
function askAllow(host, goal) {
  return new Promise((resolve) => {
    const token = rand();
    chrome.tabs.create({ url: chrome.runtime.getURL('allow.html') + '?' + new URLSearchParams({ host: host, goal: goal, token: token }), active: true }).then((t) => {
      const timer = setTimeout(() => done(false), ALLOW_MS);
      function done(ok) {
        if (!pending.has(token)) return;
        pending.delete(token); clearTimeout(timer);
        if (!ok) chrome.tabs.remove(t.id).catch(() => {});
        resolve({ ok: ok, tabId: t.id });
      }
      pending.set(token, { done: done, tabId: t.id, host: host });
    }, () => resolve({ ok: false, tabId: 0 }));
  });
}
chrome.tabs.onRemoved.addListener((id) => {
  pending.forEach((p) => { if (p.tabId === id) p.done(false); });
  getSess().then((s) => { if (s && s.tabId === id) setSess(null); });
});

// ---- 쓰던 탭 기억 ----
async function track(tabId) {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t && !blocked(hostOf(t.url))) await chrome.storage.session.set({ last: tabId });
}
chrome.tabs.onActivated.addListener((i) => { track(i.tabId); });
chrome.tabs.onUpdated.addListener((id, ci, t) => { if (ci.status === 'complete' && t.active) track(id); });
chrome.tabs.onCreated.addListener((t) => { if (t.openerTabId) chrome.storage.session.set({ opened: { id: t.id, from: t.openerTabId, t: Date.now() } }); });

// ---- 일 시작 ----
async function begin(m) {
  const cur = await getSess();
  if (cur) { if (Date.now() - cur.t < IDLE_MS) return { ok: false, err: 'busy' }; await finish(cur, ''); }
  const goal = String(m.goal || '').trim().slice(0, 300);
  if (!goal) return { ok: false, err: 'bad' };
  let tabId = 0, url = m.url ? String(m.url) : '', host;
  if (url) { host = hostOf(url); if (blocked(host)) return { ok: false, err: 'bad_url' }; }
  else {
    const last = (await chrome.storage.session.get('last')).last;
    const t = last ? await chrome.tabs.get(last).catch(() => null) : null;
    host = t ? hostOf(t.url) : '';
    if (!t || blocked(host)) return { ok: false, err: 'no_tab' };
    tabId = t.id;
  }
  const stop = keep();
  try {
    let approved = false, allowTab = 0;
    if (!(await isAllowed(host))) {
      const r = await askAllow(host, goal);
      if (!r.ok) return { ok: false, err: 'denied' };
      approved = true; allowTab = r.tabId;
    }
    if (url) {
      if (allowTab) { tabId = allowTab; await chrome.tabs.update(tabId, { url: url, active: true }); }
      else tabId = (await chrome.tabs.create({ url: url, active: true })).id;
      await waitComplete(tabId, 20000);
    } else {
      if (allowTab) await chrome.tabs.remove(allowTab).catch(() => {});
      const t0 = await chrome.tabs.update(tabId, { active: true });
      if (t0 && t0.windowId) await chrome.windows.update(t0.windowId, { focused: true }).catch(() => {});
    }
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return { ok: false, err: 'closed' };
    const h2 = hostOf(t.url);
    if (!(await isAllowed(h2))) return { ok: false, err: 'left_site', host: h2 };
    const s = { sid: rand(), tabId: tabId, goal: goal, n: 0, t: Date.now() };
    if (!(await ensureOn(s, true))) return { ok: false, err: 'inject' };
    if (!approved) {
      const a = await ask(tabId, { op: 'approve', goal: goal });
      if (!a || a.ok !== true) return { ok: false, err: a && a.stopped ? 'stopped' : 'denied' };
    }
    await setSess(s);
    await ask(tabId, { op: 'start', goal: goal, sid: s.sid, n: 0 });
    return { ok: true, sid: s.sid, url: String(t.url).slice(0, 200), title: String(t.title || '').slice(0, 100) };
  } finally { stop(); }
}

// 클릭 때문에 새 탭이 열렸거나 주소가 바뀐 뒤 상태를 확인한다. 허용하지 않은 사이트면 바로 멈춘다.
async function settle(s) {
  await sleep(500);
  let note = '';
  const op = (await chrome.storage.session.get('opened')).opened;
  if (op && op.from === s.tabId && Date.now() - op.t < 8000) {
    await chrome.storage.session.remove('opened');
    await waitComplete(op.id, 8000);
    const nt = await chrome.tabs.get(op.id).catch(() => null);
    if (nt && await isAllowed(hostOf(nt.url))) { s.tabId = nt.id; await chrome.tabs.update(nt.id, { active: true }).catch(() => {}); await setSess(s); note = 'new_tab'; }
    else note = 'new_tab_blocked';
  }
  await waitComplete(s.tabId, 15000);
  const t = await chrome.tabs.get(s.tabId).catch(() => null);
  if (!t) { await setSess(null); return { ok: false, err: 'closed' }; }
  const h = hostOf(t.url);
  if (!(await isAllowed(h))) { await finish(s, '허용하지 않은 사이트라 멈췄어요'); return { ok: false, err: 'left_site', host: h || '(https 아님)' }; }
  await ensureOn(s);
  return { url: String(t.url).slice(0, 200), title: String(t.title || '').slice(0, 100), note: note };
}

async function act(m) {
  let s = await alive(m.sid);
  if (!s) return { ok: false, err: 'stopped' };
  const a = m.a || {};
  if (s.n >= MAX_STEPS) { await finish(s, '단계를 다 썼어요'); return { ok: false, err: 'steps' }; }
  s.n++; s.t = Date.now(); await setSess(s);
  const stop = keep();
  try {
    if (!(await ensureOn(s))) { await finish(s, ''); return { ok: false, err: 'inject' }; }
    let r;
    if (a.do === 'goto' || a.do === 'back' || a.do === 'wait') {
      if (a.do === 'goto' && !(await isAllowed(hostOf(a.url)))) return { ok: false, err: 'not_allowed', host: hostOf(a.url) };
      const p = await ask(s.tabId, { op: 'pre', say: m.say, n: s.n });
      if (!p || p.ok !== true || !(await alive(m.sid))) return { ok: false, err: 'stopped' };
      if (a.do === 'goto') await chrome.tabs.update(s.tabId, { url: a.url });
      else if (a.do === 'back') await chrome.tabs.goBack(s.tabId).catch(() => {});
      else await sleep(1500);
      r = { ok: true };
    } else if (['click', 'type', 'key', 'scroll'].indexOf(a.do) >= 0) {
      r = await ask(s.tabId, { op: 'act', sn: m.sn, a: a, say: m.say, risk: m.risk === true, n: s.n });
      if (r === null) r = { ok: true, note: 'moved' };   // 화면이 넘어가며 답이 끊겼다
      if (r.err === 'stopped') { await setSess(null); return r; }
    } else return { ok: false, err: 'bad' };
    const after = await settle((await getSess()) || s);
    if (after.ok === false) return after;
    return Object.assign({}, r, after, { ok: r.ok });
  } finally { stop(); }
}

async function snap(m) {
  const s = await alive(m.sid);
  if (!s) return { ok: false, err: 'stopped' };
  s.t = Date.now(); await setSess(s);
  if (!(await ensureOn(s))) return { ok: false, err: 'inject' };
  const t = await chrome.tabs.get(s.tabId).catch(() => null);
  if (!t || !(await isAllowed(hostOf(t.url)))) { await finish(s, '허용하지 않은 사이트라 멈췄어요'); return { ok: false, err: 'left_site', host: t ? hostOf(t.url) : '' }; }
  const x = await ask(s.tabId, { op: 'snap' });
  return x && x.ok ? x : { ok: false, err: 'snap' };
}

async function handle(m, sender) {
  if (!m || typeof m !== 'object') return { ok: false };
  const url = String(sender.url || '');
  if (m.from === 'taloric') {
    if (TALORIC.indexOf(hostOf(url)) < 0) return { ok: false, err: 'origin' };
    if (m.op === 'ping') return { ok: true, v: chrome.runtime.getManifest().version, hosts: await hosts() };
    if (m.op === 'begin') return begin(m);
    if (m.op === 'snap') return snap(m);
    if (m.op === 'act') return act(m);
    if (m.op === 'end') { const s = await alive(m.sid); if (s) await finish(s, m.text || ''); return { ok: true }; }
    return { ok: false, err: 'op' };
  }
  if (m.from === 'agent' && sender.tab) {
    if (m.op === 'stopped') { const s = await getSess(); if (s && s.tabId === sender.tab.id) await setSess(null); }
    return { ok: true };
  }
  if (m.from === 'allow' && url.indexOf(chrome.runtime.getURL('allow.html')) === 0) {
    const p = pending.get(String(m.token || ''));
    if (p) p.done(m.ok === true && await isAllowed(p.host));
    return { ok: true };
  }
  if (m.from === 'popup' && url.indexOf(chrome.runtime.getURL('popup.html')) === 0 && m.op === 'stopAll') {
    const s = await getSess(); if (s) await finish(s, '멈췄어요');
    return { ok: true };
  }
  return { ok: false };
}
chrome.runtime.onMessage.addListener((m, sender, send) => { handle(m, sender).then(send, () => send({ ok: false, err: 'ext' })); return true; });
