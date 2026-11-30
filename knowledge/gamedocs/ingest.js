#!/usr/bin/env node
// 승인한 게임 1차 자료 계획(plan.json)대로 글을 256차원으로만 DB에 넣는다. 흐름은 코딩 문서 넣기와 같다.
//   node knowledge/gamedocs/ingest.js --plan plan.json --approve <지문> [--dry-run] [--over-cap] [--max-docs N]
'use strict';
const L = require('./lib');
const I = require('../codedocs/ingest');
module.exports = { ingest: I.ingest, summaryMd: I.summaryMd, docHash: I.docHash };
if (require.main === module) I.cli(L, '게임 1차 자료');
