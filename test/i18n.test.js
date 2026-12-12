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

// 코드가 만든 봇 말(msg): 글 전체(여러 줄이면 모든 줄)가 표와 맞을 때만 바뀐다. AI 답과 섞인 글은 그대로다
ok(I.msg('「Steam 찜 목록 세일」 지켜보기를 멈췄어요.', 'en') === 'Stopped watching “Steam wishlist sales”.', '봇 말 한 줄(끼워 넣은 글도 번역)');
ok(I.msg('지켜보는 것 2개:\n- Steam 찜 목록 세일 · 일반 대화 · 마지막 확인 5분 전\n- GitHub 새 릴리스 · 프로젝트 「A」', 'fr').indexOf('Soldes de la liste de souhaits Steam · Conversations générales · dernière vérification il y a 5 min') > 0, '봇 말 여러 줄(목록 기호를 떼고 줄마다)');
ok(I.msg('안녕하세요 반가워요\n- Steam 찜 목록 세일 · 일반 대화', 'en') === '안녕하세요 반가워요\n- Steam 찜 목록 세일 · 일반 대화', '한 줄이라도 표에 없으면 통째로 그대로(AI 답을 건드리지 않는다)');
ok(I.msg('파일 2개를 찾았어요.\n- [메모](https://x.y) · 2026-12-01\n- 노트', 'en') === 'Found 2 files.\n- [메모](https://x.y) · 2026-12-01\n- 노트', '첫 줄이 틀에 맞으면 뒤의 목록(남의 이름)은 그대로');
ok(I.msg('「메모.txt」을 요약했어요.\n\n안녕하세요 요약이에요', 'en') === 'Summarized “메모.txt”.\n\n안녕하세요 요약이에요', '빈 줄 뒤 본문은 그대로');
ok(I.msg('랭크전은 실버까지 50점 남아서 비슷한 상대 기준 4승(범위 3~5승)이에요.', 'en') === 'Ranked: 50 points to Silver, about 4 wins against similar opponents (range 3–5 wins).', '한 줄에 이어 붙인 마지막 마침표는 떼고 맞춘 뒤 다시 붙인다');
ok(I.msg('랭크전은 더 위 계급이 없어요. 아직 마스터리 점수가 있는 캐릭터가 없어요.', 'en') === 'There’s no higher rank in ranked. No character has a mastery score yet.', '마침표로 이은 문장들은 문장마다 번역');
ok(I.msg('랭크전은 더 위 계급이 없어요. 모르는 말이에요.', 'en') === '랭크전은 더 위 계급이 없어요. 모르는 말이에요.', '한 문장이라도 안 맞으면 그대로');
ok(I.msg('지켜보는 게 없어요', 'en') === '지켜보는 게 없어요' && I.msg('새 대화', 'ko') === '새 대화', '표에 없는 글과 한국어는 그대로');
ok(I._tr('질문 3번 · 마지막 2일 전', 'en') === 'Questions: 3 · last asked 2 d ago' && I._tr('질문 3번 · 게임', 'en') === 'Questions: 3 · Games', '고정 글이 긴 틀이 먼저(짧은 틀이 가로채지 않는다)');
ok(I._tr('3개', 'en') === '3개' && I._tr('코인 125 · 연속 7일', 'ja') === 'コイン 125 · 連続7日', '숫자 자리({#0})에는 숫자만, 단어는 안 잘린다');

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
// 6) 빠진 글 막기: 코드(js/*.js)에 정해 둔 한국어 글 중 번역표에 없는 것이 pending.json 보다 늘지 않았는가. 새 js 파일은 한 개도 없어야 한다.
//    새 화면 글을 넣었다면 tools/i18n/strings.txt 에 한 줄을 더하고 node tools/i18n/build.js. AI 프롬프트처럼 화면에 안 나오는 글은 문자열 앞에 /*i18n-skip*/ 을 적는다. 목록 보기: node tools/i18n/scan.js 파일이름.js
{
  const S = require('../tools/i18n/scan.js'), pend = require('../tools/i18n/pending.json'), found = S.scan();
  Object.keys(found).forEach((f) => {
    const allow = pend[f] || 0;
    ok(found[f].length <= allow, f + ' 에 번역표에 없는 한국어 글이 ' + found[f].length + '개예요(허용 ' + allow + '개): ' + JSON.stringify(found[f].slice(0, 6)) + ' → strings.txt 에 번역 한 줄 더하기(node tools/i18n/build.js), 화면 글이 아니면 앞에 /*i18n-skip*/');
  });
}
console.log('i18n: ' + n + ' 확인 통과');
