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

// index.html 의 묶음 주소에 ?v=내용해시 를 붙인다. 주소 이름이 같으면 브라우저·서버 캐시가 옛 묶음을 몇 분씩 내줘서 고친 화면이 안 보인다.
function stamp(outs, htmlPath, check) {
  var html = fs.readFileSync(htmlPath, 'utf8'), next = html;
  outs.forEach(function (o) {
    var h = require('crypto').createHash('sha1').update(o.text).digest('hex').slice(0, 8), re = new RegExp('(<script src="' + o.out.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?:\\?v=[0-9a-f]+)?(")');
    next = next.replace(re, '$1?v=' + h + '$2');
  });
  if (next !== html && !check) fs.writeFileSync(htmlPath, next);
  return next !== html;
}

if (require.main === module) {
  var check = process.argv.indexOf('--check') >= 0, stale = [], built = build();
  built.forEach(function (o) {
    var p = path.join(ROOT, o.out), cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    if (cur !== o.text) { stale.push(o.out); if (!check) fs.writeFileSync(p, o.text); }
  });
  if (stamp(built, path.join(ROOT, 'index.html'), check)) stale.push('index.html 의 묶음 주소(?v=)');
  if (check && stale.length) { console.error('낡은 묶음: ' + stale.join(', ') + '\n→ node tools/bundle/build.js 를 돌려 같이 커밋하세요.'); process.exit(1); }
  console.log(stale.length ? (check ? '' : '새로 씀: ' + stale.join(', ')) : '묶음이 최신입니다');
}
module.exports = { build: build, manifest: M };
