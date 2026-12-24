/* 워드·엑셀·파워포인트 연결부 (TaloricOfficeUI). 무거운 읽기·만들기 코드(js/office.js, js/office-make.js)는 쓸 때 처음 불러온다.
   - read(file): 올린 .xlsx .docx .pptx 를 이 브라우저 안에서 글로 바꾼다(js/attach.js 가 부른다).
   - download(ext, text, name): 파일 카드의 글을 진짜 파일로 만들어 내려받는다(js/artifact.js 가 부른다. 누를 때만). pdf 는 js/pdfmake.js 와 한글 글꼴을 그때 불러온다.
   - tableAttach(box, msg): 답 속에 마크다운 표가 있으면 👍/👎 줄에 엑셀 받기 아이콘을 붙인다(표가 여러 개면 시트로 나눈다). 아이콘만, 누를 때만 만든다.
   순수 함수(kind, hasTable)는 Node 에서도 돈다(test/office.test.js). */
(function (root) {
  'use strict';
  var OFFICE = { docx: 1, xlsx: 1, pptx: 1 }, LEGACY = { doc: 1, xls: 1, ppt: 1, hwp: 1, odt: 1, ods: 1, odp: 1 };
  function extOf(name) { var i = String(name).lastIndexOf('.'); return i > 0 ? String(name).slice(i + 1).toLowerCase() : ''; }
  // 'office'(읽을 수 있음) | 'legacy'(옛 형식) | null
  function kind(name) { var e = extOf(name); return OFFICE[e] ? 'office' : Object.prototype.hasOwnProperty.call(LEGACY, e) ? 'legacy' : null; }
  function legacyHint() { return '옛 형식이에요. 새 형식(.xlsx, .docx, .pptx)으로 저장해서 올려 주세요'; }
  // 마크다운 표(머리글 + --- 줄 + 데이터 줄)가 있는지
  function hasTable(text) { return /^\s*\|?[^\n]*\|[^\n]*\n\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/m.test(String(text || '')); }

  var api = { kind: kind, legacyHint: legacyHint, hasTable: hasTable, extOf: extOf };
  if (typeof document === 'undefined') { if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricOfficeUI = api; return; }

  var loadP = null;
  function loadScript(src) {
    return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.async = false; s.onload = ok; s.onerror = function () { no(new Error('파일 도구를 불러오지 못했어요')); }; document.head.appendChild(s); });
  }
  function load() {
    if (root.TaloricOfficeCore && root.TaloricOfficeCore.build) return Promise.resolve(root.TaloricOfficeCore);
    if (!loadP) loadP = loadScript('js/office.js').then(function () { return loadScript('js/office-make.js'); }).then(function () { return root.TaloricOfficeCore; }, function (e) { loadP = null; throw e; });
    return loadP;
  }
  // PDF: 같은 마크다운 읽기(js/office-make.js)를 쓰고, 한글 글꼴(2MB)은 PDF 를 처음 받을 때 한 번만 불러온다
  var pdfP = null, fontP = null;
  function loadPdf() {
    if (root.TaloricPdfMake && root.TaloricPdfMake.build) return Promise.resolve(root.TaloricPdfMake);
    if (!pdfP) pdfP = load().then(function () { return loadScript('js/pdfmake.js'); }).then(function () { if (!root.TaloricPdfMake) throw new Error(/*i18n-skip*/'PDF 도구를 불러오지 못했어요'); return root.TaloricPdfMake; }, function (e) { pdfP = null; throw e; });
    return pdfP;
  }
  function pdfFont(P) {
    if (!fontP) fontP = root.fetch(P.FONT).then(function (r) { if (!r.ok) throw new Error(/*i18n-skip*/'글꼴을 불러오지 못했어요'); return r.arrayBuffer(); }).catch(function (e) { fontP = null; throw e; });
    return fontP;
  }
  function read(file, name) { return load().then(function (C) { return file.arrayBuffer().then(function (buf) { return C.read(name, buf); }); }); }

  function save(bytes, ext, name) {
    var url = root.URL.createObjectURL(new Blob([bytes], { type: ext === 'pdf' ? 'application/pdf' : (root.TaloricOfficeCore.MIME[ext] || 'application/octet-stream') }));
    var a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { root.URL.revokeObjectURL(url); }, 10000);
  }
  function download(ext, text, name) {
    if (ext === 'pdf') return loadPdf().then(function (P) { return pdfFont(P).then(function (f) { return P.build(text, String(name || '').replace(/\.[^.]+$/, ''), f); }); }).then(function (bytes) { save(bytes, 'pdf', name); });
    return load().then(function (C) { save(C.build(ext, text, String(name || '').replace(/\.[^.]+$/, '')), ext, name); });
  }
  function info(ext, text) { return root.TaloricOfficeCore && root.TaloricOfficeCore.info ? root.TaloricOfficeCore.info(ext, text) : ''; }

  function icon() {
    var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'fb-svg'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    var p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14');
    s.appendChild(p); return s;
  }
  function tableAttach(box, msg) {
    if (!box || !msg || typeof msg.text !== 'string' || !hasTable(msg.text) || box.querySelector('.fb-btn.xls')) return null;
    var btn = document.createElement('button'), note = box.querySelector('.fb-note');
    btn.type = 'button'; btn.className = 'fb-btn xls'; btn.title = '표를 엑셀로 받기'; btn.setAttribute('aria-label', '표를 엑셀로 받기'); btn.appendChild(icon());
    btn.onclick = function () {
      if (btn.disabled) return; btn.disabled = true;
      var say = function (t) { if (note) { note.textContent = t; setTimeout(function () { if (note.textContent === t) note.textContent = ''; }, 2400); } };
      load().then(function (C) { var csv = C.tablesToSheets(msg.text); if (!csv.trim()) throw new Error('표를 찾지 못했어요'); save(C.build('xlsx', csv, /*i18n-skip*/ '표'), 'xlsx', /*i18n-skip*/ '표.xlsx'); say('엑셀로 받았어요'); })
        .then(function () { btn.disabled = false; }, function (e) { btn.disabled = false; say((e && e.message) || '만들지 못했어요'); });
    };
    box.insertBefore(btn, note || null);
    return btn;
  }
  api.load = load; api.read = read; api.download = download; api.info = info; api.tableAttach = tableAttach;
  root.TaloricOfficeUI = api;
})(typeof window !== 'undefined' ? window : globalThis);
