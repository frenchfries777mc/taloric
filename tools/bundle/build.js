#!/usr/bin/env node
/* 스크립트 묶음 만들기. index.html 이 108개 파일을 따로 부르면 폰에서 요청이 너무 많아 느리다.
   tools/bundle/manifest.json 의 순서대로 js 파일을 이어 붙이고(순서 그대로), 공백만 줄여서 js/bundle-*.js 로 쓴다.
   - 변수 이름은 건드리지 않는다(전역 이름을 다른 파일이 쓴다).
   - 파일 맨 앞의 'use strict' 는 이어 붙이면 뒤 파일에 영향을 주므로 뗀다(대부분 함수 안에 따로 있다).
   - 새 js 파일을 추가하면 manifest.json 의 알맞은 묶음 끝에 넣고 `node tools/bundle/build.js` 를 돌린다.
   쓰기:  node tools/bundle/build.js          (js/bundle-*.js 를 새로 쓴다)
          node tools/bundle/build.js --check  (낡았으면 1로 끝난다) */
'use strict';
var fs = require('fs'), path = require('path'), cp = require('child_process');
var ROOT = path.join(__dirname, '..', '..');
var M = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));

function strip(src) { return src.replace(/^(\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*\n))*\s*(['"])use strict\2;?/, function (m) { return m.replace(/(['"])use strict\1;?$/, ''); }); }

function minify(text) {
  var r = cp.spawnSync('npx', ['--yes', 'esbuild@' + M.esbuild, '--minify-whitespace', '--minify-syntax', '--charset=utf8', '--target=es2020', '--log-level=error'],
    { input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('esbuild 실패: ' + (r.stderr || r.error || r.status));
  return r.stdout;
}

function build() {
  return M.bundles.map(function (b) {
    var parts = b.files.map(function (f) { return strip(fs.readFileSync(path.join(ROOT, f), 'utf8')); });
    return { out: b.out, text: '/* 자동 생성: node tools/bundle/build.js (손으로 고치지 않는다) */\n' + minify(parts.join('\n;\n')) };
  });
}

if (require.main === module) {
  var check = process.argv.indexOf('--check') >= 0, stale = [];
  build().forEach(function (o) {
    var p = path.join(ROOT, o.out), cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    if (cur !== o.text) { stale.push(o.out); if (!check) fs.writeFileSync(p, o.text); }
  });
  if (check && stale.length) { console.error('낡은 묶음: ' + stale.join(', ') + '\n→ node tools/bundle/build.js 를 돌려 같이 커밋하세요.'); process.exit(1); }
  console.log(stale.length ? (check ? '' : '새로 씀: ' + stale.join(', ')) : '묶음이 최신입니다');
}
module.exports = { build: build, manifest: M };
