'use strict';
// 실행: node test/i18n.test.js   (화면 언어 번역표와 번역 규칙. 브라우저 없이)
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const B = require('../tools/i18n/build.js');

// 1) js/i18n/*.js 가 tools/i18n/strings.txt 에서 만든 그대로인가 (표만 고치고 다시 만들지 않은 경우를 잡는다)
const r = B.build(true);
ok(r.bad.length === 0, '번역 파일이 표와 달라요: ' + r.bad.join(',') + ' → node tools/i18n/build.js');
const keys = r.rows.map((x) => x[0]);
ok(keys.length > 200, '표가 너무 작아요');

// 2) 번역 규칙: 언어마다 표를 읽어 와서 시험한다
const I = require('../js/i18n.js');
const tables = {};
B.LANGS.forEach((l) => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'i18n', l + '.js'), 'utf8');
  new Function('window', src)({ TaloricI18n: I });
});
ok(I._tr('새 대화', 'ko') === '새 대화', '한국어는 그대로');
ok(I._tr('새 대화', 'en') === 'New chat' && I._tr('새 대화', 'ja') === '新しいチャット' && I._tr('새 대화', 'fr') === 'Nouveau chat' && I._tr('새 대화', 'es') === 'Nuevo chat', '정확히 같은 글');
ok(I._tr('표에 없는 한국어 문장', 'en') === '표에 없는 한국어 문장', '표에 없으면 한국어로 남는다');
ok(I._tr('오늘 70% 남음', 'en') === '70% left today' && I._tr('오늘 70% 남음', 'fr') === '70 % restants aujourd’hui', '숫자가 들어간 틀');
ok(I._tr('대화 삭제: 내 메모', 'en') === 'Delete chat: 내 메모', '끼워 넣은 글은 그대로(표에 없으면)');
ok(I._tr('프로젝트 (로그인하면 쓸 수 있어요)', 'en') === 'Projects (log in to use)', '끼워 넣은 글도 번역된다');
ok(I._tr('Claude 키 연결', 'en') === 'Connect Claude key' && I._tr('Claude 키', 'en') === 'Claude key' && I._tr('Notion 연결', 'en') === 'Connect Notion', '틀이 서로 가로채지 않는다');
ok(I._tr('연결', 'en') === 'Connections' && I._tr('연결', 'en', '|btn') === 'Connect' && I._tr('연결', 'ja', '|btn') === '接続', '같은 한국어 두 뜻(제목/단추)');
ok(I._tr('한 번에 6개까지만 붙일 수 있어요', 'es') === 'Solo puedes adjuntar hasta 6 a la vez', '틀 + 번호');

// 3) 화면에 정해져 있는 한국어 글이 빠짐없이 번역되는가: index.html, connect.html 의 글과 속성
function staticStrings(file) {
  let h = fs.readFileSync(path.join(ROOT, file), 'utf8');
  h = h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<noscript[\s\S]*?<\/noscript>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const out = new Set();
  (h.match(/<[^>]+>/g) || []).forEach((tag) => { let m; const re = /\b(placeholder|title|aria-label|alt)="([^"]*)"/g; while ((m = re.exec(tag))) if (/[가-힣]/.test(m[2])) out.add(m[2].trim()); });
  h.replace(/<[^>]+>/g, '\u0000').split('\u0000').forEach((t) => { t = t.replace(/&amp;/g, '&').trim(); if (/[가-힣]/.test(t)) out.add(t); });
  return [...out];
}
['index.html', 'connect.html'].forEach((f) => {
  const miss = staticStrings(f).filter((s) => !keys.includes(s) && s !== '한국어');   // 한국어: 언어 이름은 그 언어로 쓴다
  ok(miss.length === 0, f + ' 에 번역이 없는 글: ' + JSON.stringify(miss));
});
// 4) 코드에 정해져 있는 문구: 기다림 문구, 말투 이름
const SP = require('../js/status-phrases.js');
const phrases = [].concat.apply([], Object.keys(SP.PHRASES).map((k) => SP.PHRASES[k])).concat([SP.FALLBACK, SP.STABLE_LABEL]);
const missP = phrases.filter((s) => !keys.includes(s));
ok(missP.length === 0, '기다림 문구 번역이 없어요: ' + JSON.stringify(missP));
const pj = fs.readFileSync(path.join(ROOT, 'js', 'persona.js'), 'utf8');
const names = [...pj.matchAll(/name: '([^']+)', day:/g)].map((m) => m[1]);   // E 는 한글이 없어서 번역이 필요 없다
ok(names.length === 7 && names.filter((s) => /[가-힣]/.test(s)).every((s) => keys.includes(s)), '말투 이름 번역이 없어요: ' + names.filter((s) => !keys.includes(s)));
// 5) 번역이 한국어 글자를 그대로 남기지 않았는지(고유명사는 허용 목록)
const KEEP = new Set(['꽓']);
r.rows.forEach((row) => row.slice(1).forEach((t, i) => {
  const left = (t.match(/[가-힣]/g) || []).filter((c) => !KEEP.has(c));
  ok(left.length === 0, B.LANGS[i] + ' 번역에 한국어가 섞여 있어요: ' + t);
}));
console.log('i18n: ' + n + ' 확인 통과');
