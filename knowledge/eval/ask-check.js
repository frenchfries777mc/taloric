#!/usr/bin/env node
// 질문 몇 개를 서고에 물어 위 5개 자료(글 번호, 점수, 제목)를 보여 준다. DB 는 읽기만 한다(Worker 와 같은 길: gemma 256 + kb_match256).
//   node knowledge/eval/ask-check.js "질문1" "질문2" ...
'use strict';
const { embedGemma } = require('../lib/embed');
(async () => {
  const env = process.env, qs = process.argv.slice(2).filter(Boolean);
  ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].forEach((k) => { if (!env[k]) throw new Error(k + ' 가 필요해요'); });
  if (!qs.length) throw new Error('질문이 없어요');
  const vecs = await embedGemma(qs.map((q) => 'task: search result | query: ' + q), { accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN, dimensions: 256 });
  const md = ['## 질문별 위 5개 자료', ''];
  for (let i = 0; i < qs.length; i++) {
    const r = await fetch(env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/kb_match256', { method: 'POST', headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ query_embedding: '[' + vecs[i].join(',') + ']', match_count: 5 }) });
    const t = await r.text(); if (!r.ok) throw new Error('kb_match256 → HTTP ' + r.status + ' ' + t.slice(0, 200));
    md.push('### ' + qs[i], '', '| 점수 | 글 | 제목 |', '|---|---|---|');
    JSON.parse(t).forEach((x) => md.push('| ' + Number(x.score).toFixed(3) + ' | `' + x.doc_id + '` | ' + String(x.title || '').replace(/\|/g, '/').slice(0, 60) + ' |'));
    md.push('');
  }
  // WORKER_URL 이 있으면 진짜 서버(/search)가 고른 자료도 보여 준다(기준선과 사용 안내 보정까지 거친 최종 결과)
  if (env.WORKER_URL) {
    md.push('## 서버(/search)가 실제로 고른 자료', '');
    for (const q of qs) {
      const r = await fetch(env.WORKER_URL.replace(/\/+$/, '') + '/search', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://frenchfries777.com' }, body: JSON.stringify({ q, k: 5 }) });
      const j = await r.json().catch(() => ({}));
      md.push('### ' + q, '', '(HTTP ' + r.status + ', 기준선 ' + j.min + ')', '');
      (j.results || []).forEach((x) => md.push('- `' + x.id + '` ' + x.score));
      if (!(j.results || []).length) md.push('- (없음)');
      md.push('');
    }
  }
  const out = md.join('\n'); console.log(out);
  if (env.GITHUB_STEP_SUMMARY) require('fs').appendFileSync(env.GITHUB_STEP_SUMMARY, out);
})().catch((e) => { console.error('::error::' + String(e && e.message || e).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
