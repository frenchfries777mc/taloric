'use strict';
// 모델 버전을 올린다. 실행: node tools/models/auto.js <before> <after> [--library]
// Finch 는 before..after 사이에 lora 가 바뀌었으면 자동. Metis·Fledge 는 --library 를 줄 때만(워크플로를 손으로 돌릴 때).
// 올릴 게 있으면 data/model-versions.json 을 고치고 사본을 다시 만든다. 출력은 올린 모델 목록(없으면 none).
const cp = require('child_process'), fs = require('fs'), path = require('path');
const S = require('./sync.js');
const ROOT = path.join(__dirname, '..', '..');
// 새 어댑터가 적용됐는지: lora 값이 달라졌고 새 값이 비어 있지 않을 때
function loraApplied(before, after) {
  const pick = (t) => { try { const j = JSON.parse(t); return [JSON.stringify(j.lora || null), JSON.stringify((j.chat && j.chat.lora) || null)]; } catch { return ['null', 'null']; } };
  const b = pick(before), a = pick(after);
  return [0, 1].some((i) => a[i] !== b[i] && a[i] !== 'null');
}
function decide(o) { const ids = []; if (o.library) ids.push('metis', 'fledge'); if (loraApplied(o.activeBefore, o.activeAfter)) ids.push('finch'); return ids; }
function git(args) { return cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
function show(rev) { try { return git(['show', rev + ':oracle/llm/active.json']); } catch { return ''; } }
if (require.main === module) {
  const args = process.argv.slice(2), library = args.indexOf('--library') >= 0, [b, a] = args.filter((x) => x[0] !== '-');
  const cur = S.load(), ok = b && a && !/^0+$/.test(b), ids = decide({ library, activeBefore: ok ? show(b) : '', activeAfter: ok ? show(a) : '' });
  if (!ids.length) { console.log('none'); process.exit(0); }
  const v = S.bump(cur, ids);
  fs.writeFileSync(path.join(ROOT, 'data', 'model-versions.json'), JSON.stringify(v, null, 2) + '\n');
  const r = S.render(v);
  fs.writeFileSync(path.join(ROOT, 'js', 'model-versions.js'), r.client);
  fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'model-versions-data.js'), r.worker);
  console.log(ids.join(','));
}
module.exports = { decide, loraApplied };
