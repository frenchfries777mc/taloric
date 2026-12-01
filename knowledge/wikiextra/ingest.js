#!/usr/bin/env node
// 승인한 위키백과 추가 계획(plan.json)을 Oracle 서고에 넣는다. 흐름은 코딩 문서 넣기와 같다(지문 확인, 안전장치).
//   node knowledge/wikiextra/ingest.js --oracle --plan plan.json --approve <지문> [--dry-run] [--max-docs N]
'use strict';
const L = require('./lib');
const I = require('../codedocs/ingest');
module.exports = { ingest: I.ingest, summaryMd: I.summaryMd };
if (require.main === module) {
  if (!process.argv.includes('--oracle')) { console.error('::error::위키백과 추가분은 --oracle 로만 넣어요(Supabase 에는 넣지 않아요)'); process.exit(1); }
  I.cli(L, '위키백과 추가');
}
