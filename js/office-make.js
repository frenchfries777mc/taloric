/* 워드·엑셀·파워포인트 파일 만들기. (js/office.js 와 함께 불러온다. TaloricOfficeCore.build)
   AI 가 쓴 글을 진짜 .xlsx .docx .pptx 로 바꾼다. 라이브러리 없이 XML 을 직접 써서 zip(압축 없이)으로 묶는다.
   - xlsx: CSV 글. "=== 시트: 이름" 줄로 시트를 나눈다. 숫자·쉼표 숫자·%·원·날짜는 진짜 숫자·날짜 칸으로, 첫 줄은 머리글(굵게, 고정, 필터).
           "=SUM(B2:B4)" 수식은 허용한 함수만 살리고 계산한 값도 같이 적는다. 허용하지 않은 수식은 그냥 글자로 둔다.
   - docx: 마크다운(제목, 목록, 표, 굵게·기울임·코드·링크, 인용, 코드 블록).
   - pptx: 마크다운. "---" 줄이 슬라이드 경계, 슬라이드의 첫 "#" 줄이 제목, "- " 줄은 글머리, 표는 진짜 표.
   모든 글은 XML 이스케이프를 거치고, 링크는 http(s) 만 쓴다. Node 에서도 돈다(test/office.test.js). */
