/* 워드·엑셀·파워포인트 파일 읽기와 만들기. (TaloricOffice)
   이 파일은 필요할 때만 불러온다(js/office-ui.js 의 TaloricOfficeUI.load). 라이브러리 없이 zip 과 XML 을 직접 다룬다.
   - 읽기(올리기): .xlsx .docx .pptx 를 이 브라우저 안에서 글로 바꾼다. 파일은 서버로 가지 않는다.
       xlsx → 시트별 CSV(날짜는 날짜 글로), docx → 제목·목록·표를 마크다운 모양 글로, pptx → 슬라이드별 글(발표자 노트 포함).
   - 만들기(받기): AI 가 쓴 글(CSV, 마크다운, 슬라이드 마크다운)을 진짜 .xlsx .docx .pptx 로 만든다.
       엑셀의 =SUM(B2:B4) 같은 수식은 허용한 함수만 살리고, 계산한 값도 같이 적어 미리보기 앱에서도 숫자가 보인다.
   - 압축 파일 안의 크기를 미리 한도로 막는다(zip 폭탄). 암호 파일·옛 형식(.xls .doc .ppt)은 읽지 않는다.
   순수 함수라 Node 에서도 돈다(test/office.test.js). */
(function (root) {
  'use strict';

  var LIM = {
    bytes: 20971520,      // 올리는 파일 크기 20MB
    part: 62914560,       // 압축 안의 파일 하나를 풀었을 때 60MB
    total: 157286400,     // 풀린 전체 150MB
    entries: 3000,
    rows: 50000, cols: 60, sheets: 12,
    slides: 80, outSlides: 40, outRows: 5000, outSheets: 8
  };
  var enc = new TextEncoder(), dec = new TextDecoder('utf-8');
  function u8(x) { return x instanceof Uint8Array ? x : new Uint8Array(x); }

  // ───────────────────────── XML 글 다루기 ─────────────────────────
  var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function unesc(s) {
    return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (m, e) {
      if (e[0] === '#') { var c = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(c); } catch (x) { return ''; } }
      return ENT[e];
    });
  }
  // XML 1.0 에 못 쓰는 글자(제어 문자, 짝 없는 서로게이트)를 빼고 이스케이프
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, function (m, p) { return p || ''; })
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function attrOf(tag, name) {
    var m = new RegExp('(?:^|[\\s<])' + name.replace(/[:.]/g, '\\$&') + '\\s*=\\s*"([^"]*)"').exec(tag);
    return m ? unesc(m[1]) : null;
  }

  // ───────────────────────── zip 읽기 ─────────────────────────
  function u16(b, i) { return b[i] | (b[i + 1] << 8); }
  function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; }

  function inflateRaw(data, cap) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('이 브라우저는 압축 파일을 풀 수 없어요'));
    var ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(), r = ds.readable.getReader(), chunks = [], got = 0;
    w.write(data).then(function () { return w.close(); }).catch(function () { /* 읽는 쪽에서 오류가 난다 */ });
    function pump() {
      return r.read().then(function (x) {
        if (x.done) return;
        got += x.value.length;
        if (got > cap) { r.cancel().catch(function () {}); throw new Error('압축을 풀면 너무 커요'); }
        chunks.push(x.value); return pump();
      });
    }
    return pump().then(function () {
      var out = new Uint8Array(got), o = 0; chunks.forEach(function (c) { out.set(c, o); o += c.length; }); return out;
    }, function (e) { throw new Error(e && /너무 커/.test(e.message) ? e.message : '파일이 깨졌어요'); });
  }

  // 압축 파일 → { has(name), text(name), list } . 암호가 걸렸거나 zip64 면 던진다.
  function openZip(buf) {
    var b = u8(buf), n = b.length, i, eocd = -1;
    if (n < 22) throw new Error('올바른 파일이 아니에요');
    for (i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) { eocd = i; break; }
    if (eocd < 0) throw new Error('올바른 파일이 아니에요');
    var count = u16(b, eocd + 10), cdOff = u32(b, eocd + 16);
    if (count === 0xffff || cdOff === 0xffffffff) throw new Error('너무 큰 압축 파일이에요');
    if (count > LIM.entries) throw new Error('파일 안에 든 것이 너무 많아요');
    var map = {}, p = cdOff, total = 0;
    for (i = 0; i < count; i++) {
      if (p + 46 > n || u32(b, p) !== 0x02014b50) throw new Error('올바른 파일이 아니에요');
      var flags = u16(b, p + 8), method = u16(b, p + 10), csize = u32(b, p + 20), usize = u32(b, p + 24), nl = u16(b, p + 28), el = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
      var name = dec.decode(b.subarray(p + 46, p + 46 + nl));
      if (flags & 1) throw new Error('암호가 걸린 파일은 못 읽어요');
      total += usize;
      if (usize > LIM.part || total > LIM.total) throw new Error('압축을 풀면 너무 커요');
      map[name] = { method: method, csize: csize, usize: usize, off: off };
      p += 46 + nl + el + cl;
    }
    function bytes(name) {
      var e = map[name]; if (!e) return Promise.resolve(null);
      var h = e.off; if (h + 30 > n || u32(b, h) !== 0x04034b50) return Promise.reject(new Error('올바른 파일이 아니에요'));
      var start = h + 30 + u16(b, h + 26) + u16(b, h + 28), data = b.subarray(start, start + e.csize);
      if (e.method === 0) return Promise.resolve(data.slice());
      if (e.method === 8) return inflateRaw(data, Math.min(LIM.part, e.usize + 1024));
      return Promise.reject(new Error('이 압축 방식은 못 읽어요'));
    }
    return {
      has: function (nm) { return !!map[nm]; },
      names: function () { return Object.keys(map); },
      bytes: bytes,
      text: function (nm) { return bytes(nm).then(function (x) { return x ? dec.decode(x).replace(/^﻿/, '') : null; }); }
    };
  }

  // ───────────────────────── zip 쓰기(압축 없이 담기) ─────────────────────────
  var CRC = (function () { var t = new Uint32Array(256); for (var i = 0; i < 256; i++) { var c = i; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  function crc32(d) { var c = 0xffffffff; for (var i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  // files: [[이름, 글 또는 Uint8Array]] → Uint8Array
  function makeZip(files) {
    var parts = [], central = [], off = 0, DT = 0x5821, TM = 0;   // 2024-01-01 00:00
    function w16(v) { return [v & 255, (v >>> 8) & 255]; }
    function w32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var nm = enc.encode(f[0]), d = typeof f[1] === 'string' ? enc.encode(f[1]) : u8(f[1]), crc = crc32(d);
      var lh = [0x50, 0x4b, 3, 4].concat(w16(20), w16(0x0800), w16(0), w16(TM), w16(DT), w32(crc), w32(d.length), w32(d.length), w16(nm.length), w16(0));
      parts.push(Uint8Array.from(lh), nm, d);
      central.push(Uint8Array.from([0x50, 0x4b, 1, 2].concat(w16(20), w16(20), w16(0x0800), w16(0), w16(TM), w16(DT), w32(crc), w32(d.length), w32(d.length), w16(nm.length), w16(0), w16(0), w16(0), w16(0), w32(0), w32(off))), nm);
      off += lh.length + nm.length + d.length;
    });
    var cdSize = 0; central.forEach(function (c) { cdSize += c.length; });
    var end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0].concat(w16(files.length), w16(files.length), w32(cdSize), w32(off), w16(0)));
    var all = parts.concat(central, [end]), total = 0; all.forEach(function (x) { total += x.length; });
    var out = new Uint8Array(total), o = 0; all.forEach(function (x) { out.set(x, o); o += x.length; });
    return out;
  }

  // ───────────────────────── CSV ─────────────────────────
  function parseCsv(text, delim) {
    var s = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (!delim) {
      var first = s.split('\n', 1)[0] || '', t = (first.match(/\t/g) || []).length, c = (first.match(/,/g) || []).length, sc = (first.match(/;/g) || []).length;
      delim = t > c && t >= sc ? '\t' : sc > c ? ';' : ',';
    }
    var rows = [], row = [], cell = '', q = false, i, ch;
    for (i = 0; i < s.length; i++) {
      ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); cell = ''; rows.push(row); row = []; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    while (rows.length && rows[rows.length - 1].every(function (x) { return x === ''; })) rows.pop();
    return rows;
  }
  function toCsv(rows) {
    return rows.map(function (r) {
      return r.map(function (v) { v = String(v == null ? '' : v); return /[",\n\r\t]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
    }).join('\n');
  }

  // ───────────────────────── 엑셀 읽기 ─────────────────────────
  function colIndex(letters) { var n = 0; for (var i = 0; i < letters.length; i++) n = n * 26 + letters.charCodeAt(i) - 64; return n - 1; }
  function colLetters(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function cellRef(r, c) { return colLetters(c) + (r + 1); }
  function plainNum(v) { var x = Number(v); return isFinite(x) ? String(Number(x.toPrecision(15))) : String(v); }

  var DATE_IDS = {}; [14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58].forEach(function (k) { DATE_IDS[k] = 'd'; });
  [18, 19, 20, 21, 45, 46, 47].forEach(function (k) { DATE_IDS[k] = 't'; });
  DATE_IDS[22] = 'dt';
  function kindOfFormat(code) {
    var c = String(code).replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?!h|m|s)[^\]]*\]/gi, '').replace(/_./g, '');
    if (/general/i.test(c) || !/[ymdhs]/i.test(c)) return null;
    var hasD = /[yd]/i.test(c) || /m/i.test(c) && !/[hs]/i.test(c), hasT = /[hs]/i.test(c);
    return hasD && hasT ? 'dt' : hasT ? 't' : 'd';
  }
  function serialText(v, kind, d1904) {
    var x = Number(v); if (!isFinite(x)) return String(v);
    var ms = Math.round((x - (d1904 ? 0 : 0)) * 86400) * 1000, base = d1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30), d = new Date(base + ms);
    if (isNaN(d.getTime())) return String(v);
    var iso = d.toISOString();
    if (kind === 't') return iso.slice(11, 16);
    if (kind === 'dt' && x % 1) return iso.slice(0, 10) + ' ' + iso.slice(11, 16);
    return iso.slice(0, 10);
  }
  function xmlDir(path) { var i = path.lastIndexOf('/'); return i < 0 ? '' : path.slice(0, i + 1); }
  function resolve(dir, target) {
    if (target[0] === '/') return target.slice(1);
    var parts = (dir + target).split('/'), out = [];
    parts.forEach(function (p) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); });
    return out.join('/');
  }
  function relsOf(z, part) {
    var dir = xmlDir(part), nm = dir + '_rels/' + part.slice(dir.length) + '.rels';
    return z.text(nm).then(function (x) {
      var map = {}; if (!x) return map;
      (x.match(/<Relationship\b[^>]*>/g) || []).forEach(function (t) { var id = attrOf(t, 'Id'), tg = attrOf(t, 'Target'); if (id && tg && attrOf(t, 'TargetMode') !== 'External') map[id] = { path: resolve(dir, tg), type: attrOf(t, 'Type') || '' }; });
      return map;
    });
  }

  function sharedStrings(xml) {
    var out = [];
    if (!xml) return out;
    (xml.match(/<si\b[\s\S]*?<\/si>|<si\s*\/>/g) || []).forEach(function (si) {
      si = si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
      var s = ''; (si.match(/<t\b[^>]*>[\s\S]*?<\/t>|<t\s*\/>/g) || []).forEach(function (t) { s += unesc(t.replace(/^<t\b[^>]*>|<\/t>$|^<t\s*\/>$/g, '')); });
      out.push(s);
    });
    return out;
  }
  function styleKinds(xml) {
    var fmts = {}, kinds = [];
    if (!xml) return kinds;
    (xml.match(/<numFmt\b[^>]*>/g) || []).forEach(function (t) { var id = attrOf(t, 'numFmtId'), code = attrOf(t, 'formatCode'); if (id != null) fmts[id] = code || ''; });
    var xfs = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(xml);
    if (xfs) (xfs[0].match(/<xf\b[^>]*>/g) || []).forEach(function (t) {
      var id = attrOf(t, 'numFmtId') || '0', k = fmts[id] != null ? kindOfFormat(fmts[id]) : (DATE_IDS[id] || null);
      kinds.push(k);
    });
    return kinds;
  }

  function sheetRows(xml, sst, kinds, d1904) {
    var rows = [], maxC = 0, cut = false, rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, rm, nextR = 0;
    while ((rm = rowRe.exec(xml))) {
      var rn = attrOf(rm[1], 'r'), ri = rn ? parseInt(rn, 10) - 1 : nextR; nextR = ri + 1;
      if (ri >= LIM.rows) { cut = true; break; }
      var cells = [], body = rm[2] || '', cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm, nextC = 0;
      while ((cm = cRe.exec(body))) {
        var ref = attrOf(cm[1], 'r'), ci = nextC;
        if (ref) { var mm = /^([A-Z]+)/.exec(ref); if (mm) ci = colIndex(mm[1]); }
        nextC = ci + 1;
        if (ci >= LIM.cols) { cut = true; continue; }
        var t = attrOf(cm[1], 't') || 'n', sIdx = parseInt(attrOf(cm[1], 's') || '0', 10), inner = cm[2] || '', val = '', vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (t === 's') val = vm ? (sst[parseInt(vm[1], 10)] || '') : '';
        else if (t === 'inlineStr') { var is = /<is>[\s\S]*?<\/is>/.exec(inner); val = is ? (is[0].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map(function (x) { return unesc(x.replace(/<[^>]*>/g, '')); }).join('') : ''; }
        else if (t === 'str') val = vm ? unesc(vm[1]) : '';
        else if (t === 'b') val = vm && vm[1].trim() === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'e') val = vm ? unesc(vm[1]) : '';
        else if (t === 'd') val = vm ? unesc(vm[1]).slice(0, 10) : '';
        else if (vm && vm[1] !== '') { var k = kinds[sIdx]; val = k ? serialText(vm[1], k, d1904) : plainNum(vm[1]); }
        else { var fm = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(inner); if (fm) val = '=' + unesc(fm[1]); }
        cells[ci] = val;
      }
      for (var q = 0; q < cells.length; q++) if (cells[q] === undefined) cells[q] = '';
      rows[ri] = cells; if (cells.length > maxC) maxC = cells.length;
    }
    for (var z = 0; z < rows.length; z++) if (!rows[z]) rows[z] = [];
    while (rows.length && rows[rows.length - 1].every(function (x) { return x === ''; })) rows.pop();
    rows.forEach(function (r) { while (r.length < maxC) r.push(''); });
    return { rows: rows, cut: cut };
  }

  // 엑셀 → { kind:'xlsx', sheets:[{name, rows, cut}], hidden }
  function readXlsx(buf) {
    var z = openZip(buf);
    return z.text('xl/workbook.xml').then(function (wb) {
      if (!wb) throw new Error('엑셀 파일이 아닌 것 같아요');
      var d1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(wb), list = [], hidden = 0;
      (wb.match(/<sheet\b[^>]*>/g) || []).forEach(function (t) {
        var st = attrOf(t, 'state'); if (st === 'hidden' || st === 'veryHidden') { hidden++; return; }
        list.push({ name: attrOf(t, 'name') || '시트', rid: attrOf(t, 'r:id') });
      });
      return Promise.all([relsOf(z, 'xl/workbook.xml'), z.text('xl/sharedStrings.xml'), z.text('xl/styles.xml')]).then(function (a) {
        var rels = a[0], sst = sharedStrings(a[1]), kinds = styleKinds(a[2]), out = [], seq = Promise.resolve();
        list.slice(0, LIM.sheets).forEach(function (sh) {
          seq = seq.then(function () {
            var rel = rels[sh.rid]; if (!rel || !/worksheet/.test(rel.type)) return;
            return z.text(rel.path).then(function (xml) { if (!xml) return; var r = sheetRows(xml, sst, kinds, d1904); out.push({ name: sh.name, rows: r.rows, cut: r.cut }); });
          });
        });
        return seq.then(function () { return { kind: 'xlsx', sheets: out, hidden: hidden, more: Math.max(0, list.length - LIM.sheets) }; });
      });
    });
  }

  // ───────────────────────── 워드 읽기 ─────────────────────────
  function mdCell(s) { return String(s).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim(); }
  function mdTable(rows) {
    rows = rows.filter(function (r) { return r.some(function (c) { return c !== ''; }); });
    if (!rows.length) return '';
    var n = 0; rows.forEach(function (r) { if (r.length > n) n = r.length; });
    var line = function (r) { var c = r.slice(); while (c.length < n) c.push(''); return '| ' + c.map(mdCell).join(' | ') + ' |'; };
    var out = [line(rows[0]), '|' + new Array(n + 1).join(' --- |')];
    rows.slice(1).forEach(function (r) { out.push(line(r)); });
    return out.join('\n');
  }
  function wText(p) {
    var s = '';
    p = p.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '').replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
    (p.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>|<w:cr\s*\/>|<w:noBreakHyphen\s*\/>/g) || []).forEach(function (t) {
      if (/^<w:tab/.test(t)) s += '\t'; else if (/^<w:(br|cr)/.test(t)) { if (!/w:type="page"/.test(t)) s += '\n'; } else if (/^<w:noBreak/.test(t)) s += '-';
      else s += unesc(t.replace(/^<w:t(?:\s[^>]*)?>|<\/w:t>$/g, ''));
    });
    return s;
  }
  function readDocx(buf) {
    var z = openZip(buf);
    return Promise.all([z.text('word/document.xml'), z.text('word/numbering.xml')]).then(function (pair) {
      var xml = pair[0], numXml = pair[1];
      if (!xml) throw new Error('워드 파일이 아닌 것 같아요');
      var absFmt = {}, numAbs = {}, count = {};
      if (numXml) {
        (numXml.match(/<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g) || []).forEach(function (a) {
          var id = attrOf(a, 'w:abstractNumId'); absFmt[id] = {};
          (a.match(/<w:lvl\b[\s\S]*?<\/w:lvl>/g) || []).forEach(function (l) { var f = /<w:numFmt\s+w:val="([^"]*)"/.exec(l); absFmt[id][attrOf(l, 'w:ilvl')] = f ? f[1] : 'bullet'; });
        });
        (numXml.match(/<w:num\b[\s\S]*?<\/w:num>/g) || []).forEach(function (n) { var m = /<w:abstractNumId\s+w:val="([^"]*)"/.exec(n); numAbs[attrOf(n, 'w:numId')] = m ? m[1] : null; });
      }
      var body = (/<w:body>([\s\S]*)<\/w:body>/.exec(xml) || [0, xml])[1], out = [], re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:p\s*\/>/g, m, paras = 0, tables = 0;
      while ((m = re.exec(body))) {
        var x = m[0];
        if (/^<w:tbl>/.test(x)) {
          var rows = (x.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || []).map(function (tr) {
            return (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map(function (tc) { return (tc.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) || []).map(wText).join(' ').replace(/\s+/g, ' ').trim(); });
          });
          var t = mdTable(rows); if (t) { out.push('\n' + t + '\n'); tables++; }
          continue;
        }
        var text = wText(x).replace(/[ \t]+$/g, ''); if (!text.trim()) { if (out.length && out[out.length - 1] !== '') out.push(''); continue; }
        var st = /<w:pStyle\s+w:val="([^"]*)"/.exec(x), sv = st ? st[1] : '', h = /^(?:heading|제목)\s?(\d)$/i.exec(sv), lvl = /<w:ilvl\s+w:val="(\d+)"/.exec(x), nid = /<w:numId\s+w:val="(\d+)"/.exec(x);
        paras++;
        if (/^title$/i.test(sv)) out.push('# ' + text);
        else if (h) out.push(new Array(Math.min(6, +h[1]) + 1).join('#') + ' ' + text);
        else if (/<w:numPr>/.test(x) || /^(list|목록)/i.test(sv)) {
          var lv = lvl ? +lvl[1] : 0, fmt = nid && numAbs[nid[1]] != null && absFmt[numAbs[nid[1]]] ? absFmt[numAbs[nid[1]]][String(lv)] : 'bullet', mark = '- ';
          if (fmt && fmt !== 'bullet' && fmt !== 'none') { var key = nid[1]; count[key] = count[key] || {}; count[key][lv] = (count[key][lv] || 0) + 1; for (var d = lv + 1; d < 9; d++) count[key][d] = 0; mark = count[key][lv] + '. '; }
          out.push(new Array(lv * 2 + 1).join(' ') + mark + text);
        }
        else out.push(text);
      }
      var s = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      return { kind: 'docx', text: s, paras: paras, tables: tables };
    });
  }

  // ───────────────────────── 파워포인트 읽기 ─────────────────────────
  function aText(sp) {
    var lines = [];
    (sp.match(/<a:p>[\s\S]*?<\/a:p>|<a:p\s*\/>/g) || []).forEach(function (p) {
      var s = ''; (p.match(/<a:t>[\s\S]*?<\/a:t>|<a:t\s*\/>|<a:br\s*\/>|<a:br>[\s\S]*?<\/a:br>/g) || []).forEach(function (t) { s += /^<a:br/.test(t) ? '\n' : unesc(t.replace(/<[^>]*>/g, '')); });
      var lv = /<a:pPr\b[^>]*\blvl="(\d)"/.exec(p);
      lines.push({ text: s, lvl: lv ? +lv[1] : 0, bullet: !/<a:buNone\s*\/>/.test(p) });
    });
    return lines;
  }
  function readPptx(buf) {
    var z = openZip(buf);
    return z.text('ppt/presentation.xml').then(function (pres) {
      if (!pres) throw new Error('파워포인트 파일이 아닌 것 같아요');
      return relsOf(z, 'ppt/presentation.xml').then(function (rels) {
        var ids = (pres.match(/<p:sldId\b[^>]*>/g) || []).map(function (t) { return attrOf(t, 'r:id'); }), paths = [];
        ids.forEach(function (id) { if (rels[id]) paths.push(rels[id].path); });
        if (!paths.length) paths = z.names().filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); }).sort(function (a, b) { return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10); });
        var total = paths.length, slides = [], seq = Promise.resolve();
        paths.slice(0, LIM.slides).forEach(function (pp) {
          seq = seq.then(function () {
            return Promise.all([z.text(pp), relsOf(z, pp)]).then(function (a) {
              var xml = a[0] || '', out = { title: '', lines: [], tables: [], notes: '' };
              (xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) || []).forEach(function (sp) {
                if (/^<p:graphicFrame/.test(sp)) {
                  var rows = (sp.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) || []).map(function (tr) { return (tr.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || []).map(function (tc) { return aText(tc).map(function (l) { return l.text; }).join(' ').replace(/\s+/g, ' ').trim(); }); });
                  if (rows.length) out.tables.push(rows);
                  return;
                }
                var ph = /<p:ph\b([^>]*)\/?>/.exec(sp), type = ph ? (attrOf(ph[1], 'type') || 'body') : '';
                if (/^(sldNum|ftr|dt|hdr)$/.test(type)) return;
                var ls = aText(sp).filter(function (l) { return l.text.trim(); });
                if (!ls.length) return;
                if (/^(title|ctrTitle)$/.test(type)) { if (!out.title) out.title = ls.map(function (l) { return l.text; }).join(' '); }
                else out.lines = out.lines.concat(ls);
              });
              var nrel = Object.keys(a[1]).map(function (k) { return a[1][k]; }).filter(function (r) { return /notesSlide/.test(r.type); })[0];
              if (!nrel) { slides.push(out); return; }
              return z.text(nrel.path).then(function (nx) {
                var nt = []; (String(nx || '').match(/<p:sp>[\s\S]*?<\/p:sp>/g) || []).forEach(function (sp) {
                  var ph = /<p:ph\b([^>]*)\/?>/.exec(sp), type = ph ? (attrOf(ph[1], 'type') || '') : '';
                  if (type === 'body') aText(sp).forEach(function (l) { if (l.text.trim()) nt.push(l.text); });
                });
                out.notes = nt.join(' '); slides.push(out);
              });
            });
          });
        });
        return seq.then(function () { return { kind: 'pptx', slides: slides, total: total }; });
      });
    });
  }

  // ───────────────────────── 읽은 것을 AI 에게 보일 글로 ─────────────────────────
  function xlsxText(r) {
    var parts = [];
    r.sheets.forEach(function (s, i) {
      var cols = s.rows.reduce(function (n, x) { return Math.max(n, x.length); }, 0);
      parts.push(/*i18n-skip*/ '[시트 ' + (i + 1) + '/' + r.sheets.length + ': ' + s.name + '] ' + s.rows.length + /*i18n-skip*/ '행 × ' + cols + /*i18n-skip*/ '열' + (s.cut ? /*i18n-skip*/ ' (앞부분만 읽었어요)' : '') + '\n' + toCsv(s.rows));
    });
    if (r.hidden) parts.push(/*i18n-skip*/ '(숨긴 시트 ' + r.hidden + /*i18n-skip*/ '개는 뺐어요)');
    if (r.more) parts.push(/*i18n-skip*/ '(시트가 많아서 뒤 ' + r.more + /*i18n-skip*/ '개는 뺐어요)');
    return parts.join('\n\n');
  }
  function pptxText(r) {
    var parts = [];
    r.slides.forEach(function (s, i) {
      var l = [/*i18n-skip*/ '[슬라이드 ' + (i + 1) + '/' + r.total + (s.title ? ': ' + s.title : '') + ']'];
      s.lines.forEach(function (x) { l.push(new Array(x.lvl * 2 + 1).join(' ') + (x.bullet ? '- ' : '') + x.text.replace(/\n/g, ' / ')); });
      s.tables.forEach(function (t) { l.push(mdTable(t)); });
      if (s.notes) l.push(/*i18n-skip*/ '(발표자 노트) ' + s.notes);
      parts.push(l.join('\n'));
    });
    if (r.total > r.slides.length) parts.push(/*i18n-skip*/ '(슬라이드가 많아서 뒤 ' + (r.total - r.slides.length) + /*i18n-skip*/ '장은 뺐어요)');
    return parts.join('\n\n');
  }
  // 올린 파일 → { text, cut?, full?, info } . full 은 엑셀에서 가장 큰 시트의 CSV(표 계산용)
  function read(name, buf) {
    var ext = (/\.([a-z0-9]+)$/i.exec(name) || [0, ''])[1].toLowerCase(), b = u8(buf);
    if (b.length > LIM.bytes) return Promise.reject(new Error('20MB가 넘는 파일은 못 읽어요'));
    if (b.length < 4 || b[0] !== 0x50 || b[1] !== 0x4b) return Promise.reject(new Error(/^(xls|doc|ppt)$/.test(ext) ? '옛 형식이에요. 새 형식(.xlsx, .docx, .pptx)으로 저장해서 올려 주세요' : '올바른 파일이 아니에요'));
    var job = ext === 'xlsx' ? readXlsx(b) : ext === 'docx' ? readDocx(b) : ext === 'pptx' ? readPptx(b) : Promise.reject(new Error('못 읽는 형식이에요'));
    return job.then(function (r) {
      if (r.kind === 'xlsx') {
        if (!r.sheets.length) throw new Error('읽을 수 있는 시트가 없어요');
        var main = r.sheets.slice().sort(function (a, c) { return c.rows.length * (c.rows[0] || []).length - a.rows.length * (a.rows[0] || []).length; })[0];
        return { text: xlsxText(r), full: main.rows.length >= 2 ? toCsv(main.rows) : '', info: '시트 ' + r.sheets.length + '개', sheet: main.name };
      }
      if (r.kind === 'docx') { if (!r.text) throw new Error('글이 없는 문서예요'); return { text: r.text, info: r.paras + '개 문단' }; }
      var t = pptxText(r); if (!t.replace(/\[슬라이드[^\]]*\]/g, '').trim()) throw new Error('글이 없는 발표 자료예요');
      return { text: t, info: '슬라이드 ' + r.total + '장' };
    });
  }

  var api = { LIM: LIM, esc: esc, unesc: unesc, openZip: openZip, makeZip: makeZip, crc32: crc32, parseCsv: parseCsv, toCsv: toCsv, colLetters: colLetters, colIndex: colIndex, cellRef: cellRef,
    readXlsx: readXlsx, readDocx: readDocx, readPptx: readPptx, read: read, mdTable: mdTable, serialText: serialText, kindOfFormat: kindOfFormat };
  root.TaloricOfficeCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
