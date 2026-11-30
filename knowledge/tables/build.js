#!/usr/bin/env node
// 게임 자료 계획(plan.json)의 글에서 표를 뽑아 kb_tables 에 넣는 SQL(또는 바로 DB)로 만든다. 이미 서고에 들어간 글의 표를 채울 때 한 번 쓴다.
//   node knowledge/tables/build.js --plan plan.json [--plan plan2.json] --out 폴더        → 폴더/tables-01.sql … (각 150KB 안팎)
//   node knowledge/tables/build.js --plan plan.json --apply                                → SUPABASE_URL, SUPABASE_SERVICE_KEY 로 바로 넣는다
// 서고에 없는 글(kb_docs 에 id 가 없는 글)은 외래키 때문에 실패하니, SQL 은 글이 있는 경우에만 넣도록 만든다.
'use strict';
const fs = require('fs');
const path = require('path');
const { extractTables } = require('./parse');

const esc = (s) => String(s).replace(/'/g, "''");
function collect(plans) {
  const out = [];
  plans.forEach((f) => JSON.parse(fs.readFileSync(f, 'utf8')).items.forEach((it) => { const t = extractTables(it); if (t.length) out.push({ id: it.id, tables: t }); }));
  return out;
}
function sqlFor(d) { return "select public.kb_tables_set('" + esc(d.id) + "', '" + esc(JSON.stringify(d.tables)) + "'::jsonb) where exists (select 1 from public.kb_docs where id = '" + esc(d.id) + "');"; }
function toFiles(docs, limit) {
  const files = []; let cur = '', n = 0;
  docs.forEach((d) => { const s = sqlFor(d) + '\n'; if (cur && cur.length + s.length > (limit || 150000)) { files.push(cur); cur = ''; } cur += s; n++; });
  if (cur) files.push(cur);
  return { files, docs: n, tables: docs.reduce((a, d) => a + d.tables.length, 0) };
}
module.exports = { collect, sqlFor, toFiles };

if (require.main === module) {
  (async () => {
    const a = process.argv.slice(2), plans = []; let out = '';
    a.forEach((x, i) => { if (x === '--plan') plans.push(a[i + 1]); if (x === '--out') out = a[i + 1]; });
    if (!plans.length) throw new Error('--plan 이 필요해요');
    const docs = collect(plans), r = toFiles(docs);
    if (a.includes('--apply')) {
      const { client } = require('../lib/supabase');
      if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY 가 필요해요');
      const sb = client({ url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
      let ok = 0, skip = 0;
      for (const d of docs) { try { await sb.setTables(d.id, d.tables); ok++; } catch (e) { skip++; console.log('건너뜀 ' + d.id + ': ' + String(e.message).slice(0, 100)); } }
      console.log('글 ' + ok + '개의 표를 넣었어요(건너뜀 ' + skip + ')');
    } else {
      if (!out) throw new Error('--out 폴더가 필요해요');
      fs.mkdirSync(out, { recursive: true });
      r.files.forEach((s, i) => fs.writeFileSync(path.join(out, 'tables-' + String(i + 1).padStart(2, '0') + '.sql'), s));
      console.log('글 ' + r.docs + '개, 표 ' + r.tables + '개 → 파일 ' + r.files.length + '개');
    }
  })().catch((e) => { console.error('::error::' + String(e && e.message || e)); process.exit(1); });
}
