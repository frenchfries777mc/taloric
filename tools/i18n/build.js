'use strict';
// 실행: node tools/i18n/build.js        (tools/i18n/strings.txt → js/i18n/en.js, es.js, ja.js, fr.js)
//       node tools/i18n/build.js --check  (파일이 표와 같은지만 확인한다. test/i18n.test.js 가 쓴다)
// strings.txt 한 줄은 「한국어‖English‖Español‖日本語‖Français」. {0}, {1} 은 끼워 넣는 글이라 모든 언어에 같은 번호가 있어야 한다.
// '키|btn' 은 단추 안에서만 쓰는 번역이다(같은 한국어가 제목과 단추에서 뜻이 다를 때).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const LANGS = ['en', 'es', 'ja', 'fr'], LABEL = { en: 'English', es: 'Español', ja: '日本語', fr: 'Français' };

function parse(text) {
  const rows = [], seen = new Set();
  text.split('\n').forEach((line, i) => {
    if (!line.trim() || line[0] === '#') return;
    const f = line.split('‖');
    if (f.length !== 5) throw new Error('strings.txt ' + (i + 1) + '줄: 칸이 5개가 아니에요 (' + f.length + ')');
    if (f.some((x) => !x.trim())) throw new Error('strings.txt ' + (i + 1) + '줄: 빈 칸이 있어요');
    if (seen.has(f[0])) throw new Error('strings.txt ' + (i + 1) + '줄: 같은 한국어가 두 번 나와요: ' + f[0]);
    seen.add(f[0]);
    const holes = (s) => (s.match(/\{#?\d+\}/g) || []).sort().join(',');
    const want = holes(f[0].replace(/\|btn$/, ''));
    f.slice(1).forEach((x, k) => { if (holes(x) !== want) throw new Error('strings.txt ' + (i + 1) + '줄 ' + LANGS[k] + ': {n} 이 한국어와 달라요'); });
    rows.push(f);
  });
  return rows;
}
function render(rows, k) {
  const lang = LANGS[k];
  const body = rows.map((r) => '  ' + JSON.stringify(r[0]) + ': ' + JSON.stringify(r[k + 1])).join(',\n');
  return '/* ' + LABEL[lang] + ' 화면 글 표(js/i18n.js 가 쓴다). 이 파일은 tools/i18n/strings.txt 에서 node tools/i18n/build.js 로 만든다. 직접 고치지 않는다. */\n' +
    'window.TaloricI18n && window.TaloricI18n.add(' + JSON.stringify(lang) + ', {\n' + body + '\n});\n';
}
function build(check) {
  const rows = parse(fs.readFileSync(path.join(__dirname, 'strings.txt'), 'utf8'));
  const bad = [];
  LANGS.forEach((lang, k) => {
    const file = path.join(ROOT, 'js', 'i18n', lang + '.js'), out = render(rows, k);
    if (check) { if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== out) bad.push(lang); }
    else fs.writeFileSync(file, out);
  });
  return { rows, bad };
}
if (require.main === module) {
  const r = build(process.argv.includes('--check'));
  if (r.bad.length) { console.error('표와 다른 파일: ' + r.bad.join(', ') + ' (node tools/i18n/build.js 로 다시 만드세요)'); process.exit(1); }
  console.log(r.rows.length + '줄, ' + LANGS.length + '개 언어');
}
module.exports = { parse, build, LANGS };
