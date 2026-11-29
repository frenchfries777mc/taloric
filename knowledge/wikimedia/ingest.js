#!/usr/bin/env node
// 승인한 위키 자매 사이트 계획(plan.json)대로 글을 256차원으로만 DB에 넣는다. 흐름은 코딩 문서 넣기와 같다(지문 확인, 70%/85% 규칙, 이어 돌리기 안전).
//   node knowledge/wikimedia/ingest.js --plan plan.json --approve <지문> [--dry-run] [--over-cap] [--max-docs N]
'use strict';
const L = require('./lib');
const I = require('../codedocs/ingest');
module.exports = { ingest: I.ingest, summaryMd: I.summaryMd };
if (require.main === module) I.cli(L, '위키 자매 사이트');
