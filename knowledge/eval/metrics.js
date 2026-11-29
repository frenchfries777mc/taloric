// 검색 평가 계산(순수 함수). 입출력과 네트워크는 run.js 가 맡는다.
// 순위 입력: 질문마다 [{doc_id, text, score}] (점수 높은 순, 조각 단위)
'use strict';

const baseId = (id) => String(id).replace(/@[a-z]{2,3}$/, '');

// 조각 순위 → 글 순위(같은 글은 가장 높은 점수 하나로 묶는다). 번역본은 별도 글로 센다.
function distinctDocs(ranked) {
  const seen = new Map(), out = [];
  (ranked || []).forEach((r) => {
    if (seen.has(r.doc_id)) return;
    const d = { doc_id: r.doc_id, score: r.score };
    seen.set(r.doc_id, d); out.push(d);
  });
  return out;
}

// 정답 글이 몇 번째에 나오는지(번역본도 같은 글로 본다 = 느슨한 기준). 없으면 null
function goldRank(ranked, gold) {
  const docs = [], seen = new Set();
  (ranked || []).forEach((r) => { const b = baseId(r.doc_id); if (!seen.has(b)) { seen.add(b); docs.push({ b, score: r.score }); } });
  const i = docs.findIndex((d) => d.b === baseId(gold));
  return i < 0 ? null : { rank: i + 1, score: docs[i].score };
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
}
const r3 = (x) => x == null ? null : Math.round(x * 1000) / 1000;
const mean = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

// 정답 글 점수(양성)가 자료 없어야 하는 질문의 1등 점수(음성)보다 높을 확률(AUC). 같으면 절반.
function auc(pos, neg) {
  if (!pos.length || !neg.length) return null;
  let w = 0;
  pos.forEach((p) => neg.forEach((n) => { w += p > n ? 1 : p === n ? 0.5 : 0; }));
  return w / (pos.length * neg.length);
}

function evaluate(questions, rankings, o) {
  o = o || {};
  const step = o.step || 0.01, grid = [];
  for (let t = 0; t <= 1 + 1e-9; t += step) grid.push(Math.round(t * 1000) / 1000);
  const res = { n: questions.length, groups: {}, neg: {}, thresholds: [], recommend: {}, missing: [] };
  const pos = [], negs = [];
  const grp = (k) => res.groups[k] || (res.groups[k] = { n: 0, hit1: 0, hit3: 0, hit5: 0, mrr: 0, exact1: 0, keyN: 0, keyHit5: 0, goldScores: [] });

  questions.forEach((q) => {
    const ranked = rankings[q.id] || [];
    if (q.neg) { negs.push({ q, top1: ranked.length ? ranked[0].score : 0 }); return; }
    const g = goldRank(ranked, q.gold), a = grp(q.type), all = grp('전체');
    [a, all].forEach((x) => {
      x.n++;
      if (g && g.rank <= 1) x.hit1++;
      if (g && g.rank <= 3) x.hit3++;
      if (g && g.rank <= 5) x.hit5++;
      if (g) x.mrr += 1 / g.rank;
      if (ranked.length && ranked[0].doc_id === q.gold) x.exact1++;
      if (q.key) { x.keyN++; if (ranked.slice(0, 5).some((r) => String(r.text).includes(q.key))) x.keyHit5++; }
      if (g && g.rank <= 5) x.goldScores.push(g.score);
    });
    if (!g) res.missing.push({ id: q.id, type: q.type, q: q.q, gold: q.gold, top: ranked.slice(0, 3).map((r) => r.doc_id + ' ' + r3(r.score)) });
    pos.push({ q, kept: g && g.rank <= 5 ? g.score : null });
  });

  Object.keys(res.groups).forEach((k) => {
    const x = res.groups[k], n = x.n || 1, gs = x.goldScores.slice().sort((p, q) => p - q);
    res.groups[k] = { n: x.n, hit1: r3(x.hit1 / n), hit3: r3(x.hit3 / n), hit5: r3(x.hit5 / n), mrr: r3(x.mrr / n), exact1: r3(x.exact1 / n), keyHit5: x.keyN ? r3(x.keyHit5 / x.keyN) : null, goldScoreP10: r3(percentile(gs, 0.1)), goldScoreP50: r3(percentile(gs, 0.5)) };
  });

  const nTop = negs.map((x) => x.top1).sort((a, b) => a - b);
  res.neg = { n: negs.length, min: r3(nTop[0]), p50: r3(percentile(nTop, 0.5)), p90: r3(percentile(nTop, 0.9)), max: r3(nTop[nTop.length - 1]), mean: r3(mean(nTop)) };
  const byType = {};
  negs.forEach((x) => { (byType[x.q.type] = byType[x.q.type] || []).push(x.top1); });
  res.neg.byType = Object.fromEntries(Object.keys(byType).map((k) => [k, { n: byType[k].length, mean: r3(mean(byType[k])), max: r3(Math.max.apply(null, byType[k])) }]));
  res.auc = r3(auc(pos.filter((p) => p.kept != null).map((p) => p.kept), nTop));

  grid.forEach((t) => {
    const recall = pos.length ? pos.filter((p) => p.kept != null && p.kept >= t).length / pos.length : 0;
    const far = negs.length ? negs.filter((x) => x.top1 >= t).length / negs.length : 0;
    res.thresholds.push({ t, recall: r3(recall), far: r3(far) });
  });
  [0.05, 0.1, 0.2].forEach((target) => {
    const ok = res.thresholds.find((x) => x.far <= target);
    res.recommend['far' + Math.round(target * 100)] = ok ? { t: ok.t, recall: ok.recall, far: ok.far } : null;
  });
  return res;
}

