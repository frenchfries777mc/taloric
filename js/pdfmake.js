/* PDF 파일 만들기 (TaloricPdfMake). js/office.js, js/office-make.js 다음에 불러온다(js/office-ui.js 가 받기를 누를 때 처음 불러온다).
   AI 가 쓴 마크다운 글(제목, 목록, 표, 인용, 코드 블록, 굵게·기울임·링크)을 진짜 .pdf 로 바꾼다. 라이브러리 없이 PDF 를 직접 쓴다.
   - 한글이 깨지지 않게 나눔고딕(assets/fonts/NanumGothic-Regular.ttf, OFL)을 넣는다. 글꼴 전체(2MB)가 아니라 글에 나온 글자만 골라 넣는다(부분 글꼴).
     글자는 Identity-H(글리프 번호)로 쓰고 ToUnicode 표를 붙여서 PDF 안의 글을 복사·검색할 수 있다.
   - 굵게는 글자 테두리를 한 번 더 칠해서, 기울임은 글자를 살짝 눕혀서 보인다(글꼴이 하나라서).
   - 글꼴에 없는 글자: 그림 문자(이모지)와 안 보이는 글자는 빼고, 그 밖에는 빈 네모(.notdef)로 둔다.
   - 쪽 아래에 쪽 번호. 내용 흐름은 압축(FlateDecode, CompressionStream)하고, 압축을 못 쓰는 곳에서는 압축 없이 쓴다.
   - 모든 글은 글리프 번호(16진수)로만 들어가서 글 속 괄호·역슬래시가 PDF 문법을 깨지 못한다. 링크는 글자 색만 바꾼다(누르는 링크는 넣지 않는다).
   build(text, title, fontBytes) → Promise<Uint8Array>. Node 에서도 돈다(test/pdfmake.test.js). */
