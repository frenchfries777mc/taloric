/* 스킬 프로필 사진 (TaloricSkillsAvatar): 내 폴더(또는 파일 올리기)에서 그림을 골라 96x96 작은 사본으로 만든다.
   - 폴더는 한 번만 읽는다. 브라우저에서 그림을 다시 그려(원본, 위치 정보 등 메타데이터 버림) 10KB 안팎의 data 주소로 스킬에 저장한다.
   - png, jpeg, webp 만. 확장자가 아니라 파일 맨 앞 바이트로 확인한다(SVG, GIF 거절). 원본은 1MB까지.
   - 사진은 화면에만 보이고 AI에게는 안 보낸다. 순수 함수(sniff, cropBox, dataUrlOk)는 Node 에서도 돈다(test/skills.test.js 가 아닌 test/skills-avatar.test.js). */
(function (root) {
  'use strict';
  var SIZE = 96, MAX_SRC = 1048576, MAX_URL = 13600, HARD_URL = 14000;   // 13,600자 ≈ 10KB (SQL 의 14,000자 제한 안쪽)
  var URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/;

  // 파일 맨 앞 바이트로 종류를 알아낸다. 그림이 아니면 null.
  function sniff(b) {
    if (!b || b.length < 12) return null;
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
    return null;
  }
  // 가운데를 정사각형으로 자르는 상자
  function cropBox(w, h) { var s = Math.min(w, h); return { sx: Math.floor((w - s) / 2), sy: Math.floor((h - s) / 2), s: s }; }
  function dataUrlOk(u) { return typeof u === 'string' && u.length <= HARD_URL && URL_RE.test(u); }
  function why(code) {
    return { type: 'png, jpg, webp 그림만 고를 수 있어요(SVG, GIF는 안 돼요).', big: '그림이 너무 커요(1MB까지).', decode: '그림을 열지 못했어요. 다른 그림으로 해 주세요.', size: '그림을 충분히 줄이지 못했어요. 다른 그림으로 해 주세요.' }[code] || '그림을 쓸 수 없어요.';
  }
  function fail(code) { var e = new Error(why(code)); e.code = 'avatar_' + code; return e; }

  // 바이트 → 96x96 data 주소 (브라우저에서만)
  function reduce(bytes) {
    var kind = sniff(bytes);
    if (!kind) return Promise.reject(fail('type'));
    if (bytes.length > MAX_SRC) return Promise.reject(fail('big'));
    var blob = new Blob([bytes], { type: 'image/' + kind });
    var decode = typeof createImageBitmap === 'function' ? createImageBitmap(blob) : new Promise(function (res, rej) {
      var u = URL.createObjectURL(blob), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); res(im); }; im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('decode')); }; im.src = u;
    });
    return decode.then(function (im) {
      var w = im.width || im.naturalWidth, h = im.height || im.naturalHeight;
      if (!(w > 0 && h > 0)) throw fail('decode');
      var c = document.createElement('canvas'); c.width = SIZE; c.height = SIZE;
      var x = c.getContext('2d'), b = cropBox(w, h);
      x.drawImage(im, b.sx, b.sy, b.s, b.s, 0, 0, SIZE, SIZE);   // 다시 그리면서 원본 메타데이터는 사라진다
      if (im.close) im.close();
      var tries = [['image/webp', .85], ['image/webp', .6], ['image/jpeg', .8], ['image/jpeg', .5], ['image/png']];
      for (var i = 0; i < tries.length; i++) {
        var u = c.toDataURL(tries[i][0], tries[i][1]);
        if (dataUrlOk(u) && u.length <= MAX_URL) return u;
      }
      throw fail('size');
    }, function (e) { throw e && e.code ? e : fail('decode'); });
  }
  function fromFile(file) {
    if (!file) return Promise.reject(fail('decode'));
    if (file.size > MAX_SRC) return Promise.reject(fail('big'));
    return file.arrayBuffer().then(function (b) { return reduce(new Uint8Array(b)); });
  }

  var api = { SIZE: SIZE, MAX_SRC: MAX_SRC, MAX_URL: MAX_URL, sniff: sniff, cropBox: cropBox, dataUrlOk: dataUrlOk, reduce: reduce, fromFile: fromFile, why: why };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricSkillsAvatar = api;
})(typeof window !== 'undefined' ? window : globalThis);
