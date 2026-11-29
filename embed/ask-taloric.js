/* 사이트 글에서 글을 고르면 "Taloric에게 묻기" 버튼을 띄우는 작은 스크립트 (의존 없음, 약 3KB)
   붙이는 법: 사이트 페이지의 </body> 앞에 한 줄.
     <script src="https://(Taloric 주소)/embed/ask-taloric.js" defer></script>
   - 버튼을 누르면 Taloric 이 새 탭으로 열리고, 고른 글(1,000자까지)과 이 페이지의 제목, 주소(쿼리 없이)가 주소 조각(#ask=…)으로 넘어간다.
     주소 조각은 서버로 가지 않는다. 이 스크립트는 아무것도 저장하거나 어디로 보내지 않는다.
   - 끄기: 사용자가 끌 수 있다(localStorage 'taloric.askbtn' = '0', 또는 TaloricAskButton.setEnabled(false)). 사이트 설정에 스위치를 달 때 쓴다.
   - 입력칸, 글 입력창, 편집 영역 안의 선택에는 안 뜬다. 일부 영역에서는 끄려면 그 안쪽에 data-no-taloric 을 붙인다.
   - 선택 사항(script 태그의 data- 속성): data-taloric="https://…/" Taloric 주소(기본: 이 스크립트 주소의 한 단계 위),
     data-selector="main, article" 이 안의 글에서만 뜬다, data-label="묻기" 버튼 글자. */
(function (root) {
  'use strict';
  var MAX = 1000, MIN = 2;

  function cap(s) { return String(s).replace(/\r\n?/g, '\n').replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX); }

  // 글자(UTF-8) → base64url
  function b64url(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 4096) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // 넘길 것: 고른 글 t, 페이지 제목 h, 페이지 주소 u(쿼리 없이, 주소 조각은 사이트 안 이동용이라 남긴다)
  function payload(text, title, loc) {
    return { v: 1, t: cap(text), h: String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80), u: String(loc.origin + loc.pathname + (loc.hash || '')).slice(0, 300) };
  }
  function link(base, p) { return String(base).replace(/#.*$/, '').replace(/\/?$/, '/') + '#ask=' + b64url(JSON.stringify(p)); }

  var api = { cap: cap, b64url: b64url, payload: payload, link: link, MAX: MAX };
  var doc = root.document;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (!doc) return;
  if (root.__taloricAskLoaded) return;
  root.__taloricAskLoaded = true;
  // 사이트 쪽 스위치: 사용자가 끄면 버튼이 안 뜬다(이 브라우저에만 저장). 사이트 설정 화면에서 root.TaloricAskButton.setEnabled(false) 로 끈다.
  var SW = 'taloric.askbtn';
  function isOn() { try { return root.localStorage.getItem(SW) !== '0'; } catch (e) { return true; } }
  root.TaloricAskButton = { enabled: isOn, setEnabled: function (v) { try { root.localStorage.setItem(SW, v ? '1' : '0'); } catch (e) { /* 무시 */ } if (!v) hide(); } };

  var me = doc.currentScript, opt = function (k) { return me && me.getAttribute('data-' + k) || ''; };
  var base = opt('taloric');
  if (!base && me && me.src) { try { base = new URL('../', me.src).href; } catch (e) { base = ''; } }
  if (!/^https:\/\/|^http:\/\/localhost[:/]/.test(base)) return;   // Taloric 주소를 모르면 아무것도 하지 않는다
  var scope = opt('selector'), label = opt('label') || 'Taloric에게 묻기';

  var btn = null, timer = 0, text = '';

  function ensure() {
    if (btn) return btn;
    btn = doc.createElement('button');
    btn.type = 'button'; btn.textContent = label; btn.hidden = true;
    btn.setAttribute('aria-label', 'Taloric에게 선택한 글 묻기'); btn.setAttribute('data-no-taloric', '');
    btn.style.cssText = 'position:fixed;z-index:2147483000;display:none;margin:0;padding:7px 12px;border:1px solid #1d8f3d;border-radius:999px;background:#b5e61d;color:#000;font:600 14px/1.2 system-ui,-apple-system,"Segoe UI","Malgun Gothic",sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35);cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent';
    // 눌러도 고른 글이 풀리지 않게
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'touch') e.preventDefault(); });
    btn.addEventListener('click', function () {
      var t = text; hide();
      if (!t) return;
      root.open(link(base, payload(t, doc.title, root.location)), '_blank', 'noopener');
    });
    doc.body.appendChild(btn);
    return btn;
  }
  function hide() { if (btn) { btn.hidden = true; btn.style.display = 'none'; } text = ''; }

  function blocked(node) {
    var e = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!e || !e.closest) return true;
    if (e.closest('input,textarea,select,button,script,style,[contenteditable],[contenteditable="true"],[data-no-taloric]')) return true;
    if (scope && !e.closest(scope)) return true;
    return false;
  }

  function place() {
    if (!isOn()) return hide();
    var sel = root.getSelection && root.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return hide();
    var t = cap(sel.toString());
    if (t.replace(/\s/g, '').length < MIN) return hide();
    var r = sel.getRangeAt(0);
    if (blocked(r.startContainer) || blocked(r.endContainer) || blocked(r.commonAncestorContainer)) return hide();
    var rects = r.getClientRects(), last = rects.length ? rects[rects.length - 1] : r.getBoundingClientRect();
    if (!last || (!last.width && !last.height)) return hide();
    text = t;
    var b = ensure(); b.hidden = false; b.style.display = 'block';
    var w = b.offsetWidth || 140, vw = root.innerWidth, vh = root.innerHeight;
    var x = Math.min(Math.max(8, last.right - w), vw - w - 8), y = last.bottom + 10;
    if (y + 44 > vh) y = Math.max(8, last.top - 44);   // 아래가 모자라면 위로
    b.style.left = x + 'px'; b.style.top = y + 'px';
  }
  function later() { clearTimeout(timer); timer = setTimeout(place, 160); }

  doc.addEventListener('selectionchange', later);
  doc.addEventListener('mouseup', later);
  doc.addEventListener('touchend', later);
  doc.addEventListener('keyup', function (e) { if (e.key === 'Escape') hide(); else later(); });
  root.addEventListener('scroll', function () { if (btn && !btn.hidden) later(); }, { passive: true });
  root.addEventListener('resize', later);
})(typeof window !== 'undefined' ? window : globalThis);
