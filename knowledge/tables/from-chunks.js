#!/usr/bin/env node
// 이미 서고에 들어간 게임 자료의 표를, DB 에 있는 조각(kb_chunks)을 이어 붙여 다시 만들어 kb_tables 에 넣는다.
// 원본 글을 저장소에 올리지 않아도 되고(공개 저장소), 서비스 키만 있으면 된다.
//   node knowledge/tables/from-chunks.js [--dry-run] [--prefix gamesrc/]
// 조각을 소제목(heading) 줄과 함께 이어 붙이고, 표가 조각 경계에서 이어질 때 다시 붙여 둔 머리글(머리글+구분 줄)은 한 번만 남긴다.
// 줄 하나가 500자를 넘어 조각 중간에서 잘린 표(칸 수가 안 맞는 행)는 믿을 수 없어서 그 표는 넣지 않는다.
'use strict';
const { extractTables, splitRow, isRow, isSep } = require('./parse');

// chunks: [{ idx, heading, text }] (idx 순) → 이어 붙인 글
function joinChunks(chunks) {
  const out = []; let prevHead = null, lastHdr = null;
  chunks.forEach((c) => {
    const lines = String(c.text || '').split('\n');
    if (c.heading && c.heading !== prevHead) out.push('', '## ' + c.heading, '');
    prevHead = c.heading;
    // 앞 조각이 표 행으로 끝났고 이 조각이 같은 머리글로 시작하면 머리글 두 줄을 뺀다
    if (lastHdr && lines.length >= 2 && lines[0] === lastHdr[0] && isSep(lines[1]) && lines[1] === lastHdr[1] && out.length && isRow(out[out.length - 1])) lines.splice(0, 2);
    lines.forEach((ln) => out.push(ln));
    // 이 조각 안 마지막 표의 머리글을 기억
    lastHdr = null;
    for (let i = lines.length - 1; i >= 1; i--) if (isSep(lines[i]) && isRow(lines[i - 1])) { lastHdr = [lines[i - 1], lines[i]]; break; }
    if (!lastHdr && out.length) lastHdr = prevHdr(out);   // 머리글이 이 조각에 없으면(표 중간 조각) 앞 머리글을 이어 간다
  });
  return out.join('\n');
}
// 지금까지 이어 붙인 글에서 마지막 표의 머리글 두 줄
function prevHdr(out) {
  for (let i = out.length - 1; i >= 1; i--) if (isSep(out[i]) && isRow(out[i - 1])) return [out[i - 1], out[i]];
  return null;
}

function tablesFromChunks(docId, chunks) {
  const text = joinChunks(chunks);
  return extractTables({ id: docId, text }).filter((t) => t.rows.every((r) => r.every((c, i) => i < t.cols.length)) && rowsIntact(text, t));
}
// 원문에서 그 표의 행 줄들이 모두 머리글과 같은 칸 수였는지, 표 바로 아래에 | 로 시작했다가 잘린 줄이 없는지 다시 확인한다
// (parse 는 모자란 칸을 빈 칸으로 채우고 끝의 | 가 없는 줄은 표 밖으로 보기 때문에 원문으로 확인한다)
function rowsIntact(text, t) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    if (!isRow(lines[i]) || !isSep(lines[i + 1])) continue;
    if (JSON.stringify(splitRow(lines[i])) !== JSON.stringify(t.cols)) continue;
    let j = i + 2, n = 0, good = true;
    while (j < lines.length && isRow(lines[j])) { if (!isSep(lines[j])) { n++; if (splitRow(lines[j]).length !== t.cols.length) good = false; } j++; }
    if (j < lines.length && /^\s*\|/.test(lines[j])) good = false;   // 끝의 | 가 없는 줄 = 조각에서 잘린 줄
    if (n === t.rows.length) return good;
  }
  return true;
}
module.exports = { joinChunks, tablesFromChunks };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), prefix = a.includes('--prefix') ? a[a.indexOf('--prefix') + 1] : 'gamesrc/', dry = a.includes('--dry-run');
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY 가 필요해요');
    const { client } = require('../lib/supabase');
    const sb = client({ url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
    const byDoc = new Map();
    for (let off = 0; ; off += 1000) {
      const rows = await sb.chunksByPrefix(prefix, off);
      rows.forEach((r) => { if (!byDoc.has(r.doc_id)) byDoc.set(r.doc_id, []); byDoc.get(r.doc_id).push(r); });
      if (rows.length < 1000) break;
    }
    let docs = 0, tables = 0, withT = 0, skipped = 0;
    for (const [id, cs] of byDoc) {
      docs++; cs.sort((x, y) => x.idx - y.idx);
      const direct = extractTables({ id, text: joinChunks(cs) }), t = tablesFromChunks(id, cs);
      skipped += direct.length - t.length;
      if (!t.length) continue;
      withT++; tables += t.length;
      if (!dry) await sb.setTables(id, t.map((x, i) => ({ ...x, idx: i })));
    }
    console.log((dry ? '(시험 실행) ' : '') + '글 ' + docs + '개 중 표가 있는 글 ' + withT + '개, 표 ' + tables + '개 ' + (dry ? '' : '넣음 ') + '(잘린 표라 건너뜀 ' + skipped + ')');
  })().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
}
