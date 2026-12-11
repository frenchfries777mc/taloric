// 서버 브라우저(webrun.js)가 열린 페이지 안에 넣는 코드. 확장(extension/agent.js)의 화면 읽기·위험 판단과 같은 규칙인데,
// 표시줄과 승인 창은 없다(승인은 Taloric 카드가 받는다). 문자열로 두는 이유: 번들러가 함수를 고치면(헬퍼 삽입) 페이지 안에서 깨지기 때문이다.
// 이 글 안에는 백틱과 ${ 를 쓰지 않는다(String.raw 템플릿이라서).
export const PAGE_JS = String.raw`(function () {
  'use strict';
  if (window.__tl && window.__tl.v === 3) return;
  var S = { sn: 0, els: [] };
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
    S.sn = Math.floor(Math.random() * 1e9) + 1; S.els = [];
    var out = [], list = document.querySelectorAll(SEL), vh = window.innerHeight || 700;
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
      if (r.bottom < 0 || r.top > vh) item.off = 1;
      S.els.push(el); out.push(item);
    }
    var de = document.documentElement;
    return { sn: S.sn, url: location.href.slice(0, 200), title: oneLine(document.title, 100), y: Math.round(window.scrollY), h: de.scrollHeight, vh: vh, text: oneLine(document.body ? document.body.innerText : '', 1800), els: out };
  }

  var RISK = /결제|구매|주문|입금|송금|이체|전송|보내기|발송|게시|등록|삭제|제거|탈퇴|해지|환불|구독|가입|제출|신청|확정|로그아웃|\b(pay|payment|purchase|buy|checkout|order|send|submit|publish|post|delete|remove|unsubscribe|subscribe|sign\s?out|log\s?out|transfer|withdraw|place)\b/i;
  var RISK_HREF = /(logout|signout|delete|remove|unsubscribe|checkout|payment|purchase|order)/i;
  function formOf(el) { return el.form || (el.closest && el.closest('form')); }
  function postForm(f) {
    if (!f) return false;
    if (String(f.getAttribute('method') || '').toLowerCase() === 'post') return true;
    return !!f.querySelector('input[type=password]');
  }
  function riskOf(el, a) {
    if (a.risk) return 'AI가 계정에 영향이 가는 동작이라고 봤어요.';
    if (a.do === 'key') return /^Enter$/.test(a.key) && postForm(formOf(el)) ? '입력한 내용을 서버로 보내는 동작이에요.' : '';
    if (a.do !== 'click') return '';
    var txt = name(el) + ' ' + (el.value && el.tagName === 'INPUT' ? el.value : '');
    if (RISK.test(txt)) return '돈, 삭제, 전송, 가입처럼 계정에 영향이 갈 수 있어요.';
    if (el.tagName === 'A' && RISK_HREF.test(el.getAttribute('href') || '')) return '로그아웃, 삭제, 결제로 이어질 수 있는 링크예요.';
    var isSubmit = (el.tagName === 'BUTTON' && (el.getAttribute('type') || 'submit').toLowerCase() === 'submit') || (el.tagName === 'INPUT' && /^(submit|image)$/i.test(el.type));
    if (isSubmit && postForm(formOf(el))) return '입력한 내용을 서버로 보내는 단추예요.';
    return '';
  }

  // 한 동작을 하기 전에 요소를 찾고 화면 가운데로 옮긴다. 진짜 클릭이 닿을 자리(x,y)와 위험 이유를 돌려준다.
  function prep(sn, n, a) {
    var el = null;
    if (a.do === 'click' || a.do === 'type' || (a.do === 'key' && typeof n === 'number' && n >= 0)) {
      if (sn !== S.sn) return { ok: false, err: 'stale' };
      el = S.els[n];
      if (!el || !el.isConnected) return { ok: false, err: 'no_element' };
    }
    if (a.do === 'key') el = el || document.activeElement || document.body;
    var label = el && el !== document.body ? name(el) : '', info = { ok: true, label: label, kind: el ? kind(el) : '' };
    if (el && el.getBoundingClientRect && el !== document.body) {
      try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { /* 스크롤을 못 하는 칸 */ }
      var r = el.getBoundingClientRect();
      info.x = Math.round(r.left + r.width / 2); info.y = Math.round(r.top + r.height / 2);
      var top = document.elementFromPoint(info.x, info.y);
      info.hit = !!top && (top === el || el.contains(top) || top.contains(el));
      info.box = { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    }
    if (a.do === 'click' && el && (el.disabled || el.getAttribute('aria-disabled') === 'true')) return { ok: false, err: 'disabled' };
    if (a.do === 'type') {
      if (info.kind === 'secret') return { ok: false, err: 'secret' };
      var isSel = el.tagName === 'SELECT', isTxt = (el.tagName === 'INPUT' && info.kind === 'text') || el.tagName === 'TEXTAREA' || el.isContentEditable;
      if (!isSel && !isTxt) return { ok: false, err: 'not_input' };
      info.sel = isSel;
    }
    if (a.do === 'click' || a.do === 'key') info.why = riskOf(el, a);
    S.cur = el;
    return info;
  }
  // 표시: 지금 대상 요소에 테두리를 그린다(화면 사진에 찍히게). 사진 뒤에 지운다.
  function mark() {
    unmark();
    var el = S.cur; if (!el || !el.getBoundingClientRect || el === document.body) return false;
    var r = el.getBoundingClientRect(), d = document.createElement('div');
    d.id = '__tl_mark';
    d.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:3px solid #e5484d;border-radius:6px;box-shadow:0 0 0 4px rgba(229,72,77,.3);left:' + (r.left - 3) + 'px;top:' + (r.top - 3) + 'px;width:' + (r.width + 6) + 'px;height:' + (r.height + 6) + 'px';
    (document.documentElement || document.body).appendChild(d);
    return true;
  }
  function unmark() { var d = document.getElementById('__tl_mark'); if (d && d.parentNode) d.parentNode.removeChild(d); }

  // 진짜 클릭을 못 보낼 때(요소가 가려졌거나 화면 밖) 쓰는 합성 클릭
  function click() {
    var el = S.cur; if (!el) return false;
    var r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    try { el.focus({ preventScroll: true }); } catch (e) { /* 포커스를 못 받는 칸 */ }
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) { try { el.dispatchEvent(new (t.indexOf('pointer') === 0 && window.PointerEvent ? PointerEvent : MouseEvent)(t, o)); } catch (e) { /* 일부 사이트가 막는다 */ } });
    el.click();
    return true;
  }
  // 링크가 새 창으로 열리지 않고 이 창에서 열리게 한다(서버 브라우저는 창 하나만 본다)
  function sameTab() {
    var el = S.cur; if (!el) return;
    var a = el.tagName === 'A' ? el : (el.closest && el.closest('a[target]'));
    if (a && a.getAttribute('target') && a.getAttribute('target') !== '_self') a.setAttribute('target', '_self');
    var f = formOf(el); if (f && f.getAttribute('target') && f.getAttribute('target') !== '_self') f.setAttribute('target', '_self');
  }
  // 글 칸에 커서를 두고 안의 글을 모두 골라 둔다(이어서 진짜 키 입력이 덮어쓴다)
  function focusSel() {
    var el = S.cur; if (!el) return false;
    try { el.focus({ preventScroll: true }); } catch (e) { return false; }
    try {
      if (el.isContentEditable && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') document.execCommand('selectAll');
      else if (el.select) el.select();
    } catch (e) { /* 선택을 못 하는 종류의 칸 */ }
    return true;
  }
  function focusEl() { var el = S.cur; if (!el) return false; try { el.focus({ preventScroll: true }); } catch (e) { /* 포커스 불가 */ } return true; }
  function setValue(v) {
    var el = S.cur; if (!el) return false;
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, d = Object.getOwnPropertyDescriptor(proto, 'value');
    if (d && d.set) d.set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function choose(text) {
    var el = S.cur; if (!el || el.tagName !== 'SELECT') return false;
    var want = oneLine(text, 80);
    var opt = Array.prototype.filter.call(el.options, function (o) { return oneLine(o.text, 80) === want; })[0] || Array.prototype.filter.call(el.options, function (o) { return oneLine(o.text, 80).indexOf(want) >= 0; })[0];
    if (!opt) return false;
    el.value = opt.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function scroll(d) {
    var vh = window.innerHeight || 700;
    if (d === 'top') window.scrollTo(0, 0); else if (d === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight); else window.scrollBy(0, (d === 'up' ? -1 : 1) * Math.round(vh * 0.8));
    return Math.round(window.scrollY);
  }
  window.__tl = { v: 3, snap: snap, prep: prep, mark: mark, unmark: unmark, click: click, sameTab: sameTab, focusSel: focusSel, focusEl: focusEl, setValue: setValue, choose: choose, scroll: scroll };
})()`;
