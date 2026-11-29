'use strict';
// 실행: node test/skills-avatar.test.js   (스킬 프로필 사진: 파일 종류 확인, 자르기, 주소 검사)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const A = require('../js/skills-avatar.js');
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2]);
const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2]);
const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 9]);
const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2, 3, 4, 5, 6, 7]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const wav = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45, 9]);
ok(A.sniff(png) === 'png' && A.sniff(jpg) === 'jpeg' && A.sniff(webp) === 'webp', 'png, jpeg, webp 는 맨 앞 바이트로 알아본다');
ok(A.sniff(gif) === null && A.sniff(svg) === null && A.sniff(wav) === null && A.sniff(null) === null && A.sniff(new Uint8Array(3)) === null, 'GIF, SVG, 다른 RIFF, 빈 것은 거절');
ok(JSON.stringify(A.cropBox(200, 100)) === '{"sx":50,"sy":0,"s":100}' && JSON.stringify(A.cropBox(100, 300)) === '{"sx":0,"sy":100,"s":100}' && A.cropBox(50, 50).s === 50, '가운데 정사각형 자르기');
ok(A.dataUrlOk('data:image/webp;base64,AAAA') && A.dataUrlOk('data:image/png;base64,iVBORw0KGgo=') && !A.dataUrlOk('data:image/svg+xml;base64,AAAA') && !A.dataUrlOk('data:image/gif;base64,AAAA') && !A.dataUrlOk('https://x/y.png') && !A.dataUrlOk('data:image/png;base64,' + 'A'.repeat(14000)) && !A.dataUrlOk(null), '주소 검사');
ok(A.SIZE === 96 && A.MAX_URL < 14000 && A.MAX_SRC === 1048576, '크기 값(SQL 14,000자 제한 안쪽)');
(async () => {
  let e = null; await A.reduce(svg).catch((x) => { e = x; }); ok(e && e.code === 'avatar_type' && /SVG/.test(e.message), 'SVG 는 거절');
  e = null; await A.reduce(new Uint8Array(A.MAX_SRC + 1).fill(0).map((_, i) => (i < 8 ? png[i] : 0))).catch((x) => { e = x; }); ok(e && e.code === 'avatar_big', '1MB 넘으면 거절');
  console.log('skills-avatar.test.js: ' + n + '개 통과');
})().catch((x) => { console.error(x); process.exit(1); });
