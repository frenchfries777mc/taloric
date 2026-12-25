'use strict';
// main 에 합쳐진 뒤(before..after) 모델 버전을 올린다. 실행: node tools/models/auto.js <before> <after>
// 올릴 게 있으면 data/model-versions.json 을 고치고 사본을 다시 만든다. 출력은 올린 모델 목록(없으면 none).
const cp = require('child_process'), fs = require('fs'), path = require('path');
const S = require('./sync.js');
const ROOT = path.join(__dirname, '..', '..');
const LIB_DIRS = ['docs/facts', 'docs/code'];
const BATCH = 500;   // 서고에 새 글(## 제목 한 개 = 글 하나)이 지난 적용 때보다 이만큼 쌓이면 Metis·Fledge 를 한꺼번에 적용하고 버전을 올린다
// 새 어댑터가 적용됐는지: lora 값이 달라졌고 새 값이 비어 있지 않을 때
function loraApplied(before, after) {
  const pick = (t) => { try { const j = JSON.parse(t); return [JSON.stringify(j.lora || null), JSON.stringify((j.chat && j.chat.lora) || null)]; } catch { return ['null', 'null']; } };
  const b = pick(before), a = pick(after);
  return [0, 1].some((i) => a[i] !== b[i] && a[i] !== 'null');
}
function countSections(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) n += countSections(f);
    else if (/\.md$/.test(e.name)) n += (fs.readFileSync(f, 'utf8').match(/^## /gm) || []).length;
  }
  return n;
}
function librarySections() { return LIB_DIRS.reduce((n, d) => n + countSections(path.join(ROOT, d)), 0); }
function libraryFull(sections, since) { return sections - since >= BATCH; }
function decide(o) { const ids = []; if (libraryFull(o.sections, o.since)) ids.push('metis', 'fledge'); if (loraApplied(o.activeBefore, o.activeAfter)) ids.push('finch'); return ids; }
function git(args) { return cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
function show(rev) { try { return git(['show', rev + ':oracle/llm/active.json']); } catch { return ''; } }
if (require.main === module) {
  const [b, a] = process.argv.slice(2);
  if (!b || !a || /^0+$/.test(b)) { console.log('none'); process.exit(0); }
  const cur = S.load(), sections = librarySections(), ids = decide({ sections, since: cur.since, activeBefore: show(b), activeAfter: show(a) });
  if (!ids.length) { console.log('none'); process.exit(0); }
  const v = S.bump(cur, ids);
  if (ids.indexOf('metis') >= 0) v.since = sections;
  fs.writeFileSync(path.join(ROOT, 'data', 'model-versions.json'), JSON.stringify(v, null, 2) + '\n');
  const r = S.render(v);
  fs.writeFileSync(path.join(ROOT, 'js', 'model-versions.js'), r.client);
  fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'model-versions-data.js'), r.worker);
  console.log(ids.join(','));
}
module.exports = { decide, loraApplied, libraryFull, librarySections, BATCH };
