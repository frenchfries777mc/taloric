#!/usr/bin/env node
// 코딩 요약 자료 계획(plan.json)을 256차원으로만 DB 에 넣는다(승인한 지문 필요. 새로 고침 모드 --refresh: 바뀐 글만 다시 임베딩, 사라진 글은 지움).
'use strict';
const L = require('./lib');
const I = require('../codedocs/ingest');
module.exports = { ingest: I.ingest, summaryMd: I.summaryMd, docHash: I.docHash };
if (require.main === module) I.cli(L, '코딩 요약 자료');
