// 자료 다듬기 단계(다른 표기로 다시 찾기, 맞는 자료 고르기)가 처음 검색 결과를 실제로 바꾸는지 잰다. 사용: node refine-eval.js [출력.json]
// 질문마다 서고 /search 로 처음 결과를 받고, 화면과 같은 글(js/refine.js)로 /pick 을 불러 「다른 표기」와 「자료 고르기」 결과를 적는다.
// 바뀌는 건 없고 DB 도 안 건드린다(검색·고르기만). /pick 은 한 IP 가 1분에 40번까지라 천천히 보낸다.
'use strict';
const fs = require('fs'), path = require('path');
const R = require('../../js/refine.js');
const BASE = 'https://taloric-knowledge.frenchfries777mc.workers.dev', ORIGIN = 'https://taloric.frenchfries777.com', out = process.argv[2] || 'refine-eval.json';
const qp = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions-plain.json'), 'utf8'));
const extra = ['스틱세움 하랄드가 뭐야', '스틱세움 캐릭터 뭐 있어', '스틱세움 새 캐릭터 알려줘', '비콘폴 마을 섬이 뭐야', '임진왜란은 언제 일어났어', '한글은 누가 만들었어', '물은 몇 도에서 끓어?', '에베레스트 산 높이가 얼마야', '빛의 속도는 얼마야?'];
const qs = [].concat(qp['지식'], qp['게임'], qp['일상'], qp['코딩'], extra);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastPick = 0, lastSearch = 0;   // 서버는 한 IP 가 1분에 /search 30번, /pick 40번까지
async function pick(prompt) {
  const wait = 1700 - (Date.now() - lastPick); if (wait > 0) await sleep(wait); lastPick = Date.now();
  try { const r = await fetch(BASE + '/pick', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ prompt }) }); const j = await r.json(); return typeof j.text === 'string' ? j.text : ''; } catch (e) { return ''; }
}
async function search(q) {
  const wait = 2300 - (Date.now() - lastSearch); if (wait > 0) await sleep(wait); lastSearch = Date.now();
  try { const r = await fetch(BASE + '/search', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ q: String(q).slice(0, 300), k: 5 }) }); const j = await r.json(); return { results: Array.isArray(j.results) ? j.results : [], top: typeof j.top === 'number' ? j.top : null, min: j.min }; } catch (e) { return { results: [], top: null }; }
}
const brief = (rs) => rs.map((r) => (r.title || '').slice(0, 22) + (r.heading ? '#' + r.heading.slice(0, 12) : '') + '(' + (typeof r.score === 'number' ? r.score.toFixed(3) : '?') + ')');
(async () => {
  const rows = [];
  for (const q of qs) {
    const f0 = await search(q), row = { q, top: f0.top, n0: f0.results.length, first: brief(f0.results.slice(0, 5)) };
    let found = { results: f0.results, top: f0.top };
    if (R.weak(found)) {
      const alts = R.parseAlts(await pick(R.altPrompt(q, '')), q); row.alts = alts;
      if (alts.length) { const more = []; for (const a of alts) more.push(await search(a)); const merged = R.merge(found.results, more.map((m) => m.results)); row.merged = brief(merged.slice(0, 5)); row.altChanged = merged.slice(0, 3).map((r) => r.title + '|' + r.heading).join() !== found.results.slice(0, 3).map((r) => r.title + '|' + r.heading).join(); found = { results: merged, top: Math.max.apply(null, merged.map((r) => r.score || 0).concat([f0.top || 0])) }; }
    }
    row.weak = R.weak({ results: f0.results, top: f0.top });
    const rs = found.results; row.nAfterAlt = rs.length;
    const wk = R.weak(found); row.nFinal = rs.length; row.weakFinal = wk;
    if (rs.length >= 3 || (rs.length >= 1 && wk)) {   // agent.js 와 같은 조건(자료가 한두 개여도 약하면 맞는지 본다)
      const raw = await pick(R.choosePrompt(q, rs)); const ch = R.parseChoice(raw, Math.min(rs.length, 8)), keep = R.apply(rs, ch), top3 = rs.slice(0, 3);
      const k = (r) => r.title + '|' + r.heading; row.small = rs.length < 3;
      row.choose = raw.slice(0, 20); row.keep = keep.map((r) => r.title.slice(0, 20) + '#' + (r.heading || '').slice(0, 10)); row.sameAsTop3 = keep.length === top3.length && keep.every((r, i) => k(r) === k(top3[i]));
      row.sameSet = keep.length === top3.length && keep.every((r) => top3.some((t) => k(t) === k(r)));
      row.keepNone = keep.length === 0;
    }
    rows.push(row);
    console.log('R', q, '| top', row.top, '| weak', row.weak, '| alts', (row.alts || []).join(',') || '-', '| altChanged', row.altChanged === undefined ? '-' : row.altChanged, '| choose', row.choose === undefined ? '-' : row.choose, '| sameTop3', row.sameAsTop3 === undefined ? '-' : row.sameAsTop3, '| sameSet', row.sameSet === undefined ? '-' : row.sameSet, '| first', row.first.slice(0, 3).join(' / '), '| keep', (row.keep || []).join(' / '));
  }
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log('DONE', rows.length);
})();
