/* 폴더 편집의 순수 함수들(브라우저와 Node 양쪽에서 돌아간다). 경로 검사, 줄 비교, 해시, 개수와 크기 제한.
   여기가 "고른 폴더 밖은 못 건드린다"와 "덮어쓰기 전에 무엇이 바뀌는지 보여 준다"의 바탕이라서 시험이 따로 있다(test/folder-core.test.js). */
(function (root) {
  'use strict';

  var LIMITS = {
    pathLen: 200,        // 경로 전체 글자 수
    nameLen: 100,        // 이름 한 칸
    depth: 6,            // 폴더 깊이
    readBytes: 1048576,  // 읽을 수 있는 파일 크기(1MB)
    modelChars: 11000,   // 모델에게 보여 주는 글자 수(넘으면 잘라서 알려 줌)
    writeBytes: 1048576, // 한 파일에 쓸 수 있는 크기(1MB)
    writesPerRun: 10,    // 요청 한 번에 쓸 수 있는 파일 수
    listEntries: 300,    // 목록에 담는 개수
    listDepth: 3,        // 목록을 내려가는 깊이
    steps: 6             // 요청 한 번에 도구를 부르는 단계 수
  };

  // 글자 파일만 다룬다. 확장자가 없거나 목록에 없으면 거절한다.
  var EXT = ('txt md markdown csv tsv json jsonl html htm css js mjs cjs ts tsx jsx py java c h cpp hpp cs go rs rb php sh bat ps1 ' +
    'yml yaml xml svg ini toml cfg conf log sql tex srt vtt rst tsv lua kt swift r').split(/\s+/);
  var EXT_SET = {}; EXT.forEach(function (e) { EXT_SET[e] = 1; });

  // 이름이 이 중 하나이면 어느 깊이에서든 건드리지 않는다. 점으로 시작하는 이름(.git .env .ssh ...)은 따로 모두 막는다.
  var DENY_DIRS = { node_modules: 1, '__pycache__': 1, '$recycle.bin': 1, 'system volume information': 1 };
  var BACKUP_DIR = '.taloric-backup';

  function bad(why) { return { ok: false, why: why }; }

  // 모델이나 사용자가 준 경로(문자열) → 안전한 칸 배열. 폴더 밖으로 나가는 모양은 전부 거절한다.
  function normalizePath(p, opts) {
    opts = opts || {};
    if (typeof p !== 'string') return bad('경로가 글자가 아니에요');
    if (p.length > LIMITS.pathLen) return bad('경로가 너무 길어요');
    if (/[\u0000-\u001f\u007f]/.test(p)) return bad('경로에 쓸 수 없는 글자가 있어요');
    if (p.indexOf('\\') >= 0) return bad('경로는 / 로 구분해 주세요');
    if (/^[a-zA-Z]:/.test(p) || p.charAt(0) === '/' || p.charAt(0) === '~') return bad('고른 폴더 안의 상대 경로만 쓸 수 있어요');
    var parts = p.split('/').filter(function (x, i, a) { return !(x === '' && (i === a.length - 1 || i === 0)); });
    if (opts.allowEmpty && parts.length === 0) return { ok: true, parts: [] };
    if (!parts.length) return bad('경로가 비었어요');
    if (parts.length > LIMITS.depth) return bad('폴더가 너무 깊어요');
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (s === '' ) return bad('경로에 빈 칸이 있어요');
      if (s === '.' || s === '..') return bad('. 이나 .. 는 쓸 수 없어요');
      if (s.length > LIMITS.nameLen) return bad('이름이 너무 길어요');
      if (s.charAt(0) === '.') return bad('점으로 시작하는 이름은 건드리지 않아요');
      if (/[<>:"|?*]/.test(s)) return bad('이름에 쓸 수 없는 글자가 있어요');
      if (/[. ]$/.test(s)) return bad('이름이 점이나 빈칸으로 끝나요');
      if (DENY_DIRS[s.toLowerCase()]) return bad(s + ' 은(는) 건드리지 않아요');
    }
    return { ok: true, parts: parts };
  }

  function extOf(name) {
    var i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
  }

  // 파일 경로(마지막 칸이 파일)
  function filePath(p) {
    var r = normalizePath(p);
    if (!r.ok) return r;
    var name = r.parts[r.parts.length - 1];
    if (!EXT_SET[extOf(name)]) return bad('이 종류의 파일은 다루지 않아요 (' + (extOf(name) || '확장자 없음') + ')');
    return { ok: true, parts: r.parts, name: name, path: r.parts.join('/') };
  }

  function dirPath(p) {
    var r = normalizePath(p == null || p === '' || p === '.' || p === '/' ? '' : p, { allowEmpty: true });
    if (!r.ok) return r;
    return { ok: true, parts: r.parts, path: r.parts.join('/') };
  }

  // 목록에 보여 줘도 되는 이름인가
  function visibleName(name, isDir) {
    if (name.charAt(0) === '.') return false;
    if (DENY_DIRS[name.toLowerCase()]) return false;
    if (!isDir && !EXT_SET[extOf(name)]) return false;
    return true;
  }

  // ---- 줄 비교 ----
  function splitLines(s) {
    if (s === '') return [];
    var a = s.split('\n');
    if (a[a.length - 1] === '') a.pop();
    return a.map(function (l) { return l.replace(/\r$/, ''); });
  }

  // 바뀐 줄을 [{t:' '|'+'|'-', s}] 로 돌려준다. 너무 크면 approx:true 로 통째 교체로 보여 준다.
  function diffLines(a, b) {
    var x = splitLines(a), y = splitLines(b), i = 0, n = x.length, m = y.length;
    while (i < n && i < m && x[i] === y[i]) i++;
    var j = 0;
    while (j < n - i && j < m - i && x[n - 1 - j] === y[m - 1 - j]) j++;
    var mid1 = x.slice(i, n - j), mid2 = y.slice(i, m - j), ops = [], k;
    for (k = 0; k < i; k++) ops.push({ t: ' ', s: x[k] });
    var approx = false;
    if (mid1.length * mid2.length > 4000000) {
      approx = true;
      mid1.forEach(function (s) { ops.push({ t: '-', s: s }); });
      mid2.forEach(function (s) { ops.push({ t: '+', s: s }); });
    } else {
      var N = mid1.length, M = mid2.length, w = M + 1, L = new Uint32Array((N + 1) * (M + 1)), p, q;
      for (p = N - 1; p >= 0; p--) for (q = M - 1; q >= 0; q--) {
        L[p * w + q] = mid1[p] === mid2[q] ? L[(p + 1) * w + q + 1] + 1 : Math.max(L[(p + 1) * w + q], L[p * w + q + 1]);
      }
      p = 0; q = 0;
      while (p < N && q < M) {
        if (mid1[p] === mid2[q]) { ops.push({ t: ' ', s: mid1[p] }); p++; q++; }
        else if (L[(p + 1) * w + q] >= L[p * w + q + 1]) { ops.push({ t: '-', s: mid1[p] }); p++; }
        else { ops.push({ t: '+', s: mid2[q] }); q++; }
      }
      while (p < N) ops.push({ t: '-', s: mid1[p++] });
      while (q < M) ops.push({ t: '+', s: mid2[q++] });
    }
    for (k = n - j; k < n; k++) ops.push({ t: ' ', s: x[k] });
    var add = 0, del = 0;
    ops.forEach(function (o) { if (o.t === '+') add++; else if (o.t === '-') del++; });
    return { ops: ops, add: add, del: del, approx: approx };
  }

  // 바뀐 줄 둘레 ctx 줄만 남기고 나머지는 {t:'~', n} 로 접는다
  function fold(ops, ctx) {
    if (ctx == null) ctx = 2;
    var keep = new Array(ops.length), i, d;
    for (i = 0; i < ops.length; i++) keep[i] = false;
    for (i = 0; i < ops.length; i++) if (ops[i].t !== ' ') for (d = -ctx; d <= ctx; d++) if (ops[i + d]) keep[i + d] = true;
    var out = [], skipped = 0;
    for (i = 0; i < ops.length; i++) {
      if (keep[i]) { if (skipped) { out.push({ t: '~', n: skipped }); skipped = 0; } out.push(ops[i]); }
      else skipped++;
    }
    if (skipped) out.push({ t: '~', n: skipped });
    return out;
  }

  // ---- 글자 ↔ 바이트 ----
  // UTF-8만 받는다. 아니면 null (한국어 윈도 메모장의 옛 ANSI 파일을 깨뜨리지 않으려는 것)
  function decode(bytes) {
    var bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    var body = bom ? bytes.subarray(3) : bytes;
    for (var i = 0; i < body.length && i < 8192; i++) if (body[i] === 0) return null;
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), bom: bom }; } catch (e) { return null; }
  }
  function encode(text, bom) {
    var b = new TextEncoder().encode(text);
    if (!bom) return b;
    var o = new Uint8Array(b.length + 3); o[0] = 0xef; o[1] = 0xbb; o[2] = 0xbf; o.set(b, 3); return o;
  }

  // 원래 파일이 \r\n 이면 새 글도 \r\n 으로 맞춘다(안 맞추면 모든 줄이 바뀐 것으로 보인다)
  function matchEol(oldText, newText) {
    if (oldText && /\r\n/.test(oldText) && !/\r/.test(newText)) return newText.replace(/\n/g, '\r\n');
    return newText;
  }

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function sha256(bytes) {
    var c = root.crypto || (typeof require === 'function' ? require('crypto').webcrypto : null);
    return c.subtle.digest('SHA-256', bytes).then(hex);
  }

  function cutForModel(text) {
    if (text.length <= LIMITS.modelChars) return { text: text, cut: false };
    return { text: text.slice(0, LIMITS.modelChars), cut: true };
  }

  var api = {
    LIMITS: LIMITS, EXT: EXT, BACKUP_DIR: BACKUP_DIR,
    normalizePath: normalizePath, filePath: filePath, dirPath: dirPath, visibleName: visibleName, extOf: extOf,
    diffLines: diffLines, fold: fold, decode: decode, encode: encode, matchEol: matchEol, sha256: sha256, cutForModel: cutForModel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricFolderCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
