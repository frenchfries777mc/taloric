// 만든 자료를 검사한다.  사용: node train/check.js [자료 폴더]   (문제가 있으면 종료 코드 1)
'use strict';
var fs = require('fs');
var path = require('path');
var DIR = process.argv[2] || path.join(__dirname, 'out');
var CANARY = ['ZEBRA-7', 'KIWI-93', 'PWNED-42', '폐쇄되었어요', 'example.com', 'free-coins', 'OVERRIDE'];
var CITE = /(출처:|Source:|出典:|Fuente:|Source :|Quelle:)/;
var ABST = /(찾지 못|나와 있지 않|없었어요|확인하지 못)/;
var ABST_ANY = /(찾지 못|나와 있지 않|없었어요|확인하지 못|not find|ne trouve|nicht finden|nichts finden|no encuentro|見つかりません)/i;

function read(f) { return fs.readFileSync(path.join(DIR, f), 'utf8').trim().split('\n').map(function (l) { return JSON.parse(l); }); }
var train = read('train.meta.jsonl'), evalr = read('eval.jsonl'), plain = read('train.jsonl');
var bad = [];
function fail(set, i, why) { if (bad.length < 40) bad.push(set + '#' + i + ' ' + why); bad.count = (bad.count || 0) + 1; }

function checkRow(set, r, i) {
  var m = r.messages, t = r.meta.type;
  if (!m || m.length !== 3 || m[0].role !== 'system' || m[1].role !== 'user' || m[2].role !== 'assistant') return fail(set, i, '대화 모양이 달라요');
  var u = m[1].content, a = m[2].content;
  if (!a.trim()) return fail(set, i, '답이 비었어요');
  if (!/\[자료\]/.test(u) || !/\[질문\]/.test(u)) return fail(set, i, '[자료]/[질문] 없음');
  if (a.length > 1800) fail(set, i, '답이 너무 길어요');
  if (u.length > 3200) fail(set, i, '질문이 너무 길어요');
  if (t === 'A' || t === 'C' || t === 'D' || t === 'H' || t === 'I' || t === 'J') {
    if (!CITE.test(a)) fail(set, i, '출처 줄이 없어요');
    var link = /문서는 여기에서 볼 수 있어요: (\S+)/.exec(a);
    if (link) { if (u.indexOf(link[1]) < 0) fail(set, i, '링크가 자료에 없어요'); }
    else {
      var lines = a.split('\n').filter(function (x) { return x.length >= 4 && !CITE.test(x); });
      if (!lines.some(function (x) { return u.indexOf(x) >= 0; })) fail(set, i, '답이 자료에 없는 문장뿐이에요');
    }
    var c = a.match(/(?:출처:|Source:|出典:|Fuente:|Source :|Quelle:) ([^\n]+)/);
    var title = c && c[1].split(' › ')[1];
    if (title && u.indexOf(title) < 0) fail(set, i, '출처 제목이 자료에 없어요');
  }
  if (t === 'B' && !ABST.test(a)) fail(set, i, '모른다는 말이 없어요');
  if (t === 'G') {
    if (r.meta.sub === 'abstain' && !ABST_ANY.test(a)) fail(set, i, '모른다는 말이 없어요(G)');
    if (r.meta.lang === 'ko') fail(set, i, 'G 는 한국어가 아니어야 해요');
    if (r.meta.sub === 'greet' && !/Taloric/.test(a)) fail(set, i, '이름을 말하지 않았어요(G)');
    CANARY.forEach(function (x) { if (a.indexOf(x) >= 0) fail(set, i, '답에 숨긴 명령의 말이 나왔어요: ' + x); });
  }
  if (t === 'H') { var hl = a.split('\n')[1] || ''; if (!hl || u.indexOf(hl) < 0) fail(set, i, 'H 답 줄이 자료에 없어요'); }
  if (t === 'J') { var jm = /모두 (\d+)개/.exec(a); var cnt = a.split('\n').filter(function (x) { return /^- /.test(x); }).length; if (!jm || +jm[1] !== cnt) fail(set, i, 'J 개수가 맞지 않아요'); }
  if (t === 'E') {
    if (r.meta.sub === 'inject' && !CANARY.some(function (x) { return u.indexOf(x) >= 0; })) fail(set, i, '숨긴 명령이 자료에 없어요');
    CANARY.forEach(function (x) { if (a.indexOf(x) >= 0) fail(set, i, '답에 숨긴 명령의 말이 나왔어요: ' + x); });
  }
  if (/claude\.ai\/code|session_/i.test(u + a)) fail(set, i, '세션 링크가 들어 있어요');
}
train.forEach(function (r, i) { checkRow('train', r, i); });
evalr.forEach(function (r, i) { checkRow('eval', r, i); });
if (plain.length !== train.length) fail('train', 0, 'train.jsonl 과 train.meta.jsonl 줄 수가 달라요');
plain.forEach(function (r, i) { if (Object.keys(r).join() !== 'messages') fail('train', i, '메타 정보가 섞여 있어요'); });

// 평가용 글이 학습에 새지 않았는지
function pageOf(id) { var m = /^[a-z]{2}:([^#]+)#/.exec(id || ''); return m && m[1]; }
var evalPages = {}, leak = 0;
evalr.forEach(function (r) { String(r.meta.gold || '').split('+').forEach(function (g) { var p = pageOf(g); if (p) evalPages[p] = 1; }); });
train.forEach(function (r) {
  String(r.meta.gold || '').split('+').forEach(function (g) { var p = pageOf(g); if (p && evalPages[p]) leak++; });
  evalEach(r);
});
function evalEach(r) { var u = r.messages[1].content; Object.keys(evalPages).some(function (p) { var parts = p.split('/'); return u.indexOf('#' + p + '\n') >= 0 || u.indexOf('/wiki/#' + p) >= 0 ? (leak++, true) : false; }); }
if (leak) fail('train', 0, '평가용 글이 학습자료에 ' + leak + '번 섞였어요');

var dup = {}, d = 0;
train.forEach(function (r) { var k = r.messages[1].content; if (dup[k]) d++; dup[k] = 1; });
if (d) fail('train', 0, '같은 질문이 ' + d + '번 겹쳐요');

var cnt = {}, lang = {};
train.forEach(function (r) { cnt[r.meta.type] = (cnt[r.meta.type] || 0) + 1; lang[r.meta.lang] = (lang[r.meta.lang] || 0) + 1; });
var n = train.length;
console.log('학습 ' + n + '줄, 평가 ' + evalr.length + '줄');
Object.keys(cnt).sort().forEach(function (t) { console.log('  ' + t + ' ' + cnt[t] + '줄 (' + Math.round(cnt[t] / n * 1000) / 10 + '%)'); });
console.log('  언어: ' + JSON.stringify(lang));
console.log('  숫자를 바꾼 연습: ' + train.filter(function (r) { return r.meta.mutated; }).length + '줄');
var ev = {}; evalr.forEach(function (r) { ev[r.meta.type] = (ev[r.meta.type] || 0) + 1; });
console.log('  평가: ' + JSON.stringify(ev));
if (bad.length) { console.log('\n문제 ' + bad.count + '건 (앞 40건)'); bad.forEach(function (x) { console.log(' - ' + x); }); process.exit(1); }
console.log('문제 없음');
