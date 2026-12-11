/* Taloric 손: 대상 탭 안에서 도는 코드(background.js 가 필요할 때 넣는다).
   화면 읽기(snap), 한 동작 하기(act), 그리고 사용자에게 보이는 표시줄(어디를 누르는지 테두리, 단계 글, 중단 단추, 위험한 동작 승인)을 맡는다.
   표시줄은 닫힌 shadow DOM 안에 있어 이 페이지의 스크립트가 못 건드리고, 단추는 진짜 사용자 클릭(isTrusted)만 받는다.
   위험한 동작(돈, 삭제, 전송, 가입, 로그아웃, POST 양식 보내기)은 AI 가 위험하다고 하지 않아도 여기서 알아채 사용자가 「허용」을 눌러야만 한다.
   비밀번호·카드번호·인증번호 칸에는 입력하지 않고 값을 읽지도 않는다. */
(function () {
  'use strict';
  if (window.__taloricAgent) return;
  window.__taloricAgent = 1;
  var S = { started: false, stopped: false, goal: '', sid: '', n: 0, els: [], sn: 0, pend: null, hold: 0 };
  var UI = null;

  // ---------------- 표시줄 ----------------
  var CSS = '.bar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);box-sizing:border-box;width:min(560px,calc(100vw - 24px));pointer-events:auto;background:#15181c;color:#f2f4f5;border:1px solid #2c3238;border-radius:10px;padding:10px 12px;font:14px/1.45 system-ui,-apple-system,"Segoe UI","Malgun Gothic",sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:8px}' +
    '.bar[hidden]{display:none}.msg{white-space:pre-wrap;word-break:break-word}.sub{color:#9aa4ad;font-size:12px}.btns{display:flex;gap:8px}.btns:empty{display:none}' +
    '.b{flex:0 0 96px;height:34px;box-sizing:border-box;border-radius:8px;border:1px solid #3a424a;background:#232a30;color:#f2f4f5;font:inherit;cursor:pointer}.b:hover{background:#2c353c}.b.pri{background:#2fbf71;border-color:#2fbf71;color:#07130c}.b.pri:hover{background:#4bd388}' +
    '.hl{position:fixed;pointer-events:none;border:2px solid #2fbf71;border-radius:6px;box-shadow:0 0 0 4px rgba(47,191,113,.25);display:none}';
  function ui() {
    if (UI && UI.host.isConnected) return UI;
    var host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647';
    var root = host.attachShadow({ mode: 'closed' }), st = document.createElement('style');
    st.textContent = CSS; root.appendChild(st);
    var hl = document.createElement('div'); hl.className = 'hl';
    var bar = document.createElement('div'); bar.className = 'bar'; bar.hidden = true;
    var msg = document.createElement('div'); msg.className = 'msg';
    var btns = document.createElement('div'); btns.className = 'btns';
    bar.appendChild(msg); bar.appendChild(btns); root.appendChild(hl); root.appendChild(bar);
    (document.documentElement || document.body).appendChild(host);
    UI = { host: host, hl: hl, bar: bar, msg: msg, btns: btns };
    return UI;
  }
  function btn(text, pri, fn) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'b' + (pri ? ' pri' : ''); b.textContent = text;
    b.addEventListener('click', function (e) { if (e.isTrusted) fn(); });
    return b;
  }
  function show(text, withStop) {
    var u = ui(); u.msg.textContent = text; u.btns.textContent = '';
    if (withStop) u.btns.appendChild(btn('중단', false, stop));
    u.bar.hidden = false;
  }
  // 선택지를 보여 주고 사용자가 누른 것의 번호를 돌려준다(-1 = 중단·시간 초과). noStop 이면 중단 단추를 따로 두지 않는다(마지막 선택지가 취소).
  function choose(text, labels, noStop) {
    return new Promise(function (resolve) {
      var u = ui(), done = false, timer;
      function fin(i) { if (done) return; done = true; clearTimeout(timer); S.pend = null; resolve(i); }
      S.pend = fin;
      u.msg.textContent = text; u.btns.textContent = '';
      labels.forEach(function (l, i) { u.btns.appendChild(btn(l, i === 0, function () { fin(i); })); });
      if (!noStop) u.btns.appendChild(btn('중단', false, function () { fin(-1); stop(); }));
      u.bar.hidden = false;
      timer = setTimeout(function () { fin(-1); }, 120000);
    });
  }
  function box(el) {
    var u = ui();
    if (!el) { u.hl.style.display = 'none'; return; }
    var r = el.getBoundingClientRect();
    u.hl.style.cssText = 'left:' + (r.left - 3) + 'px;top:' + (r.top - 3) + 'px;width:' + (r.width + 6) + 'px;height:' + (r.height + 6) + 'px;display:block';
  }
  function clear(delay) {
    var u = UI; if (!u) return;
    var t = setTimeout(function () { if (!S.started || S.stopped) { try { u.host.remove(); } catch (e) { /* 이미 없다 */ } } }, delay || 0);
    return t;
  }
  function stop() {
    if (S.stopped) return;
    S.stopped = true; S.started = false;
    if (S.pend) S.pend(-1);
    box(null); show('멈췄어요.', false); clear(1500);
    try { chrome.runtime.sendMessage({ from: 'agent', op: 'stopped' }); } catch (e) { /* 확장이 다시 올라왔다 */ }
  }
  window.addEventListener('keydown', function (e) { if (e.isTrusted && e.key === 'Escape' && S.started && !S.stopped) stop(); }, true);
  function pause(ms) {
    return new Promise(function (res) {
      var end = Date.now() + ms;
      (function tick() { if (S.stopped) return res(false); if (Date.now() >= end) return res(true); setTimeout(tick, 50); })();
    });
  }

  // ---------------- 화면 읽기 ----------------
  var SEL = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=option],[contenteditable=""],[contenteditable="true"],[onclick]';
  function oneLine(s, n) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n); }
  function visible(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    try { if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; } catch (e) { /* 오래된 크롬 */ }
    if (el.closest('[aria-hidden="true"],[inert]')) return false;
    return true;
  }
  function secret(el) {
    if (el.tagName !== 'INPUT') return false;
    var t = (el.getAttribute('type') || '').toLowerCase(), ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    return t === 'password' || /cc-|password|one-time-code/.test(ac) || /card.?num|cvc|cvv|otp|passw|pwd|카드번호|비밀번호|인증번호/i.test((el.name || '') + ' ' + (el.id || ''));
  }
  function kind(el) {
    var tag = el.tagName.toLowerCase(), r = el.getAttribute('role');
    if (tag === 'a') return 'link';
    if (tag === 'select') return 'select';
    if (tag === 'textarea') return 'text';
    if (tag === 'input') {
      var t = (el.type || 'text').toLowerCase();
      if (t === 'checkbox' || t === 'radio') return t;
      if (t === 'submit' || t === 'button' || t === 'image' || t === 'reset') return 'button';
      if (t === 'file') return 'file';
      return secret(el) ? 'secret' : 'text';
    }
    if (tag === 'button' || tag === 'summary' || r === 'button') return 'button';
    if (r) return r;
    if (el.isContentEditable) return 'text';
    return 'clickable';
  }
  function name(el) {
    var v = el.getAttribute('aria-label');
    if (!v && el.getAttribute('aria-labelledby')) v = el.getAttribute('aria-labelledby').split(/\s+/).map(function (i) { var x = document.getElementById(i); return x ? x.textContent : ''; }).join(' ');
    if (!v && el.labels && el.labels.length) v = el.labels[0].textContent;
    if (!v && (el.tagName === 'INPUT') && /^(submit|button|reset)$/i.test(el.type)) v = el.value;
    if (!v) v = el.innerText || el.textContent;
    if (!v) v = el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || '';
    if (!v) { var im = el.querySelector && el.querySelector('img[alt]'); if (im) v = im.getAttribute('alt'); }
    if (!v) v = el.getAttribute('name') || '';
    return oneLine(v, 60);
  }
  function snap() {
    S.sn++; S.els = [];
    var out = [], list = document.querySelectorAll(SEL), vh = window.innerHeight || 800;
    for (var i = 0; i < list.length && out.length < 70; i++) {
      var el = list[i];
      if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'hidden') continue;
      var r = el.getBoundingClientRect();
      if (r.bottom < -40 || r.top > vh * 2 || !visible(el)) continue;
      var k = kind(el), item = { n: S.els.length, k: k, t: name(el) };
      if (k === 'link') {
        try { var u = new URL(el.href, location.href); item.h = u.host !== location.host ? u.host + u.pathname.slice(0, 30) : u.pathname.slice(0, 50); } catch (e) { /* 주소가 이상한 링크 */ }
      } else if (k === 'text' && el.tagName !== 'DIV' && !el.isContentEditable) item.v = oneLine(el.value, 40);
      else if (k === 'checkbox' || k === 'radio') item.c = !!el.checked;
      else if (k === 'select') item.v = oneLine(el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex].text : '', 40);
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') item.d = 1;
      if (r.bottom < 0 || r.top > vh) item.off = 1;   // 화면 밖(스크롤해야 보인다)
      S.els.push(el); out.push(item);
    }
    var de = document.documentElement;
    return { sn: S.sn, url: location.href.slice(0, 200), title: oneLine(document.title, 100), y: Math.round(window.scrollY), h: de.scrollHeight, vh: vh, text: oneLine(document.body ? document.body.innerText : '', 1800), els: out };
  }

  // ---------------- 위험 판단 ----------------
  var RISK = /결제|구매|주문|입금|송금|이체|전송|보내기|발송|게시|등록|삭제|제거|탈퇴|해지|환불|구독|가입|제출|신청|확정|로그아웃|\b(pay|payment|purchase|buy|checkout|order|send|submit|publish|post|delete|remove|unsubscribe|subscribe|sign\s?out|log\s?out|transfer|withdraw|place)\b/i;
  var RISK_HREF = /(logout|signout|delete|remove|unsubscribe|checkout|payment|purchase|order)/i;
  function formOf(el) { return el.form || (el.closest && el.closest('form')); }
  function postForm(f) {
    if (!f) return false;
    if (String(f.getAttribute('method') || '').toLowerCase() === 'post') return true;
    return !!f.querySelector('input[type=password]');
  }
  // 이 동작이 계정에 영향을 줄 수 있으면 이유 글, 아니면 ''
  function riskOf(el, a, aiRisk) {
    if (aiRisk) return 'AI가 계정에 영향이 가는 동작이라고 봤어요.';
    if (a.do === 'key') return /^Enter$/.test(a.key) && postForm(formOf(el)) ? '입력한 내용을 서버로 보내는 동작이에요.' : '';
    if (a.do !== 'click') return '';
    var txt = name(el) + ' ' + (el.value && el.tagName === 'INPUT' ? el.value : '');
    if (RISK.test(txt)) return '돈, 삭제, 전송, 가입처럼 계정에 영향이 갈 수 있어요.';
    if (el.tagName === 'A' && RISK_HREF.test(el.getAttribute('href') || '')) return '로그아웃, 삭제, 결제로 이어질 수 있는 링크예요.';
    var isSubmit = (el.tagName === 'BUTTON' && (el.getAttribute('type') || 'submit').toLowerCase() === 'submit') || (el.tagName === 'INPUT' && /^(submit|image)$/i.test(el.type));
    if (isSubmit && postForm(formOf(el))) return '입력한 내용을 서버로 보내는 단추예요.';
    return '';
  }

  // ---------------- 동작 ----------------
  function mouse(el) {
    var r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    try { el.focus({ preventScroll: true }); } catch (e) { /* 포커스를 못 받는 칸 */ }
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) { try { el.dispatchEvent(new (t.indexOf('pointer') === 0 && window.PointerEvent ? PointerEvent : MouseEvent)(t, o)); } catch (e) { /* 일부 사이트가 막는다 */ } });
    var tg = el.tagName === 'A' ? el.getAttribute('target') : null, hadTg = tg && tg !== '_self';
    if (hadTg) el.setAttribute('target', '_self');   // 새 창 막힘을 피하려고 이 탭에서 연다
    el.click();
    if (hadTg) el.setAttribute('target', tg);
  }
  function setValue(el, v) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, d = Object.getOwnPropertyDescriptor(proto, 'value');
    if (d && d.set) d.set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  var KEYS = { Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39 };
  function key(el, k) {
    var o = { key: k, code: k, keyCode: KEYS[k], which: KEYS[k], bubbles: true, cancelable: true };
    var ok = el.dispatchEvent(new KeyboardEvent('keydown', o));
    if (k === 'Enter') el.dispatchEvent(new KeyboardEvent('keypress', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
    if (ok && k === 'Enter') {
      var f = formOf(el);
      if (f && (el.tagName === 'INPUT' || el.tagName === 'SELECT')) { try { f.requestSubmit(); } catch (e) { f.submit(); } }
      else if (el.tagName === 'A' || el.tagName === 'BUTTON') mouse(el);
    }
  }

  async function act(m) {
    if (!S.started || S.stopped) return { ok: false, err: 'stopped' };
    var a = m.a || {}, el = null, say = oneLine(m.say, 60), n = m.n || S.n;
    S.n = n;
    var head = 'Taloric · ' + n + '단계 · ';
    if (a.do === 'click' || a.do === 'type' || (a.do === 'key' && a.n >= 0)) {
      if (m.sn !== S.sn) return { ok: false, err: 'stale' };
      el = S.els[a.n];
      if (!el || !el.isConnected) return { ok: false, err: 'no_element' };
    }
    if (a.do === 'key') { el = el || document.activeElement || document.body; if (!KEYS[a.key]) return { ok: false, err: 'bad' }; }
    if (el && el.getBoundingClientRect) { try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { /* 스크롤을 못 하는 칸 */ } await pause(250); box(el); }
    var label = el && el !== document.body ? name(el) : '';

    if (a.do === 'scroll') {
      var vh = window.innerHeight || 800, d = a.dir;
      show(head + (say || '스크롤'), true);
      if (!(await pause(500))) return { ok: false, err: 'stopped' };
      if (d === 'top') window.scrollTo(0, 0); else if (d === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight); else window.scrollBy(0, (d === 'up' ? -1 : 1) * Math.round(vh * 0.8));
      await pause(300);
      return { ok: true, did: 'scroll', y: Math.round(window.scrollY) };
    }
    if (a.do === 'type') {
      var kd = kind(el);
      if (kd === 'secret') { show(head + '이 칸은 직접 입력해 주세요.', true); await pause(2500); return { ok: false, err: 'secret' }; }
      var isSel = el.tagName === 'SELECT', isTxt = (el.tagName === 'INPUT' && kd === 'text') || el.tagName === 'TEXTAREA' || el.isContentEditable;
      if (!isSel && !isTxt) return { ok: false, err: 'not_input' };
      var text = String(a.text == null ? '' : a.text).slice(0, 500);
      show(head + (say || '입력') + '\n「' + oneLine(text, 80) + '」', true);
      if (!(await pause(700))) return { ok: false, err: 'stopped' };
      if (isSel) {
        var opt = Array.prototype.filter.call(el.options, function (o) { return oneLine(o.text, 80) === oneLine(text, 80); })[0] || Array.prototype.filter.call(el.options, function (o) { return oneLine(o.text, 80).indexOf(oneLine(text, 80)) >= 0; })[0];
        if (!opt) return { ok: false, err: 'no_option' };
        el.value = opt.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.isContentEditable && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
        el.focus(); try { document.execCommand('selectAll'); document.execCommand('insertText', false, text); } catch (e) { el.textContent = text; }
      } else { try { el.focus({ preventScroll: true }); } catch (e) { /* 포커스 불가 */ } setValue(el, text); }
      return { ok: true, did: 'type', t: label };
    }
    if (a.do === 'click' || a.do === 'key') {
      if (a.do === 'click' && (el.disabled || el.getAttribute('aria-disabled') === 'true')) return { ok: false, err: 'disabled' };
      var why = riskOf(el, a, m.risk === true);
      var what = a.do === 'key' ? (a.key + ' 키') : '「' + (label || '이 칸') + '」 누르기';
      if (why) {
        var c = await choose(head + (say || what) + '\n' + what + '\n' + why, ['허용', '건너뛰기']);
        if (c === -1) return { ok: false, err: 'stopped' };
        if (c === 1) { box(null); return { ok: false, err: 'skipped' }; }
      } else {
        show(head + (say || what), true);
        if (!(await pause(700))) return { ok: false, err: 'stopped' };
      }
      if (a.do === 'key') key(el, a.key); else mouse(el);
      await pause(200);
      box(null);
      return { ok: true, did: a.do, t: label };
    }
    return { ok: false, err: 'bad' };
  }

  // ---------------- 확장 배경과 주고받기 ----------------
  async function handle(m) {
    if (m.op === 'hi') return { ok: true, started: S.started && !S.stopped };
    if (m.op === 'approve') {
      var c = await choose('Taloric이 이 탭에서 하려는 일:\n「' + oneLine(m.goal, 200) + '」', ['시작', '취소'], true);
      if (c !== 0) { box(null); show('취소했어요.', false); clear(1200); return { ok: false }; }
      return { ok: true };
    }
    if (m.op === 'start') {
      S.started = true; S.stopped = false; S.goal = m.goal; S.sid = m.sid; S.n = m.n || 0;
      show('Taloric · ' + (S.n ? S.n + '단계 · ' : '') + oneLine(m.goal, 80), true);
      return { ok: true };
    }
    if (m.op === 'snap') return S.started && !S.stopped ? { ok: true, snap: snap() } : { ok: false, err: 'stopped' };
    if (m.op === 'pre') {
      if (!S.started || S.stopped) return { ok: false };
      show('Taloric · ' + m.n + '단계 · ' + (oneLine(m.say, 60) || '이동'), true);
      return { ok: await pause(700) };
    }
    if (m.op === 'act') return act(m);
    if (m.op === 'end') {
      S.started = false; S.stopped = false; box(null);
      if (m.msg) { show(oneLine(m.msg, 120), false); clear(3500); } else clear(0);
      return { ok: true };
    }
    return { ok: false };
  }
  chrome.runtime.onMessage.addListener(function (m, sender, send) {
    if (!m || m.from !== 'bg' || sender.id !== chrome.runtime.id) return false;
    handle(m).then(send, function () { send({ ok: false, err: 'agent' }); });
    return true;
  });
})();
