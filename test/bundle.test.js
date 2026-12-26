'use strict';
// 실행: node test/bundle.test.js   (js 묶음이 index.html·manifest 와 맞는지, 낡지 않았는지 본다. 묶음 최신 확인은 npx 로 esbuild 를 받을 수 있을 때만)
const fs = require('fs'), path = require('path'), assert = require('assert'), cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/bundle/manifest.json'), 'utf8'));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const tags = [...html.matchAll(/<script src="(js\/[^"?]+)(?:\?v=[0-9a-f]+)?"[^>]*><\/script>/g)].map((m) => m[1]);
const all = [].concat(...M.bundles.map((b) => b.files));
ok(new Set(all).size === all.length, '묶음 안에 같은 파일이 두 번 들어 있지 않다');
all.forEach((f) => ok(fs.existsSync(path.join(ROOT, f)), 'manifest 파일이 있다: ' + f));
all.forEach((f) => ok(tags.indexOf(f) < 0, '묶음에 든 파일을 index.html 에서 따로 부르지 않는다: ' + f));
M.bundles.forEach((b) => ok(tags.indexOf(b.out) >= 0, 'index.html 이 묶음을 부른다: ' + b.out));
// 순서: config → 묶음 a → auth → 묶음 b (auth.js·config.js 는 시험이 바꿔 끼우므로 묶지 않는다)
const order = ['js/config.js', 'js/bundle-a.js', 'js/auth.js', 'js/bundle-b.js'].map((f) => tags.indexOf(f));
ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), '불러오는 순서 config → bundle-a → auth → bundle-b');
// 새로 추가한 js 를 index.html 이 따로 부르면 안내 (동작은 하지만 요청이 늘고, 순서가 묶음 뒤가 된다)
const loose = tags.filter((f) => !/^js\/bundle-/.test(f) && ['js/theme.js', 'js/i18n.js', 'js/landing-gate.js', 'js/boot.js', 'js/pwa.js', 'js/config.js', 'js/auth.js'].indexOf(f) < 0);
ok(loose.length === 0, '묶지 않고 따로 부르는 스크립트가 없다 → tools/bundle/manifest.json 에 넣으세요: ' + loose.join(', '));
// 낡은 묶음인지
const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools/bundle/build.js'), '--check'], { encoding: 'utf8' });
if (r.status === 0) { ok(true, '묶음이 최신이다'); }
else if (/낡은 묶음/.test(r.stderr)) { ok(false, r.stderr.trim()); }
else { console.log('bundle: esbuild 를 받을 수 없어 최신 확인은 건너뜀 (' + String(r.stderr).split('\n')[0].slice(0, 80) + ')'); }
console.log('bundle: ' + n + ' 확인 통과');
