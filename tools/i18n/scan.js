'use strict';
// 실행: node tools/i18n/scan.js [파일이름…]   (js/*.js 에서 화면에 나올 법한 한국어 문자열 중 번역표에 없는 것을 파일별로 보여 준다)
//       node tools/i18n/scan.js --write         (지금 상태를 tools/i18n/pending.json 에 적는다: 파일별로 번역이 아직 없는 글 개수)
// 화면 글이 아닌 문자열(AI 프롬프트 등)은 문자열 바로 앞에 /*i18n-skip*/ 을 적어 센 것에서 뺀다.
// test/i18n.test.js 가 이 개수가 pending.json 보다 늘지 않았는지, 새 js 파일은 0개인지 확인한다. 번역을 추가해서 줄었으면 --write 로 다시 적는다.
// 코드 안의 한국어 문자열을 따로 뽑는 이유: 화면 글은 코드가 만들어 DOM 에 넣고(js/i18n.js 가 그 글을 표에서 찾아 바꾼다), 표에 없으면 조용히 한국어로 남기 때문이다.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
// 화면에 나오지 않는 글(AI 에게 주는 프롬프트, 규칙)이 대부분인 파일: 번역 대상이 아니다. 관리자 화면(admin.js)도 한국어만 쓴다.
const IGNORE_FILES = new Set(['i18n.js', 'admin.js', 'router.js', 'agent.js', 'persona.js', 'intent.js', 'art.js', 'config.js', 'wikisearch.js', 'knowledge.js', 'status-phrases.js', 'asof.js', 'imagegen.js', 'sitewatch.js', 'bundle-a.js', 'bundle-b.js']);

function extract(src) {   // 주석을 뺀 문자열 리터럴(템플릿 글 포함) 중 한글이 든 것
  const out = []; let i = 0; const n = src.length;
  function readStr(q) { let s = ''; i++; while (i < n && src[i] !== q) { if (src[i] === '\\') { const c = src[i + 1]; s += c === 'n' ? '\n' : c === 't' ? '\t' : c === 'u' ? (() => { const h = src.substr(i + 2, 4); i += 4; return String.fromCharCode(parseInt(h, 16)); })() : "'\"\\`$".includes(c) ? c : '\\' + c; i += 2; continue; } s += src[i++]; } i++; return s; }
  function readTpl() {
    i++; let cur = ''; const parts = [];
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') { const c = src[i + 1]; cur += c === 'n' ? '\n' : '`$\\'.includes(c) ? c : '\\' + c; i += 2; continue; }
      if (src[i] === '$' && src[i + 1] === '{') {
        parts.push(cur); cur = ''; i += 2; let d = 1;
        while (i < n && d > 0) { const ch = src[i]; if (ch === '{') { d++; i++; } else if (ch === '}') { d--; i++; } else if (ch === "'" || ch === '"') push(readStr(ch)); else if (ch === '`') readTpl().forEach(push); else i++; }
        continue;
      }
      cur += src[i++];
    }
    i++; parts.push(cur); return parts;
  }
  let skipNext = false;   // /*i18n-skip*/ 바로 뒤 문자열 하나는 화면 글이 아니라는 표시(AI 프롬프트 등)
  function push(s) { if (skipNext) { skipNext = false; return; } if (/[가-힣]/.test(s)) out.push(s); }
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; }
    else if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) break; if (/^\/\*\s*i18n-skip\s*\*\/$/.test(src.slice(i, e + 2))) skipNext = true; i = e + 2; }
    else if (c === "'" || c === '"') push(readStr(c));
    else if (c === '`') readTpl().forEach(push);
    else if (c === '/') {   // 정규식 리터럴이면 건너뛴다
      let k = i - 1; while (k >= 0 && /\s/.test(src[k])) k--;
      const pc = src[k];
      if (!pc || /[(,=:[!&|?{};+\-*%<>~^]/.test(pc) || /(return|typeof)$/.test(src.slice(Math.max(0, k - 6), k + 1))) { i++; while (i < n && src[i] !== '/') { if (src[i] === '\\') i++; else if (src[i] === '[') { while (i < n && src[i] !== ']') { if (src[i] === '\\') i++; i++; } } i++; } i++; }
      else i++;
    } else i++;
  }
  return out;
}
// 화면 글이 아닌 것으로 보이는 문자열(AI 프롬프트, 규칙 목록, 한 글자 조각)은 센다 해도 의미가 없어서 뺀다.
function uiLike(s) {
  const t = s.trim();
  if (!t || t.length > 220) return false;
  if (/지시|JSON|\[자료\]|<\/?[a-z_]+>|사용자(가|의|는|에게)|하세요|마세요|쓰세요/.test(t) && t.length > 30) return false;
  if (/^[가-힣]$/.test(t) || /^[가-힣|]+$/.test(t) && t.includes('|')) return false;
  return true;
}
function loadTable() {
  const I = require('../../js/i18n.js');
  ['en', 'es', 'ja', 'fr'].forEach((l) => new Function('window', fs.readFileSync(path.join(ROOT, 'js', 'i18n', l + '.js'), 'utf8'))({ TaloricI18n: I }));
  return I;
}
function scan(files) {
  const I = loadTable(), res = {};
  // 문장을 코드에서 조각(「자료 」 + n + 「개」)으로 붙여 만들면 조각마다는 표에 없다. 표의 틀({0})의 고정 글 안에 그 조각이 있으면 번역된 것으로 본다.
  const keys = fs.readFileSync(path.join(__dirname, 'strings.txt'), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('‖')[0].replace(/\|btn$/, ''));
  const frag = (t) => keys.some((k) => k.indexOf(t) >= 0);
  const list = (files && files.length ? files : fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')));
  list.forEach((f) => {
    if (IGNORE_FILES.has(f)) return;
    const seen = new Set();
    extract(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).forEach((s) => {
      const t = s.trim();
      if (!t || seen.has(t) || !uiLike(t)) return;
      seen.add(t);
      if (I._tr(t, 'en') === t && I._tr(t, 'en', '|btn') === t && !frag(t)) (res[f] = res[f] || []).push(t);
    });
  });
  return res;
}
module.exports = { scan, extract, uiLike, IGNORE_FILES };
if (require.main === module) {
  const args = process.argv.slice(2), write = args.includes('--write'), files = args.filter((a) => a[0] !== '-');
  const r = scan(files);
  if (write) {
    const counts = {}; Object.keys(r).sort().forEach((f) => { counts[f] = r[f].length; });
    fs.writeFileSync(path.join(__dirname, 'pending.json'), JSON.stringify(counts, null, 1) + '\n');
    console.log('pending.json: ' + Object.keys(counts).length + '개 파일, ' + Object.values(counts).reduce((a, b) => a + b, 0) + '글');
  } else {
    Object.keys(r).sort().forEach((f) => { console.log('## ' + f + ' (' + r[f].length + ')'); r[f].forEach((s) => console.log(JSON.stringify(s))); });
  }
}
