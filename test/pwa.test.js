'use strict';
// 실행: node test/pwa.test.js   (앱으로 설치하기: 매니페스트, 아이콘, 서비스 워커, 페이지 연결)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));
function pngSize(p) { const b = fs.readFileSync(path.join(ROOT, p)); ok(b.slice(1, 4).toString() === 'PNG', p + ' PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }

// 매니페스트
const m = JSON.parse(read('manifest.webmanifest'));
ok(m.name === 'Taloric' && m.short_name === 'Taloric', '이름');
ok(m.display === 'standalone', '앱 창 모양');
ok(m.start_url === './' && m.scope === './', 'github.io/taloric/ 아래에서도 되도록 상대 주소');
ok(/^#[0-9a-f]{6}$/i.test(m.theme_color) && /^#[0-9a-f]{6}$/i.test(m.background_color), '색');
const purposes = {};
for (const i of m.icons) {
  ok(exists(i.src) && !i.src.startsWith('/'), '아이콘 파일(상대 주소): ' + i.src);
  const [w, h] = pngSize(i.src); ok(i.sizes === w + 'x' + h && w === h, '아이콘 크기 선언: ' + i.src);
  (purposes[i.purpose] = purposes[i.purpose] || []).push(w);
}
ok(purposes.any.includes(192) && purposes.any.includes(512), 'any 192, 512');
ok(purposes.maskable.includes(512), 'maskable 512');
ok(pngSize('apple-touch-icon.png')[0] === 180, 'apple-touch-icon 180');

// 페이지 연결 (설치할 수 있는 주요 페이지 전부)
for (const f of ['index.html', 'api.html', 'mcp-connect.html', 'connect.html', 'privacy.html', 'terms.html']) {
  const s = read(f);
  ok(/<link rel="manifest" href="manifest\.webmanifest">/.test(s), f + ' 매니페스트 연결');
  ok(/<link rel="apple-touch-icon" href="apple-touch-icon\.png">/.test(s), f + ' apple-touch-icon');
  ok(/<script src="js\/pwa\.js" defer><\/script>/.test(s), f + ' 등록 스크립트');
  ok(/<meta name="theme-color"/.test(s), f + ' theme-color');
  ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(s), f + ' 인라인 스크립트 없음(CSP)');
}

// 서비스 워커: 화면 이동 + 오프라인 화면 파일 말고는 건드리지도 저장하지도 않는다
const sw = read('sw.js');
ok(!/\.put\(|\.addAll\(/.test(sw), 'cache.put / addAll 로 응답을 마구 저장하지 않는다');
ok((sw.match(/c\.add\(/g) || []).length === 1, '저장은 SHELL 목록 add 한 곳뿐');
ok(/url\.origin !== self\.location\.origin\) return/.test(sw), '다른 사이트 요청은 그대로 둔다');
ok(/req\.method !== 'GET'\) return/.test(sw), 'GET 이 아니면 그대로 둔다');
const shell = JSON.parse(sw.match(/var SHELL = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
for (const f of shell) ok(exists(f), 'SHELL 파일 있음: ' + f);
for (const f of shell) ok(!/api|auth|oauth|connect|chat|supabase/i.test(f), 'SHELL 에 API·로그인 관련 파일 없음: ' + f);
const off = read('offline.html');
ok(/script-src 'self'/.test(off) && !/<script(?![^>]*\bsrc=)[^>]*>/.test(off), 'offline.html CSP, 인라인 스크립트 없음');
ok(/rel="stylesheet" href="css\/offline\.css"/.test(off), 'offline.html 스타일');
ok(!/<button/.test(off), 'offline.html 에 버튼 없음');

// robots 는 그대로 (설치 파일을 막지 않는다)
ok(!/Disallow: \/(sw\.js|manifest|assets\/pwa)/.test(read('robots.txt')), 'robots 가 설치 파일을 막지 않는다');
console.log('pwa.test.js: ' + n + ' checks passed');