(function (root) {
  'use strict';
  var C = root.TaloricOfficeCore && root.TaloricOfficeCore.blocks ? root.TaloricOfficeCore : (typeof require === 'function' ? require('./office-make.js') : null);
  if (!C || !C.blocks) return;

  // ───────────────────────── 글꼴(TrueType) 읽기 ─────────────────────────
  function u16(d, o) { return (d[o] << 8) | d[o + 1]; }
  function i16(d, o) { var v = u16(d, o); return v > 32767 ? v - 65536 : v; }
  function u32(d, o) { return ((d[o] << 24) >>> 0) + (d[o + 1] << 16) + (d[o + 2] << 8) + d[o + 3]; }

  function parseFont(buf) {
    var d = buf instanceof Uint8Array ? buf : new Uint8Array(buf), n = u16(d, 4), t = {};
    for (var i = 0; i < n; i++) { var p = 12 + 16 * i, tag = String.fromCharCode(d[p], d[p + 1], d[p + 2], d[p + 3]); t[tag] = { off: u32(d, p + 8), len: u32(d, p + 12) }; }
    ['head', 'hhea', 'maxp', 'hmtx', 'loca', 'glyf'].forEach(function (k) { if (!t[k]) throw new Error(/*i18n-skip*/'글꼴 파일이 아니에요(' + k + ')'); });
    var h = t.head.off, F = {
      d: d, t: t, upm: u16(d, h + 18), longLoca: i16(d, h + 50) === 1,
      bbox: [i16(d, h + 36), i16(d, h + 38), i16(d, h + 40), i16(d, h + 42)],
      ascent: i16(d, t.hhea.off + 4), descent: i16(d, t.hhea.off + 6), nh: u16(d, t.hhea.off + 34), ng: u16(d, t.maxp.off + 4)
    };
    var loca = new Array(F.ng + 1);
    for (var g = 0; g <= F.ng; g++) loca[g] = F.longLoca ? u32(d, t.loca.off + 4 * g) : u16(d, t.loca.off + 2 * g) * 2;
    F.loca = loca;
    F.cmap = t.cmap ? readCmap(d, t.cmap.off) : new Map();   // 부분 글꼴(PDF 에 넣은 것)에는 cmap 이 없다
    return F;
  }
  // 글자 → 글리프 번호 표. 윈도 유니코드 표(3,10 형식 12 또는 3,1 형식 4)를 읽는다.
  function readCmap(d, base) {
    var n = u16(d, base + 2), best = -1, bestFmt = 0, map = new Map();
    for (var i = 0; i < n; i++) {
      var p = base + 4 + 8 * i, pid = u16(d, p), eid = u16(d, p + 2), off = base + u32(d, p + 4), fmt = u16(d, off);
      if (pid === 3 && eid === 10 && fmt === 12) { best = off; bestFmt = 12; break; }
      if (((pid === 3 && eid === 1) || pid === 0) && fmt === 4 && bestFmt !== 12) { best = off; bestFmt = 4; }
    }
    if (best < 0) throw new Error(/*i18n-skip*/'글꼴에 유니코드 표가 없어요');
    if (bestFmt === 12) {
      var groups = u32(d, best + 12);
      for (var k = 0; k < groups; k++) { var q = best + 16 + 12 * k, s = u32(d, q), e = u32(d, q + 4), g0 = u32(d, q + 8); for (var c = s; c <= e && c - s < 70000; c++) map.set(c, g0 + c - s); }
      return map;
    }
    var seg2 = u16(d, best + 6), ends = best + 14, starts = ends + seg2 + 2, deltas = starts + seg2, ros = deltas + seg2;
    for (var j = 0; j < seg2 / 2; j++) {
      var end = u16(d, ends + 2 * j), st = u16(d, starts + 2 * j), dl = i16(d, deltas + 2 * j), ro = u16(d, ros + 2 * j);
      for (var ch = st; ch <= end && ch !== 0xffff; ch++) {
        var gid;
        if (!ro) gid = (ch + dl) & 0xffff;
        else { var a = ros + 2 * j + ro + 2 * (ch - st); gid = u16(d, a); if (gid) gid = (gid + dl) & 0xffff; }
        if (gid) map.set(ch, gid);
      }
    }
    return map;
  }
  function advance(F, g) { var i = g < F.nh ? g : F.nh - 1; return u16(F.d, F.t.hmtx.off + 4 * i); }

  // 쓴 글리프만 남긴 글꼴(부분 글꼴). 글리프 번호는 그대로 두고 안 쓴 글리프는 비운다. 합성 글리프가 부르는 글리프도 남긴다.
  function subsetFont(F, used) {
    var d = F.d, keep = new Set([0]), stack = [];
    used.forEach(function (g) { if (g < F.ng && !keep.has(g)) { keep.add(g); stack.push(g); } });
    while (stack.length) {
      var g = stack.pop(), off = F.t.glyf.off + F.loca[g], len = F.loca[g + 1] - F.loca[g];
      if (len <= 0 || i16(d, off) >= 0) continue;
      var p = off + 10, flags;
      do {
        flags = u16(d, p); var comp = u16(d, p + 2);
        if (comp < F.ng && !keep.has(comp)) { keep.add(comp); stack.push(comp); }
        p += 4 + ((flags & 1) ? 4 : 2);
        if (flags & 8) p += 2; else if (flags & 0x40) p += 4; else if (flags & 0x80) p += 8;
      } while (flags & 0x20);
    }
    var parts = [], size = 0, loca = new Uint8Array(4 * (F.ng + 1)), lv = new DataView(loca.buffer);
    for (var gi = 0; gi < F.ng; gi++) {
      lv.setUint32(4 * gi, size);
      var l = F.loca[gi + 1] - F.loca[gi];
      if (keep.has(gi) && l > 0) { var pad = (4 - (l % 4)) % 4, chunk = new Uint8Array(l + pad); chunk.set(d.subarray(F.t.glyf.off + F.loca[gi], F.t.glyf.off + F.loca[gi] + l)); parts.push(chunk); size += l + pad; }
    }
    lv.setUint32(4 * F.ng, size);
    var glyf = new Uint8Array(size), at = 0; parts.forEach(function (c) { glyf.set(c, at); at += c.length; });
    var head = d.slice(F.t.head.off, F.t.head.off + F.t.head.len);
    head[8] = head[9] = head[10] = head[11] = 0;   // checkSumAdjustment
    head[50] = 0; head[51] = 1;   // loca 는 4바이트 모양으로 다시 쓴다
    var tables = { head: head, hhea: tab(F, 'hhea'), maxp: tab(F, 'maxp'), hmtx: tab(F, 'hmtx'), loca: loca, glyf: glyf };
    ['cvt ', 'fpgm', 'prep'].forEach(function (k) { if (F.t[k]) tables[k] = tab(F, k); });
    return { bytes: sfnt(tables), kept: keep.size };
  }
  function tab(F, k) { return F.d.slice(F.t[k].off, F.t[k].off + F.t[k].len); }
  function checksum(b) { var s = 0; for (var i = 0; i < b.length; i += 4) s = (s + (((b[i] << 24) >>> 0) + ((b[i + 1] || 0) << 16) + ((b[i + 2] || 0) << 8) + (b[i + 3] || 0))) >>> 0; return s; }
  function sfnt(tables) {
    var tags = Object.keys(tables).sort(), n = tags.length, pow = 1, lg = 0;
    while (pow * 2 <= n) { pow *= 2; lg++; }
    var off = 12 + 16 * n, total = off;
    tags.forEach(function (k) { total += (tables[k].length + 3) & ~3; });
    var out = new Uint8Array(total), v = new DataView(out.buffer);
    v.setUint32(0, 0x00010000); v.setUint16(4, n); v.setUint16(6, pow * 16); v.setUint16(8, lg); v.setUint16(10, n * 16 - pow * 16);
    tags.forEach(function (k, i) {
      var b = tables[k], p = 12 + 16 * i;
      for (var j = 0; j < 4; j++) out[p + j] = k.charCodeAt(j);
      v.setUint32(p + 4, checksum(b)); v.setUint32(p + 8, off); v.setUint32(p + 12, b.length);
      out.set(b, off); off += (b.length + 3) & ~3;
    });
    return out;
  }

  // ───────────────────────── 글자 재기 ─────────────────────────
  var DROP = /[\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]|[\u{1f3fb}-\u{1f3ff}\u{e0000}-\u{e007f}]/gu, PICT = /\p{Extended_Pictographic}/u;
  function Meter(F) { this.F = F; this.used = new Set(); this.uni = new Map(); this.cache = new Map(); }
  Meter.prototype.gid = function (cp) {
    var g = this.F.cmap.get(cp);
    if (g == null) g = cp === 0x2022 ? this.F.cmap.get(0x00b7) || 0 : 0;
    this.used.add(g); if (g && !this.uni.has(g)) this.uni.set(g, cp);
    return g;
  };
  Meter.prototype.adv = function (cp) { var c = this.cache.get(cp); if (c == null) { c = advance(this.F, this.gid(cp)) * 1000 / this.F.upm; this.cache.set(cp, c); } return c; };
  Meter.prototype.width = function (s, size) { var w = 0; for (var ch of s) w += this.adv(ch.codePointAt(0)); return w * size / 1000; };
  // 글꼴에 없는 그림 문자(이모지)는 뺀다(빈 네모로 남기지 않는다)
  Meter.prototype.fit = function (s) { var F = this.F, out = ''; for (var ch of String(s)) { var cp = ch.codePointAt(0); if (!F.cmap.has(cp) && PICT.test(ch)) continue; out += ch; } return out; };
  Meter.prototype.hex = function (s) { var out = ''; for (var ch of s) { var g = this.gid(ch.codePointAt(0)); out += (g < 16 ? '000' : g < 256 ? '00' : g < 4096 ? '0' : '') + g.toString(16); } return out; };
  function clean(s) { return String(s == null ? '' : s).replace(/\t/g, '    ').replace(DROP, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ''); }

  // ───────────────────────── 쪽 꾸미기 ─────────────────────────
  var PW = 595.28, PH = 841.89, ML = 56, MR = 56, MT = 60, MB = 64, BODY = 10.5, LH = 1.62;
  var INK = [0.12, 0.16, 0.14], SOFT = [0.42, 0.47, 0.44], LINK = [0.08, 0.45, 0.25], GREEN = [0.13, 0.69, 0.30], PALE = [0.90, 0.96, 0.92], RULE = [0.65, 0.72, 0.67], CODEBG = [0.95, 0.96, 0.95];
  function f2(n) { return (Math.round(n * 100) / 100).toString(); }
  function rgb(c) { return f2(c[0]) + ' ' + f2(c[1]) + ' ' + f2(c[2]); }

  function Doc(M) { this.M = M; this.pages = []; this.newPage(); }
  Doc.prototype.newPage = function () { this.ops = []; this.pages.push(this.ops); this.y = PH - MT; };
  Doc.prototype.need = function (h) { if (this.y - h < MB) this.newPage(); };
  Doc.prototype.rect = function (x, y, w, h, color) { this.ops.push(rgb(color) + ' rg ' + f2(x) + ' ' + f2(y) + ' ' + f2(w) + ' ' + f2(h) + ' re f'); };
  Doc.prototype.line = function (x1, y1, x2, y2, color, w) { this.ops.push(rgb(color) + ' RG ' + f2(w || 0.6) + ' w ' + f2(x1) + ' ' + f2(y1) + ' m ' + f2(x2) + ' ' + f2(y2) + ' l S'); };
  // 글 한 조각. st: {b, i, code, href, color}
  Doc.prototype.text = function (s, x, y, size, st) {
    s = String(s); if (!s) return;
    var col = st.color || (st.href ? LINK : st.code ? SOFT : INK), ops = 'BT /F1 ' + f2(size) + ' Tf ' + rgb(col) + ' rg ';
    if (st.b) ops += rgb(col) + ' RG ' + f2(size * 0.035) + ' w 2 Tr '; else ops += '0 Tr ';
    ops += '1 0 ' + (st.i ? '0.2' : '0') + ' 1 ' + f2(x) + ' ' + f2(y) + ' Tm <' + this.M.hex(s) + '> Tj ET';
    this.ops.push(ops);
  };

  // 조각들(runs)을 줄로 나눈다. 띄어쓰기에서 끊고, 한 낱말이 줄보다 길면 글자 단위로 끊는다.
  function wrap(M, runs, size, width) {
    var toks = [];
    runs.forEach(function (r) { String(r.t).split(/(\s+)/).forEach(function (p) { if (p) toks.push({ t: /^\s+$/.test(p) ? ' ' : p, st: r, sp: /^\s+$/.test(p) }); }); });
    var lines = [], cur = [], w = 0;
    function push() { while (cur.length && cur[cur.length - 1].sp) { w -= cur[cur.length - 1].w; cur.pop(); } lines.push({ segs: cur, w: w }); cur = []; w = 0; }
    toks.forEach(function (tk) {
      if (tk.sp && !cur.length) return;
      var tw = M.width(tk.t, size);
      if (w + tw <= width || tk.sp) { cur.push({ t: tk.t, st: tk.st, w: tw, sp: tk.sp }); w += tw; return; }
      if (cur.length && tw <= width) { push(); cur.push({ t: tk.t, st: tk.st, w: tw }); w = tw; return; }
      for (var ch of tk.t) {   // 너무 긴 낱말(주소, 띄어쓰기 없는 글)은 글자 단위로
        var cw = M.width(ch, size);
        if (w + cw > width && cur.length) push();
        var last = cur[cur.length - 1];
        if (last && last.st === tk.st && !last.sp) { last.t += ch; last.w += cw; } else cur.push({ t: ch, st: tk.st, w: cw });
        w += cw;
      }
    });
    if (cur.length || !lines.length) push();
    return lines;
  }
  // 코드 줄: 띄어쓰기를 그대로 두고 글자 단위로 끊는다
  function charWrap(M, s, size, width) {
    var out = [], cur = '', w = 0;
    for (var ch of s) { var cw = M.width(ch, size); if (w + cw > width && cur) { out.push(cur); cur = ''; w = 0; } cur += ch; w += cw; }
    out.push(cur); return out;
  }
  function runsOf(M, s, base) {
    return C.inline(M.fit(clean(s)).replace(/\s+$/, '')).map(function (r) { return { t: r.t, b: r.b || (base && base.b), i: r.i, code: r.code, href: r.href, color: base && base.color }; });
  }
  // 한 줄: 같은 모양이 이어지는 조각(띄어쓰기 포함)은 한 번에 그린다. 띄어쓰기도 글자로 들어가서 PDF 에서 복사하면 띄어쓰기가 그대로 나온다.
  function drawLine(D, ln, x, by, size) {
    var cx = x, run = null;
    function flush() { if (run && run.t.trim()) D.text(run.t, run.x, by, size, run.st); run = null; }
    ln.segs.forEach(function (sg) {
      if (run && (run.st === sg.st || (sg.sp && !run.st.href && !run.st.code))) run.t += sg.t; else { flush(); run = sg.sp ? null : { t: sg.t, st: sg.st, x: cx }; }
      cx += sg.w;
    });
    flush();
  }
  // 문단 하나(여러 줄)를 그린다. 돌려주는 값은 쓴 높이가 아니라 doc.y 를 옮긴다.
  function para(D, runs, size, x, width, opts) {
    opts = opts || {};
    var lines = wrap(D.M, runs, size, width), lh = size * (opts.lh || LH);
    lines.forEach(function (ln, k) {
      D.need(lh);
      var by = D.y - size * 1.05;
      if (k === 0 && opts.marker) D.text(opts.marker, x - opts.markerW, by, size, { color: opts.markerColor || INK });
      if (opts.bar) D.rect(x - 10, D.y - lh + size * 0.2, 2.2, lh, RULE);
      drawLine(D, ln, x, by, size);
      D.y -= lh;
    });
  }

  function table(D, rows, width) {
    var M = D.M, size = 9.5, pad = 4.5, n = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    rows = rows.map(function (r) { var o = r.slice(); while (o.length < n) o.push(''); return o; });
    // 열 너비: 글이 긴 열에 더 준다(가장 긴 칸 기준, 너무 쏠리지 않게 제곱근)
    var want = []; for (var c = 0; c < n; c++) { var mx = 0; rows.forEach(function (r) { mx = Math.max(mx, M.width(runsOf(M, r[c]).map(function (x) { return x.t; }).join(''), size)); }); want.push(Math.max(24, Math.sqrt(mx + 10))); }
    var sum = want.reduce(function (a, b) { return a + b; }, 0), cols = want.map(function (x) { return x / sum * width; });
    rows.forEach(function (r, ri) {
      var cells = r.map(function (cell, ci) { return wrap(M, runsOf(M, cell, ri === 0 ? { b: true } : null), size, cols[ci] - pad * 2); });
      var lh = size * 1.45, h = Math.max.apply(null, cells.map(function (l) { return l.length; })) * lh + pad * 2;
      D.need(Math.min(h, PH - MT - MB));
      var top = D.y, x = ML;
      if (ri === 0) D.rect(ML, top - h, width, h, PALE);
      cells.forEach(function (lines, ci) {
        lines.forEach(function (ln, li) { drawLine(D, ln, x + pad, top - pad - li * lh - size * 1.02, size); });
        x += cols[ci];
      });
      D.line(ML, top - h, ML + width, top - h, RULE, 0.5);
      if (ri === 0) D.line(ML, top, ML + width, top, RULE, 0.5);
      for (var k = 0, vx = ML; k <= n; k++) { D.line(vx, top, vx, top - h, RULE, 0.5); vx += cols[k] || 0; }
      D.y = top - h;
    });
    D.y -= 8;
  }

  function layout(M, text, title) {
    var D = new Doc(M), width = PW - ML - MR, counters = [0, 0, 0], prev = '';
    if (title) { para(D, runsOf(M, title, { b: true }), 19, ML, width, { lh: 1.35 }); D.y -= 2; D.line(ML, D.y, ML + width, D.y, GREEN, 1.4); D.y -= 16; }
    C.blocks(text).forEach(function (b) {
      if (b.t !== 'li') { counters = [0, 0, 0]; if (prev === 'li') D.y -= 4; }
      if (b.t === 'h') {
        var sz = b.n === 1 ? 16 : b.n === 2 ? 14 : b.n === 3 ? 12.5 : 11.5;
        D.y -= prev ? (b.n <= 2 ? 10 : 6) : 0; D.need(sz * 3.2);
        para(D, runsOf(M, b.text, { b: true }), sz, ML, width, { lh: 1.4 }); D.y -= 3;
        if (b.n === 1) { D.line(ML, D.y + 1, ML + width, D.y + 1, RULE, 0.6); D.y -= 4; }
      } else if (b.t === 'p') {
        b.lines.forEach(function (l) { para(D, runsOf(M, l), BODY, ML, width); });
        D.y -= 5;
      } else if (b.t === 'li') {
        var lvl = b.lvl || 0, ind = ML + 16 + lvl * 16;
        counters[lvl] = b.ordered ? counters[lvl] + 1 : 0; for (var z = lvl + 1; z < 3; z++) counters[z] = 0;
        var mk = b.ordered ? counters[lvl] + '.' : (lvl ? '◦' : '•');
        para(D, runsOf(M, b.text), BODY, ind, width - (ind - ML), { marker: mk, markerW: b.ordered ? M.width(mk, BODY) + 4 : 10, markerColor: b.ordered ? INK : GREEN });
        D.y -= 1.5;
      } else if (b.t === 'quote') {
        b.lines.forEach(function (l) { para(D, runsOf(M, l, { color: SOFT }), BODY, ML + 14, width - 14, { bar: true }); });
        D.y -= 5;
      } else if (b.t === 'code') {
        var csz = 9, clh = csz * 1.5;
        b.lines.forEach(function (l, k) {
          charWrap(M, M.fit(clean(l)), csz, width - 16).forEach(function (seg, j) {
            D.need(clh + (k === 0 && j === 0 ? 6 : 0));
            if (k === 0 && j === 0) { D.rect(ML, D.y - 4, width, 4, CODEBG); D.y -= 4; }
            D.rect(ML, D.y - clh, width, clh, CODEBG);
            D.text(seg, ML + 8, D.y - csz * 1.1, csz, { color: [0.2, 0.25, 0.22] });
            D.y -= clh;
          });
        });
        D.rect(ML, D.y - 4, width, 4, CODEBG); D.y -= 12;
      } else if (b.t === 'table') {
        D.y -= 2; table(D, b.rows, width);
      } else if (b.t === 'hr') {
        D.need(14); D.y -= 6; D.line(ML, D.y, ML + width, D.y, RULE, 0.6); D.y -= 8;
      }
      prev = b.t;
    });
    // 쪽 번호
    var N = D.pages.length;
    D.pages.forEach(function (ops, i) {
      var s = (i + 1) + ' / ' + N, w = M.width(s, 8.5);
      D.ops = ops; D.text(s, (PW - w) / 2, MB / 2 - 4, 8.5, { color: SOFT });
    });
    return D.pages;
  }

  // ───────────────────────── PDF 쓰기 ─────────────────────────
  function bytesOf(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; }
  function deflate(b) {
    if (typeof root.CompressionStream !== 'function' || typeof root.Response !== 'function') return Promise.resolve(null);
    try {
      var cs = new root.CompressionStream('deflate'), w = cs.writable.getWriter(); w.write(b); w.close();
      return new root.Response(cs.readable).arrayBuffer().then(function (a) { return new Uint8Array(a); }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function utf16hex(s) { var h = 'FEFF'; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i).toString(16).toUpperCase(); h += '0000'.slice(c.length) + c; } return '<' + h + '>'; }
  function hex4(n) { var s = n.toString(16).toUpperCase(); return '0000'.slice(s.length) + s; }
  function toUnicode(uni) {
    var rows = [];
    uni.forEach(function (cp, g) {
      var u = cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp);
      rows.push('<' + hex4(g) + '> <' + u + '>');
    });
    var out = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (var i = 0; i < rows.length; i += 100) { var part = rows.slice(i, i + 100); out += part.length + ' beginbfchar\n' + part.join('\n') + '\nendbfchar\n'; }
    return out + 'endcmap\nCMapName currentdict /CIDResource defineresource pop\nend\nend\n';
  }
  function widths(M) {
    var gs = Array.from(M.used).sort(function (a, b) { return a - b; }), out = [];
    gs.forEach(function (g) { out.push(g + ' [' + Math.round(advance(M.F, g) * 1000 / M.F.upm) + ']'); });
    return '[' + out.join(' ') + ']';
  }
  function tagOf(seed) { var h = 0, s = ''; for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0; for (var k = 0; k < 6; k++) { s += String.fromCharCode(65 + (h % 26)); h = Math.floor(h / 26) + 7 * k; } return s; }

  function build(text, title, fontBytes) {
    var F = parseFont(fontBytes), M = new Meter(F), name = clean(title || '').trim().slice(0, 80);
    var pages = layout(M, String(text == null ? '' : text), name);
    var sub = subsetFont(F, M.used), fname = tagOf(Array.from(M.used).join(',')) + '+NanumGothic', sc = 1000 / F.upm;
    var streams = pages.map(function (ops) { return bytesOf(ops.join('\n')); });
    var tu = bytesOf(toUnicode(M.uni));
    return Promise.all([sub.bytes, tu].concat(streams).map(deflate)).then(function (z) {
      var objs = [], nPages = pages.length, firstPage = 8;
      function stream(dict, raw, packed) { return { dict: dict + ' /Length ' + (packed || raw).length + (packed ? ' /Filter /FlateDecode' : ''), data: packed || raw }; }
      objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
      var kids = []; for (var i = 0; i < nPages; i++) kids.push((firstPage + 2 * i) + ' 0 R');
      objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + nPages + ' >>';
      objs[3] = '<< /Type /Font /Subtype /Type0 /BaseFont /' + fname + ' /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 7 0 R >>';
      objs[4] = '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + fname + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /CIDToGIDMap /Identity /DW 1000 /W ' + widths(M) + ' >>';
      objs[5] = '<< /Type /FontDescriptor /FontName /' + fname + ' /Flags 4 /FontBBox [' + F.bbox.map(function (v) { return Math.round(v * sc); }).join(' ') + '] /ItalicAngle 0 /Ascent ' + Math.round(F.ascent * sc) + ' /Descent ' + Math.round(F.descent * sc) + ' /CapHeight ' + Math.round(F.ascent * sc * 0.72) + ' /StemV 80 /FontFile2 6 0 R >>';
      objs[6] = stream('<< /Length1 ' + sub.bytes.length, sub.bytes, z[0]);
      objs[7] = stream('<<', tu, z[1]);
      for (var p = 0; p < nPages; p++) {
        objs[firstPage + 2 * p] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (firstPage + 2 * p + 1) + ' 0 R >>';
        objs[firstPage + 2 * p + 1] = stream('<<', streams[p], z[2 + p]);
      }
      var info = objs.length;
      objs[info] = '<< /Title ' + utf16hex(name || 'Taloric') + ' /Producer (Taloric) /Creator (Taloric) >>';
      var chunks = [bytesOf('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n')], len = chunks[0].length, xref = [];
      for (var k = 1; k < objs.length; k++) {
        xref[k] = len;
        var o = objs[k], head, body;
        if (typeof o === 'string') { head = bytesOf(k + ' 0 obj\n' + o + '\nendobj\n'); chunks.push(head); len += head.length; continue; }
        head = bytesOf(k + ' 0 obj\n' + o.dict + ' >>\nstream\n'); body = o.data; var tail = bytesOf('\nendstream\nendobj\n');
        chunks.push(head, body, tail); len += head.length + body.length + tail.length;
      }
      var x = 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
      for (var q = 1; q < objs.length; q++) x += ('0000000000' + xref[q]).slice(-10) + ' 00000 n \n';
      x += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + len + '\n%%EOF\n';
      chunks.push(bytesOf(x));
      var total = chunks.reduce(function (a, c) { return a + c.length; }, 0), out = new Uint8Array(total), at = 0;
      chunks.forEach(function (c) { out.set(c, at); at += c.length; });
      return out;
    });
  }
  // 카드에 보일 한 줄 설명(대략의 쪽 수는 글꼴 없이 알 수 없어서 글자 수만)
  function info(text) { var n = String(text || '').replace(/\s+/g, '').length; return n ? n.toLocaleString('ko-KR') + /*i18n-skip*/'자' : ''; }

  var api = { build: build, info: info, parseFont: parseFont, subsetFont: subsetFont, wrap: wrap, charWrap: charWrap, layout: layout, Meter: Meter, clean: clean, FONT: 'assets/fonts/NanumGothic-Regular.ttf' };
  root.TaloricPdfMake = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