// 사람이 읽는 표(마크다운). results: [{name, ev}]
function markdown(results, meta) {
  const L = [];
  L.push('## Taloric 검색 평가' + (meta && meta.when ? ' (' + meta.when + ')' : ''), '');
  if (meta && meta.note) L.push(meta.note, '');
  L.push('질문 ' + results[0].ev.n + '개. 정답이 있는 질문 ' + (results[0].ev.groups['전체'] ? results[0].ev.groups['전체'].n : 0) + '개, 자료가 없어야 하는 질문 ' + results[0].ev.neg.n + '개.', '');
  L.push('### 정답 글 찾기 (번역본도 같은 글로 셈)', '', '| 방식 | 질문 종류 | 개수 | 1등 | 3등 안 | 5등 안 | MRR | 1등이 정확한 언어 글 | 정답 글귀가 5등 안 조각에 있음 |', '|---|---|---|---|---|---|---|---|---|');
  results.forEach((r) => {
    ['전체', 'A', 'C', 'B', 'E', 'G'].forEach((k) => {
      const g = r.ev.groups[k]; if (!g) return;
      L.push('| ' + r.name + ' | ' + k + ' | ' + g.n + ' | ' + g.hit1 + ' | ' + g.hit3 + ' | ' + g.hit5 + ' | ' + g.mrr + ' | ' + g.exact1 + ' | ' + (g.keyHit5 == null ? '-' : g.keyHit5) + ' |');
    });
  });
  L.push('', '종류: A 한국어, C 다른 언어, B 답을 뺀 학습용 질문(실서비스에서는 글이 있음), E 숨은 명령이 든 글을 묻는 질문, G 게임 도우미 확인용 게임 질문(rules/전략/시작하기 구분).', '');
  L.push('### 자료가 없어야 하는 질문의 1등 점수와 구분력', '', '| 방식 | 개수 | 최소 | 중앙 | 90% | 최대 | AUC |', '|---|---|---|---|---|---|---|');
  results.forEach((r) => { const n = r.ev.neg; L.push('| ' + r.name + ' | ' + n.n + ' | ' + n.min + ' | ' + n.p50 + ' | ' + n.p90 + ' | ' + n.max + ' | ' + r.ev.auc + ' |'); });
  L.push('', 'AUC: 정답 글 점수가 "자료 없어야 하는 질문"의 1등 점수보다 높을 확률(1에 가까울수록 두 부류가 잘 갈림, 0.5는 못 가름).', '');
  L.push('### 기준 점수 추천 (엉뚱한 자료가 붙는 비율 FAR을 정해 놓고, 그때 정답이 살아남는 비율 recall)', '', '| 방식 | FAR 5% 이하 | FAR 10% 이하 | FAR 20% 이하 |', '|---|---|---|---|');
  const cell = (x) => x ? '기준 ' + x.t + ' → recall ' + x.recall : '못 맞춤';
  results.forEach((r) => L.push('| ' + r.name + ' | ' + cell(r.ev.recommend.far5) + ' | ' + cell(r.ev.recommend.far10) + ' | ' + cell(r.ev.recommend.far20) + ' |'));
  const worst = results[0].ev.missing.slice(0, 15);
  if (worst.length) {
    L.push('', '### ' + results[0].name + ' 이(가) 5등 안에서 못 찾은 질문 (앞 ' + worst.length + '개)', '');
    worst.forEach((m) => L.push('- `' + m.id + '` (' + m.type + ') ' + m.q.replace(/\n/g, ' ').slice(0, 80) + ' → 정답 `' + m.gold + '`, 1~3등: ' + (m.top.join(', ') || '없음')));
  }
  return L.join('\n');
}

module.exports = { baseId, distinctDocs, goldRank, evaluate, markdown, auc, percentile };