(function (root) {
  'use strict';
  var C = root.TaloricOfficeCore || (typeof require === 'function' ? require('./office.js') : null);
  if (!C) return;
  var esc = C.esc, makeZip = C.makeZip, LIM = C.LIM;
  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var NS_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
  var NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
  var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var GREEN = '22B14C', DARK = '1F2A24', PALE = 'E6F4EA', LINE = 'A6B8AB';

  function rels(list) { return XML + '<Relationships xmlns="' + NS_REL + '">' + list.map(function (r) { return '<Relationship Id="' + r[0] + '" Type="' + r[1] + '" Target="' + esc(r[2]) + '"' + (r[3] ? ' TargetMode="External"' : '') + '/>'; }).join('') + '</Relationships>'; }
  function contentTypes(defaults, overrides) {
    return XML + '<Types xmlns="' + NS_CT + '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      overrides.map(function (o) { return '<Override PartName="/' + o[0] + '" ContentType="' + o[1] + '"/>'; }).join('') + '</Types>';
  }
  var RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  function core(title) {
    return XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + esc(title) + '</dc:title><dc:creator>Taloric</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().slice(0, 19) + 'Z</dcterms:created></cp:coreProperties>';
  }
  var CORE_CT = 'application/vnd.openxmlformats-package.core-properties+xml';
  var CORE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties';

  // ───────────────────────── 마크다운 조각 ─────────────────────────
  var RE_IN = /\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|~~([^~\n]+?)~~|\*([^*\s][^*\n]*?)\*|(^|[^\w])_([^_\s][^_\n]*?)_(?![\w])/g;
  // 글 → 조각들 [{t, b, i, s, code, href}]
  function inline(str, st, out) {
    st = st || {}; out = out || [];
    var re = new RegExp(RE_IN.source, 'g'), pos = 0, m;
    function plain(t) { if (t) out.push({ t: t, b: !!st.b, i: !!st.i, s: !!st.s, code: !!st.code, href: st.href || null }); }
    function sub(t, add) { var n = {}; for (var k in st) n[k] = st[k]; for (var k2 in add) n[k2] = add[k2]; inline(t, n, out); }
    while ((m = re.exec(str))) {
      plain(str.slice(pos, m.index)); pos = m.index + m[0].length;
      if (m[1] != null) sub(m[1], { b: true }); else if (m[2] != null) sub(m[2], { b: true });
      else if (m[3] != null) out.push({ t: m[3], b: !!st.b, i: !!st.i, s: !!st.s, code: true, href: st.href || null });
      else if (m[4] != null) sub(m[4], { href: m[5] });
      else if (m[6] != null) sub(m[6], { s: true });
      else if (m[7] != null) sub(m[7], { i: true });
      else if (m[9] != null) { plain(m[8]); sub(m[9], { i: true }); }
    }
    plain(str.slice(pos));
    return out;
  }
  function stripInline(s) { return inline(s).map(function (r) { return r.t; }).join(''); }

  function splitRow(l) { var s = l.trim(); if (s[0] === '|') s = s.slice(1); if (s[s.length - 1] === '|' && s[s.length - 2] !== '\\') s = s.slice(0, -1); return s.split(/(?<!\\)\|/).map(function (c) { return c.replace(/\\\|/g, '|').trim(); }); }
  var SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  // 마크다운 → 블록들
  function blocks(text) {
    var L = String(text).replace(/\r\n?/g, '\n').split('\n'), out = [], i = 0, m;
    function special(l) { return /^\s*(```|~~~)/.test(l) || /^\s{0,3}#{1,6}\s/.test(l) || /^\s*([-*+]|\d+[.)])\s+/.test(l) || /^\s*>/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l); }
    while (i < L.length) {
      var l = L[i];
      if (!l.trim()) { i++; continue; }
      if ((m = /^\s*(```|~~~)/.exec(l))) { var buf = []; i++; while (i < L.length && !new RegExp('^\\s*' + m[1]).test(L[i])) buf.push(L[i++]); i++; out.push({ t: 'code', lines: buf }); continue; }
      if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) { out.push({ t: 'h', n: m[1].length, text: m[2] }); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push({ t: 'hr' }); i++; continue; }
      if (l.indexOf('|') >= 0 && i + 1 < L.length && L[i + 1].indexOf('|') >= 0 && SEP.test(L[i + 1]) && splitRow(l).length >= 2) {
        var rows = [splitRow(l)]; i += 2;
        while (i < L.length && L[i].indexOf('|') >= 0 && L[i].trim()) rows.push(splitRow(L[i++]));
        out.push({ t: 'table', rows: rows }); continue;
      }
      if ((m = /^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/.exec(l))) {
        var ind = m[1].replace(/\t/g, '    ').length;
        out.push({ t: 'li', lvl: Math.min(2, Math.floor(ind / 2)), ordered: !!m[3], text: m[4] }); i++; continue;
      }
      if (/^\s*>/.test(l)) { var q = []; while (i < L.length && /^\s*>/.test(L[i])) q.push(L[i++].replace(/^\s*>\s?/, '')); out.push({ t: 'quote', lines: q }); continue; }
      var para = [l.trim()]; i++;
      while (i < L.length && L[i].trim() && !special(L[i]) && !(L[i].indexOf('|') >= 0 && i + 1 < L.length && SEP.test(L[i + 1]))) para.push(L[i++].trim());
      out.push({ t: 'p', lines: para });
    }
    return out;
  }
  function isNumCol(rows, c) { var v = rows.slice(1).map(function (r) { return String(r[c] == null ? '' : r[c]).trim(); }).filter(Boolean); return v.length >= 1 && v.every(function (x) { return /^[-+]?[\d,]*\.?\d+\s*(%|원|[A-Za-z가-힣]{0,2})$/.test(stripInline(x)); }); }

  // ───────────────────────── 엑셀 ─────────────────────────
  var FN = { SUM: 1, AVERAGE: 1, MIN: 1, MAX: 1, COUNT: 1, COUNTA: 1, ROUND: 1, ABS: 1, IF: 1 };
  function tokenize(f) {
    var re = /\s+|"(?:[^"]|"")*"|\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?|\d+(?:\.\d+)?|[A-Z][A-Z0-9.]*(?=\()|<>|<=|>=|[-+*\/^&()=,<>%]/y, out = [], pos = 0, m;
    if (f.length > 300) return null;
    while (pos < f.length) {
      re.lastIndex = pos; m = re.exec(f); if (!m || m.index !== pos) return null;
      pos = re.lastIndex; var t = m[0];
      if (/^\s+$/.test(t)) continue;
      if (/^[A-Z][A-Z0-9.]*$/.test(t) && !/^\$?[A-Z]{1,3}\$?\d/.test(t) && !FN[t]) return null;
      out.push(t);
    }
    return out.length ? out : null;
  }
  function parseRef(t) { var m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(t); return m ? { c: C.colIndex(m[1]), r: parseInt(m[2], 10) - 1 } : null; }
  // tokens 를 계산한다. get(r, c) 는 칸 값(숫자, 글, null). 계산 못 하면 던진다.
  function evalTokens(tk, get) {
    var p = 0;
    function peek() { return tk[p]; }
    function num(v) { if (v == null || v === '') return 0; if (typeof v === 'boolean') return v ? 1 : 0; var x = typeof v === 'number' ? v : Number(v); if (!isFinite(x)) throw new Error('value'); return x; }
    function flat(args) { var o = []; args.forEach(function (a) { if (Array.isArray(a)) a.forEach(function (x) { o.push(x); }); else o.push(a); }); return o; }
    function cmp() {
      var a = cat();
      while (/^(=|<>|<|>|<=|>=)$/.test(peek() || '')) {
        var op = tk[p++], b = cat(), x = typeof a === 'string' || typeof b === 'string' ? [String(a).toLowerCase(), String(b).toLowerCase()] : [num(a), num(b)];
        a = op === '=' ? x[0] === x[1] : op === '<>' ? x[0] !== x[1] : op === '<' ? x[0] < x[1] : op === '>' ? x[0] > x[1] : op === '<=' ? x[0] <= x[1] : x[0] >= x[1];
      }
      return a;
    }
    function cat() { var a = add(); while (peek() === '&') { p++; var b = add(); a = String(a == null ? '' : a) + String(b == null ? '' : b); } return a; }
    function add() { var a = mul(); while (peek() === '+' || peek() === '-') { var op = tk[p++], b = mul(); a = op === '+' ? num(a) + num(b) : num(a) - num(b); } return a; }
    function mul() { var a = pow(); while (peek() === '*' || peek() === '/') { var op = tk[p++], b = pow(); if (op === '*') a = num(a) * num(b); else { if (num(b) === 0) throw new Error('div0'); a = num(a) / num(b); } } return a; }
    function pow() { var a = unary(); while (peek() === '^') { p++; a = Math.pow(num(a), num(unary())); } return a; }
    function unary() { if (peek() === '-') { p++; return -num(unary()); } if (peek() === '+') { p++; return num(unary()); } return post(); }
    function post() { var a = prim(); while (peek() === '%') { p++; a = num(a) / 100; } return a; }
    function prim() {
      var t = tk[p++]; if (t == null) throw new Error('syntax');
      if (t === '(') { var v = cmp(); if (tk[p++] !== ')') throw new Error(/*i18n-skip*/ '괄호'); return v; }
      if (/^\d/.test(t)) return parseFloat(t);
      if (t[0] === '"') return t.slice(1, -1).replace(/""/g, '"');
      if (FN[t]) {
        if (tk[p++] !== '(') throw new Error(/*i18n-skip*/ '함수');
        var args = [];
        if (peek() === ')') p++; else { for (;;) { args.push(cmp()); var s = tk[p++]; if (s === ')') break; if (s !== ',') throw new Error(/*i18n-skip*/ '쉼표'); } }
        return call(t, args);
      }
      if (t.indexOf(':') > 0) {
        var ab = t.split(':'), a = parseRef(ab[0]), b = parseRef(ab[1]); if (!a || !b) throw new Error(/*i18n-skip*/ '범위');
        var r0 = Math.min(a.r, b.r), r1 = Math.max(a.r, b.r), c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c), o = [];
        if ((r1 - r0 + 1) * (c1 - c0 + 1) > 20000) throw new Error('range size');
        for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) o.push(get(r, c));
        return o;
      }
      var ref = parseRef(t); if (!ref) throw new Error(/*i18n-skip*/ '칸');
      return get(ref.r, ref.c);
    }
    function call(name, args) {
      var nums = function () { return flat(args).filter(function (x) { return typeof x === 'number'; }); };
      if (name === 'SUM') return nums().reduce(function (a, b) { return a + b; }, 0);
      if (name === 'AVERAGE') { var n = nums(); if (!n.length) throw new Error(/*i18n-skip*/ '평균'); return n.reduce(function (a, b) { return a + b; }, 0) / n.length; }
      if (name === 'MIN') { var m1 = nums(); return m1.length ? Math.min.apply(null, m1) : 0; }
      if (name === 'MAX') { var m2 = nums(); return m2.length ? Math.max.apply(null, m2) : 0; }
      if (name === 'COUNT') return nums().length;
      if (name === 'COUNTA') return flat(args).filter(function (x) { return x != null && x !== ''; }).length;
      if (name === 'ABS') return Math.abs(num(args[0]));
      if (name === 'ROUND') { var d = args.length > 1 ? num(args[1]) : 0, k = Math.pow(10, d), x = num(args[0]); return (x < 0 ? -1 : 1) * Math.round(Math.abs(x) * k + 1e-9) / k; }
      if (name === 'IF') { var cnd = args[0]; var truthy = typeof cnd === 'string' ? cnd !== '' : !!cnd; return truthy ? (args.length > 1 ? args[1] : true) : (args.length > 2 ? args[2] : false); }
      throw new Error(/*i18n-skip*/ '함수');
    }
    var v = cmp(); if (p !== tk.length) throw new Error(/*i18n-skip*/ '남은 글자');
    if (Array.isArray(v)) throw new Error('range only');
    return v;
  }
  function formulaTokens(src) {
    var f = String(src).slice(1).replace(/"(?:[^"]|"")*"|[^"]+/g, function (s) { return s[0] === '"' ? s : s.toUpperCase(); });
    return tokenize(f) ? { f: f, tk: tokenize(f) } : null;
  }

  // 글 한 칸 → { t:'n'|'s'|'f', v, s: 서식 번호 }
  var S = { def: 0, head: 1, int: 2, dec: 3, pct0: 4, pct2: 5, won: 6, date: 7, datetime: 8 };
  function ymd(y, m, d) { var dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null; }
  function serial(dt, h, mi) { return (dt.getTime() - Date.UTC(1899, 11, 30)) / 86400000 + (h || 0) / 24 + (mi || 0) / 1440; }
  function typed(raw) {
    var s = String(raw == null ? '' : raw), t = s.trim(), m;
    if (t === '') return null;
    if (t[0] === '=' && formulaTokens(t)) return { t: 'f', src: t };
    if ((m = /^[-+]?(0|[1-9]\d{0,14})(\.\d+)?$/.exec(t)) && t.replace(/\D/g, '').length <= 15) return { t: 'n', v: parseFloat(t), s: m[2] ? S.def : S.def };
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return { t: 'n', v: parseFloat(t.replace(/,/g, '')), s: /\./.test(t) ? S.dec : S.int };
    if ((m = /^(-?\d+(?:\.\d+)?)%$/.exec(t))) return { t: 'n', v: parseFloat(m[1]) / 100, s: /\./.test(m[1]) ? S.pct2 : S.pct0, pct: parseFloat(m[1]) };
    if ((m = /^(-?\d{1,3}(?:,\d{3})*|-?\d+)원$/.exec(t))) return { t: 'n', v: parseFloat(m[1].replace(/,/g, '')), s: S.won };
    if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(t))) { var dt = ymd(+m[1], +m[2], +m[3]); if (dt && (m[4] == null || (+m[4] < 24 && +m[5] < 60))) return { t: 'n', v: serial(dt, +m[4], +m[5]), s: m[4] != null ? S.datetime : S.date }; }
    return { t: 's', v: s };
  }
  function wcols(rows, c) { var w = 0; rows.slice(0, 200).forEach(function (r) { var v = String(r[c] == null ? '' : r[c]), x = 0; for (var i = 0; i < v.length; i++) x += v.charCodeAt(i) > 0x2e80 ? 2 : 1; if (x > w) w = x; }); return Math.max(8, Math.min(60, w + 2)); }

  function sheetName(raw, used) {
    var n = String(raw || '').replace(/[\[\]:*?\/\\]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 31) || /*i18n-skip*/ '시트';
    var base = n, k = 2; while (used[n.toLowerCase()]) { var suf = ' ' + k++; n = base.slice(0, 31 - suf.length) + suf; }
    used[n.toLowerCase()] = 1; return n;
  }
  // 글 → [{name, rows}]
  function splitSheets(text) {
    var L = String(text).replace(/\r\n?/g, '\n').split('\n'), sheets = [], cur = { name: '', lines: [] };
    L.forEach(function (l) { var m = /^===\s*(?:시트|sheet)\s*[:：]\s*(.+?)\s*$/i.exec(l); if (m) { if (cur.lines.length || sheets.length) sheets.push(cur); cur = { name: m[1], lines: [] }; } else cur.lines.push(l); });
    sheets.push(cur);
    return sheets.filter(function (s, i) { return s.lines.some(function (x) { return x.trim(); }) || i === 0; }).slice(0, LIM.outSheets)
      .map(function (s, i) { return { name: s.name || /*i18n-skip*/ '시트' + (i + 1), rows: C.parseCsv(s.lines.join('\n')).slice(0, LIM.outRows).map(function (r) { return r.slice(0, LIM.cols); }) }; });
  }

  function xlsx(text, title) {
    var sheets = splitSheets(text), used = {}, sst = [], sstMap = {}, files = [];
    function si(s) { if (sstMap[s] === undefined) { sstMap[s] = sst.length; sst.push(s); } return sstMap[s]; }
    var sheetXml = sheets.map(function (sh, idx) {
      var rows = sh.rows, ncol = rows.reduce(function (n, r) { return Math.max(n, r.length); }, 0) || 1, grid = [], cache = {}, busy = {};
      rows.forEach(function (r, ri) { grid[ri] = []; for (var c = 0; c < ncol; c++) grid[ri][c] = typed(r[c]); });
      function val(r, c) {
        var x = grid[r] && grid[r][c]; if (!x) return null;
        if (x.t === 'n') return x.pct != null ? x.pct / 100 : x.v;
        if (x.t === 's') return x.v;
        var key = r + ',' + c; if (key in cache) { if (cache[key] instanceof Error) throw cache[key]; return cache[key]; }
        if (busy[key]) throw new Error('cycle'); busy[key] = 1;
        try { var f = formulaTokens(x.src); cache[key] = evalTokens(f.tk, val); } catch (e) { cache[key] = e; throw e; } finally { busy[key] = 0; }
        return cache[key];
      }
      var head = rows.length >= 2 && grid[0].some(Boolean) && grid[0].every(function (x) { return !x || x.t === 's'; });
      var out = ['<row r="1"/>'], lastCol = C.colLetters(ncol - 1);
      out = rows.map(function (r, ri) {
        var cs = '';
        for (var c = 0; c < ncol; c++) {
          var x = grid[ri][c]; if (!x) { if (ri === 0 && head) cs += '<c r="' + C.cellRef(ri, c) + '" s="' + S.head + '"/>'; continue; }
          var ref = C.cellRef(ri, c), st = ri === 0 && head ? S.head : (x.s || 0);
          if (x.t === 'n') cs += '<c r="' + ref + '"' + (st ? ' s="' + st + '"' : '') + '><v>' + (x.pct != null ? String(x.pct / 100) : String(x.v)) + '</v></c>';
          else if (x.t === 's') cs += '<c r="' + ref + '"' + (st ? ' s="' + st + '"' : '') + ' t="s"><v>' + si(x.v) + '</v></c>';
          else {
            var f = formulaTokens(x.src), v; try { v = val(ri, c); } catch (e) { v = undefined; }
            var ts = typeof v === 'string' ? ' t="str"' : typeof v === 'boolean' ? ' t="b"' : '', vv = v === undefined ? '' : '<v>' + esc(typeof v === 'boolean' ? (v ? 1 : 0) : v) + '</v>';
            cs += '<c r="' + ref + '"' + (st ? ' s="' + st + '"' : '') + ts + '><f>' + esc(f.f) + '</f>' + vv + '</c>';
          }
        }
        return '<row r="' + (ri + 1) + '">' + cs + '</row>';
      });
      var cols = ''; for (var c = 0; c < ncol; c++) cols += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + wcols(rows, c) + '" customWidth="1"/>';
      var pane = head ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '';
      return XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + NS_R + '"><dimension ref="A1:' + lastCol + Math.max(1, rows.length) + '"/>' +
        '<sheetViews><sheetView workbookViewId="0"' + (idx === 0 ? ' tabSelected="1"' : '') + '>' + pane + '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
        '<cols>' + cols + '</cols><sheetData>' + out.join('') + '</sheetData>' + (head ? '<autoFilter ref="A1:' + lastCol + rows.length + '"/>' : '') + '</worksheet>';
    });
    var names = sheets.map(function (s) { return sheetName(s.name, used); });
    var styles = XML + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      /*i18n-skip*/ '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0&quot;원&quot;"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font><font><b/><sz val="11"/><color rgb="FF' + DARK + '"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF' + PALE + '"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF' + LINE + '"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
      [3, 4, 9, 10, 164, 165, 166].map(function (id) { return '<xf numFmtId="' + id + '" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'; }).join('') + '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    files.push(['[Content_Types].xml', contentTypes(0, [['xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'], ['xl/styles.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'], ['xl/sharedStrings.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml'], ['docProps/core.xml', CORE_CT]]
      .concat(sheets.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']; })))]);
    files.push(['_rels/.rels', rels([['rId1', RT + 'officeDocument', 'xl/workbook.xml'], ['rId2', CORE_REL, 'docProps/core.xml']])]);
    files.push(['docProps/core.xml', core(title || names[0])]);
    files.push(['xl/workbook.xml', XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + NS_R + '"><bookViews><workbookView/></bookViews><sheets>' +
      names.map(function (n, i) { return '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>']);
    files.push(['xl/_rels/workbook.xml.rels', rels(sheets.map(function (s, i) { return ['rId' + (i + 1), RT + 'worksheet', 'worksheets/sheet' + (i + 1) + '.xml']; }).concat([['rId' + (sheets.length + 1), RT + 'styles', 'styles.xml'], ['rId' + (sheets.length + 2), RT + 'sharedStrings', 'sharedStrings.xml']]))]);
    files.push(['xl/styles.xml', styles]);
    sheetXml.forEach(function (x, i) { files.push(['xl/worksheets/sheet' + (i + 1) + '.xml', x]); });
    files.push(['xl/sharedStrings.xml', XML + '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + sst.length + '" uniqueCount="' + sst.length + '">' + sst.map(function (s) { return '<si><t xml:space="preserve">' + esc(s) + '</t></si>'; }).join('') + '</sst>']);
    return makeZip(files);
  }

  // ───────────────────────── 워드 ─────────────────────────
  var W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + NS_R + '"';
  function wRuns(str, ctx, base) {
    return inline(str).map(function (r) {
      var pr = (base || '') + (r.code ? /*i18n-skip*/ '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="맑은 고딕" w:cs="Consolas"/>' : '') + (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + (r.s ? '<w:strike/>' : '') + (r.code ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2EE"/>' : '');
      var run = '<w:r>' + (pr || r.href ? '<w:rPr>' + (r.href ? '<w:rStyle w:val="Hyperlink"/>' : '') + pr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + esc(r.t) + '</w:t></w:r>';
      if (r.href) { var id = ctx.link(r.href); return '<w:hyperlink r:id="' + id + '" w:history="1">' + run + '</w:hyperlink>'; }
      return run;
    }).join('');
  }
  function docx(text, title) {
    var bl = blocks(text), body = [], links = [], numCount = 1, lastList = null, firstH = '';
    var ctx = { link: function (u) { var i = links.indexOf(u); if (i < 0) { links.push(u); i = links.length - 1; } return 'rIdL' + (i + 1); } };
    var nums = []; // 번호 목록마다 새 numId
    bl.forEach(function (b) {
      if (b.t !== 'li') lastList = null;
      if (b.t === 'h') { if (!firstH) firstH = stripInline(b.text); body.push('<w:p><w:pPr><w:pStyle w:val="Heading' + Math.min(3, b.n) + '"/></w:pPr>' + wRuns(b.text, ctx) + '</w:p>'); }
      else if (b.t === 'hr') body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="' + LINE + '"/></w:pBdr></w:pPr></w:p>');
      else if (b.t === 'code') (b.lines.length ? b.lines : ['']).forEach(function (l) { body.push('<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr><w:r><w:t xml:space="preserve">' + esc(l) + '</w:t></w:r></w:p>'); });
      else if (b.t === 'quote') body.push('<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr>' + b.lines.map(function (l, i) { return (i ? '<w:r><w:br/></w:r>' : '') + wRuns(l, ctx); }).join('') + '</w:p>');
      else if (b.t === 'li') {
        var id = 1;
        if (b.ordered) { if (!lastList || lastList.kind !== 'o') { numCount++; nums.push(numCount); lastList = { kind: 'o', id: numCount }; } id = lastList.id; }
        else if (!lastList || lastList.kind !== 'b') lastList = { kind: 'b', id: 1 };
        body.push('<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="' + b.lvl + '"/><w:numId w:val="' + id + '"/></w:numPr></w:pPr>' + wRuns(b.text, ctx) + '</w:p>');
      }
      else if (b.t === 'table') {
        var n = b.rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0), wd = Math.floor(9026 / n), right = [];
        for (var c = 0; c < n; c++) right.push(isNumCol(b.rows, c));
        var tbl = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="autofit"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + new Array(n + 1).join('<w:gridCol w:w="' + wd + '"/>') + '</w:tblGrid>';
        b.rows.forEach(function (r, ri) {
          tbl += '<w:tr>' + (ri === 0 ? '<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>');
          for (var c2 = 0; c2 < n; c2++) {
            tbl += '<w:tc><w:tcPr><w:tcW w:w="' + wd + '" w:type="dxa"/>' + (ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="' + PALE + '"/>' : '') + '</w:tcPr><w:p><w:pPr><w:spacing w:after="0" w:line="260" w:lineRule="auto"/>' + (right[c2] ? '<w:jc w:val="right"/>' : '') + '</w:pPr>' + wRuns(r[c2] == null ? '' : r[c2], ctx, ri === 0 ? '<w:b/>' : '') + '</w:p></w:tc>';
          }
          tbl += '</w:tr>';
        });
        body.push(tbl + '</w:tbl><w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>');
      }
      else body.push('<w:p>' + b.lines.map(function (l, i) { return (i ? '<w:r><w:br/></w:r>' : '') + wRuns(l, ctx); }).join('') + '</w:p>');
    });
    if (!body.length) body.push('<w:p/>');
    var document = XML + '<w:document ' + W_NS + '><w:body>' + body.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
    var H = function (id, n, sz, before, after, extra) { return '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>' + (extra || '') + '<w:spacing w:before="' + before + '" w:after="' + after + '"/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr><w:rPr><w:b/><w:color w:val="' + DARK + '"/><w:sz w:val="' + sz + '"/></w:rPr></w:style>'; };
    var styles = XML + '<w:styles ' + W_NS + /*i18n-skip*/ '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="맑은 고딕" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      H('', 1, 36, 360, 160, '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="' + GREEN + '"/></w:pBdr>') + H('', 2, 30, 280, 120) + H('', 3, 26, 220, 100) +
      '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="' + GREEN + '"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:color w:val="55605A"/></w:rPr></w:style>' +
      /*i18n-skip*/ '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F1F4F1"/><w:spacing w:after="0" w:line="264" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="맑은 고딕" w:cs="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
      '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (s) { return '<w:' + s + ' w:val="single" w:sz="4" w:space="0" w:color="' + LINE + '"/>'; }).join('') + '</w:tblBorders></w:tblPr></w:style></w:styles>';
    function lvls(kinds) {
      return kinds.map(function (k, i) { return '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + k[0] + '"/><w:lvlText w:val="' + k[1] + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + (720 + i * 360) + '" w:hanging="360"/></w:pPr></w:lvl>'; }).join('');
    }
    var numbering = XML + '<w:numbering ' + W_NS + '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>' + lvls([['bullet', '•'], ['bullet', '–'], ['bullet', '•']]) + '</w:abstractNum>' +
      '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' + lvls([['decimal', '%1.'], ['lowerLetter', '%2.'], ['lowerRoman', '%3.']]) + '</w:abstractNum>' +
      '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' + nums.map(function (n) { return '<w:num w:numId="' + n + '"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>'; }).join('') + '</w:numbering>';
    var WCT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
    return makeZip([
      ['[Content_Types].xml', contentTypes(0, [['word/document.xml', WCT + 'document.main+xml'], ['word/styles.xml', WCT + 'styles+xml'], ['word/numbering.xml', WCT + 'numbering+xml'], ['docProps/core.xml', CORE_CT]])],
      ['_rels/.rels', rels([['rId1', RT + 'officeDocument', 'word/document.xml'], ['rId2', CORE_REL, 'docProps/core.xml']])],
      ['docProps/core.xml', core(title || firstH || /*i18n-skip*/ '문서')],
      ['word/document.xml', document],
      ['word/_rels/document.xml.rels', rels([['rId1', RT + 'styles', 'styles.xml'], ['rId2', RT + 'numbering', 'numbering.xml']].concat(links.map(function (u, i) { return ['rIdL' + (i + 1), RT + 'hyperlink', u, 1]; })))],
      ['word/styles.xml', styles], ['word/numbering.xml', numbering]
    ]);
  }

  // ───────────────────────── 파워포인트 ─────────────────────────
  var P_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + NS_R + '" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  var SW = 12192000, SH = 6858000, MX = 609600;
  function slidesOf(text) {
    var L = String(text).replace(/\r\n?/g, '\n').split('\n'), cur = [], list = [], fence = false;
    L.forEach(function (l) { if (/^\s*(```|~~~)/.test(l)) fence = !fence; if (!fence && /^\s*-{3,}\s*$/.test(l)) { list.push(cur.join('\n')); cur = []; } else cur.push(l); });
    list.push(cur.join('\n'));
    return list.filter(function (s) { return s.trim(); }).slice(0, LIM.outSlides).map(function (s) {
      var bl = blocks(s), title = '', rest = [];
      bl.forEach(function (b) { if (b.t === 'h' && !title) title = b.text; else rest.push(b); });
      return { title: title, blocks: rest, firstH: bl[0] && bl[0].t === 'h' ? bl[0].n : 0 };
    });
  }
  function aRuns(str, sz, color, bold) {
    return inline(str).map(function (r) {
      return '<a:r><a:rPr lang="ko-KR"' + (sz ? ' sz="' + sz + '"' : '') + (r.b || bold ? ' b="1"' : '') + (r.i ? ' i="1"' : '') + (r.s ? ' strike="sngStrike"' : '') + ' dirty="0">' + (color ? '<a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>' : '') + (r.code ? '<a:latin typeface="Consolas"/>' : '') + '</a:rPr><a:t>' + esc(r.t) + '</a:t></a:r>';
    }).join('');
  }
  function wideLen(s) { var n = 0; for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) > 0x2e80 ? 2 : 1; return n; }
  function ph(id, name, attrs, xfrm, tx) {
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ' + attrs + '/></p:nvPr></p:nvSpPr><p:spPr>' + (xfrm || '') + '</p:spPr>' + tx + '</p:sp>';
  }
  function xf(x, y, w, h) { return '<a:xfrm><a:off x="' + x + '" y="' + y + '"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm>'; }
  var GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

  function slideXml(s, idx, first) {
    var sp = [], id = 2, items = s.blocks, hasTable = items.some(function (b) { return b.t === 'table'; });
    var textBl = items.filter(function (b) { return b.t !== 'table'; });
    var isTitleSlide = first && s.title && s.firstH === 1 && !items.some(function (b) { return b.t === 'li' || b.t === 'table' || b.t === 'code'; });
    var layout = isTitleSlide ? 1 : 2;
    var tsz = wideLen(s.title) > 56 ? 2800 : wideLen(s.title) > 40 ? 3200 : 0;
    if (isTitleSlide) {
      sp.push(ph(id++, 'Title ' + 1, 'type="ctrTitle"', '', '<p:txBody><a:bodyPr/><a:lstStyle/><a:p>' + aRuns(s.title, wideLen(s.title) > 40 ? 4000 : 0) + '</a:p></p:txBody>'));
      var sub = []; items.forEach(function (b) { if (b.t === 'p') b.lines.forEach(function (l) { sub.push('<a:p>' + aRuns(l) + '</a:p>'); }); else if (b.t === 'h') sub.push('<a:p>' + aRuns(b.text) + '</a:p>'); });
      if (sub.length) sp.push(ph(id++, 'Subtitle ' + 2, 'type="subTitle" idx="1"', '', '<p:txBody><a:bodyPr/><a:lstStyle/>' + sub.join('') + '</p:txBody>'));
    } else {
      if (s.title) sp.push(ph(id++, 'Title ' + 1, 'type="title"', '', '<p:txBody><a:bodyPr/><a:lstStyle/><a:p>' + aRuns(s.title, tsz) + '</a:p></p:txBody>'));
      var paras = [], lines = 0, cpl = hasTable ? 70 : 62;
      textBl.forEach(function (b) {
        if (b.t === 'li') { paras.push({ lvl: b.lvl, bullet: true, text: b.text, ord: b.ordered }); lines += Math.max(1, Math.ceil(wideLen(stripInline(b.text)) / (cpl - b.lvl * 6))); }
        else if (b.t === 'h') { paras.push({ lvl: 0, bullet: false, text: '**' + b.text + '**' }); lines++; }
        else if (b.t === 'p') b.lines.forEach(function (l) { paras.push({ lvl: 0, bullet: false, text: l }); lines += Math.max(1, Math.ceil(wideLen(stripInline(l)) / cpl)); });
        else if (b.t === 'quote') b.lines.forEach(function (l) { paras.push({ lvl: 0, bullet: false, text: '*' + l + '*' }); lines++; });
        else if (b.t === 'code') b.lines.forEach(function (l) { paras.push({ lvl: 0, bullet: false, text: '`' + l + '`' }); lines++; });
      });
      var sz = hasTable ? (lines > 4 ? 1600 : 1800) : lines <= 6 ? 2400 : lines <= 9 ? 2000 : lines <= 12 ? 1800 : lines <= 15 ? 1600 : 1400;
      var tableH = 0, trows = 0;
      items.forEach(function (b) { if (b.t === 'table') trows += b.rows.length; });
      if (paras.length) {
        var bh = hasTable ? Math.min(2000000, Math.round(lines * sz * 1.5 * 127 / 100 + 200000)) : 0, num = 0;
        sp.push(ph(id++, 'Content ' + 2, 'idx="1"', hasTable ? xf(MX, 1600200, SW - 2 * MX, bh) : '',
          '<p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paras.map(function (pr) {
            num = pr.ord ? num + 1 : 0;
            var ppr = pr.bullet ? (pr.lvl ? '<a:pPr lvl="' + pr.lvl + '">' : '<a:pPr>') + (pr.ord ? '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>' : '') + '</a:pPr>' : '<a:pPr marL="0" indent="0"><a:buNone/></a:pPr>';
            return '<a:p>' + ppr + aRuns(pr.text, sz - pr.lvl * 200) + '</a:p>';
          }).join('') + '</p:txBody>'));
        s._textH = bh;
      }
      items.forEach(function (b) {
        if (b.t !== 'table') return;
        var n = b.rows.reduce(function (m, r) { return Math.max(m, r.length); }, 1), W = SW - 2 * MX, cw = Math.floor(W / n), rh = 370840, top = 1600200 + (s._textH || 0) + (s._textH ? 150000 : 0), fs = n > 5 || b.rows.length > 9 ? 1200 : 1500;
        var right = []; for (var c = 0; c < n; c++) right.push(isNumCol(b.rows, c));
        var grid = new Array(n + 1).join('<a:gridCol w="' + cw + '"/>'), trs = b.rows.slice(0, 18).map(function (r, ri) {
          var tcs = ''; for (var c2 = 0; c2 < n; c2++) tcs += '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr' + (right[c2] ? ' algn="r"' : '') + '/>' + aRuns(r[c2] == null ? '' : r[c2], fs, ri === 0 ? 'FFFFFF' : DARK, ri === 0) + '<a:endParaRPr lang="ko-KR" sz="' + fs + '" dirty="0"/></a:p></a:txBody><a:tcPr anchor="ctr"><a:solidFill><a:srgbClr val="' + (ri === 0 ? '1F6F2F' : ri % 2 ? 'F4F8F5' : 'FFFFFF') + '"/></a:solidFill></a:tcPr></a:tc>';
          return '<a:tr h="' + rh + '">' + tcs + '</a:tr>';
        }).join('');
        sp.push('<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' + id++ + '" name="Table ' + id + '"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' + MX + '" y="' + top + '"/><a:ext cx="' + W + '" cy="' + (rh * Math.min(18, b.rows.length)) + '"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>' + grid + '</a:tblGrid>' + trs + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>');
      });
    }
    return { layout: layout, xml: XML + '<p:sld ' + P_NS + '><p:cSld><p:spTree>' + GRP + sp.join('') + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>' };
  }

  function lvlStyle(n, marL, ind, ch, sz) {
    return '<a:lvl' + n + 'pPr marL="' + marL + '" indent="' + ind + '" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="800"/></a:spcBef><a:buClr><a:srgbClr val="' + GREEN + '"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="' + ch + '"/><a:defRPr sz="' + sz + '" kern="1200"><a:solidFill><a:srgbClr val="' + DARK + '"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl' + n + 'pPr>';
  }
  var THEME = XML + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Taloric"><a:themeElements><a:clrScheme name="Taloric"><a:dk1><a:srgbClr val="1F2A24"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="14201A"/></a:dk2><a:lt2><a:srgbClr val="F4F8F5"/></a:lt2><a:accent1><a:srgbClr val="22B14C"/></a:accent1><a:accent2><a:srgbClr val="B5E61D"/></a:accent2><a:accent3><a:srgbClr val="1F6F2F"/></a:accent3><a:accent4><a:srgbClr val="4FAE68"/></a:accent4><a:accent5><a:srgbClr val="7FA38B"/></a:accent5><a:accent6><a:srgbClr val="55605A"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="7F4F9F"/></a:folHlink></a:clrScheme>' +
    /*i18n-skip*/ '<a:fontScheme name="Taloric"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface="맑은 고딕"/><a:cs typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface="맑은 고딕"/><a:cs typeface="Calibri"/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Taloric"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
    '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
  function barShape(id, x, y, w, h, color) {
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="Accent ' + id + '"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>' + xf(x, y, w, h) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></p:txBody></p:sp>';
  }
  function masterPh(id, name, attrs, geo, anchor, sample) {
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ' + attrs + '/></p:nvPr></p:nvSpPr><p:spPr>' + geo + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="' + anchor + '"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="ko-KR"/><a:t>' + sample + '</a:t></a:r></a:p></p:txBody></p:sp>';
  }
  function pptx(text, title) {
    var slides = slidesOf(text); if (!slides.length) slides = [{ title: title || '', blocks: [], firstH: 1 }];
    var built = slides.map(function (s, i) { return slideXml(s, i, i === 0); });
    var TX = 'application/vnd.openxmlformats-officedocument.presentationml.';
    var files = [];
    files.push(['[Content_Types].xml', contentTypes(0, [['ppt/presentation.xml', TX + 'presentation.main+xml'], ['ppt/slideMasters/slideMaster1.xml', TX + 'slideMaster+xml'], ['ppt/slideLayouts/slideLayout1.xml', TX + 'slideLayout+xml'], ['ppt/slideLayouts/slideLayout2.xml', TX + 'slideLayout+xml'], ['ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'], ['docProps/core.xml', CORE_CT]]
      .concat(built.map(function (b, i) { return ['ppt/slides/slide' + (i + 1) + '.xml', TX + 'slide+xml']; })))]);
    files.push(['_rels/.rels', rels([['rId1', RT + 'officeDocument', 'ppt/presentation.xml'], ['rId2', CORE_REL, 'docProps/core.xml']])]);
    files.push(['docProps/core.xml', core(title || (slides[0] && slides[0].title) || /*i18n-skip*/ '발표 자료')]);
    files.push(['ppt/presentation.xml', XML + '<p:presentation ' + P_NS + ' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' +
      built.map(function (b, i) { return '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 3) + '"/>'; }).join('') + '</p:sldIdLst><p:sldSz cx="' + SW + '" cy="' + SH + '"/><p:notesSz cx="6858000" cy="9144000"/>' +
      '<p:defaultTextStyle><a:defPPr><a:defRPr lang="ko-KR"/></a:defPPr></p:defaultTextStyle></p:presentation>']);
    files.push(['ppt/_rels/presentation.xml.rels', rels([['rId1', RT + 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', RT + 'theme', 'theme/theme1.xml']].concat(built.map(function (b, i) { return ['rId' + (i + 3), RT + 'slide', 'slides/slide' + (i + 1) + '.xml']; })))]);
    files.push(['ppt/theme/theme1.xml', THEME]);
    var clrMap = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
    files.push(['ppt/slideMasters/slideMaster1.xml', XML + '<p:sldMaster ' + P_NS + '><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>' + GRP +
      barShape(2, 0, 0, 182880, SH, GREEN) + masterPh(3, 'Title Placeholder 3', 'type="title"', xf(MX, 365760, SW - 2 * MX, 1005840), 'ctr', /*i18n-skip*/ '제목') + masterPh(4, 'Text Placeholder 4', 'type="body" idx="1"', xf(MX, 1600200, SW - 2 * MX, 4525963), 't', /*i18n-skip*/ '본문') +
      '</p:spTree></p:cSld>' + clrMap + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst>' +
      '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="3600" b="1" kern="1200"><a:solidFill><a:srgbClr val="' + DARK + '"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle>' +
      '<p:bodyStyle>' + lvlStyle(1, 342900, -342900, '•', 2400) + lvlStyle(2, 742950, -285750, '–', 2000) + lvlStyle(3, 1143000, -228600, '•', 1800) + '</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="ko-KR"/></a:defPPr></p:otherStyle></p:txStyles></p:sldMaster>']);
    files.push(['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', RT + 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', RT + 'slideLayout', '../slideLayouts/slideLayout2.xml'], ['rId3', RT + 'theme', '../theme/theme1.xml']])]);
    var lay = function (type, name, bg, shapes, show) { return XML + '<p:sldLayout ' + P_NS + ' type="' + type + '" preserve="1"' + (show ? '' : ' showMasterSp="0"') + '><p:cSld name="' + name + '">' + (bg ? '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + bg + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' : '') + '<p:spTree>' + GRP + shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'; };
    var lst = function (sz, color, bold, algn) { return '<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="' + algn + '"><a:buNone/><a:defRPr sz="' + sz + '"' + (bold ? ' b="1"' : '') + '><a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>'; };
    files.push(['ppt/slideLayouts/slideLayout1.xml', lay('title', 'Title Slide', '14201A',
      barShape(2, MX, 3380000, 1371600, 54864, 'B5E61D') +
      ph(3, 'Title 3', 'type="ctrTitle"', xf(MX, 1500000, SW - 2 * MX, 1800000), '<p:txBody><a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>' + lst(4800, 'B5E61D', true, 'l') + /*i18n-skip*/ '<a:p><a:r><a:rPr lang="ko-KR"/><a:t>제목</a:t></a:r></a:p></p:txBody>') +
      ph(4, 'Subtitle 4', 'type="subTitle" idx="1"', xf(MX, 3620000, SW - 2 * MX, 1500000), '<p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr>' + lst(2400, 'E6EFE9', false, 'l') + /*i18n-skip*/ '<a:p><a:r><a:rPr lang="ko-KR"/><a:t>부제목</a:t></a:r></a:p></p:txBody>'), false)]);
    files.push(['ppt/slideLayouts/slideLayout2.xml', lay('obj', 'Title and Content', '',
      ph(2, 'Title 2', 'type="title"', '', /*i18n-skip*/ '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>제목</a:t></a:r></a:p></p:txBody>') +
      ph(3, 'Content 3', 'idx="1"', '', /*i18n-skip*/ '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="ko-KR"/><a:t>본문</a:t></a:r></a:p></p:txBody>'), true)]);
    ['1', '2'].forEach(function (n) { files.push(['ppt/slideLayouts/_rels/slideLayout' + n + '.xml.rels', rels([['rId1', RT + 'slideMaster', '../slideMasters/slideMaster1.xml']])]); });
    built.forEach(function (b, i) {
      files.push(['ppt/slides/slide' + (i + 1) + '.xml', b.xml]);
      files.push(['ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', rels([['rId1', RT + 'slideLayout', '../slideLayouts/slideLayout' + b.layout + '.xml']])]);
    });
    return makeZip(files);
  }

  // ───────────────────────── 겉 함수 ─────────────────────────
  var MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  // ext 와 글 → Uint8Array (동기). 모르는 ext 면 던진다.
  function build(ext, text, title) {
    var t = String(text == null ? '' : text);
    if (ext === 'xlsx') return xlsx(t, title); if (ext === 'docx') return docx(t, title); if (ext === 'pptx') return pptx(t, title);
    throw new Error('unsupported format');
  }
  // 카드에 보일 한 줄 설명
  function info(ext, text) {
    var t = String(text || '');
    if (ext === 'xlsx') { var s = splitSheets(t); var rows = s.reduce(function (n, x) { return n + x.rows.length; }, 0); return (s.length > 1 ? '시트 ' + s.length + '개 · ' : '') + rows + '행'; }
    if (ext === 'pptx') return '슬라이드 ' + slidesOf(t).length + '장';
    if (ext === 'docx') return '';
    return '';
  }
  // 답 글 속 마크다운 표들 → CSV 글(시트마다 "=== 시트: 표 N")
  function tablesToSheets(text) {
    var tabs = blocks(text).filter(function (b) { return b.t === 'table'; });
    return tabs.slice(0, LIM.outSheets).map(function (b, i) { return (tabs.length > 1 ? /*i18n-skip*/ '=== 시트: 표 ' + (i + 1) + '\n' : '') + C.toCsv(b.rows.map(function (r) { return r.map(stripInline); })); }).join('\n');
  }
  C.build = build; C.info = info; C.MIME = MIME; C.tablesToSheets = tablesToSheets; C.typed = typed; C.evalTokens = evalTokens; C.formulaTokens = formulaTokens;
  C.blocks = blocks; C.inline = inline; C.splitSheets = splitSheets; C.slidesOf = slidesOf;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : globalThis);
