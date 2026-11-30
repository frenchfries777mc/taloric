'use strict';
// 실행: node test/rank-calc.test.js   (내 순위 비교: 질문 판별, 항목 만들기, 퍼센트 규칙(2명부터), 카드, SQL 지표 목록과 같은지)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CC = require('../js/coach-calc.js');
const R = require('../js/rank-calc.js');
let n = 0;
function t(name, fn) { fn(); n++; console.log('ok', name); }
const cls = (q) => R.classify(q, CC.findModes);

t('질문 판별: 내 순위 질문만, 남의 순위·공개 랭킹·평범한 질문은 아님', () => {
  assert.ok(cls('내 판당 킬 상위 몇 %야?'));
  assert.ok(cls('내 순위 알려줘'));
  assert.ok(cls('내 승률 상위 몇 %야?'));
  assert.ok(cls('팀전에서 내 킬 상위 몇%'));
  assert.strictEqual(cls('스틱세움 랭킹 알려줘'), null);
  assert.strictEqual(cls('친구 순위 알려줘'), null);
  assert.strictEqual(cls('스틱세움이 뭐야?'), null);
  assert.strictEqual(cls('실버까지 몇 판 남았어?'), null);
  assert.strictEqual(cls('국내 순위 알려줘'), null);
  assert.strictEqual(cls('안내 상위 몇 %'), null);
  assert.ok(cls('나 상위 몇 %야?'));
  assert.strictEqual(cls(''), null);
});
t('지표를 말로 고른다: 킬/KD/피해/승률/점수, 게임·모드 말하기', () => {
  assert.deepStrictEqual(cls('내 판당 킬 상위 몇 %야?').metrics, ['kills']);
  assert.deepStrictEqual(cls('내 K/D 상위 몇 %야?').metrics, ['kd']);
  assert.deepStrictEqual(cls('내 피해량 몇 등이야?').metrics, ['damage']);
  assert.deepStrictEqual(cls('내 텀블크라운 명예 상위 몇 %').games, ['tumblecrown']);
  assert.deepStrictEqual(cls('팀전에서 내 킬 상위 몇%').modes, ['team']);
  assert.deepStrictEqual(cls('내 세움아레나 최고 점수 몇 등이야').metrics, ['peak']);
});
t('레벨·마스터리·퀘스트는 아직 못 구한다고 안내(지어내지 않음)', () => {
  const c = cls('내 레벨 상위 몇 %야?');
  assert.ok(c.unsupported && !c.metrics.length);
  assert.ok(R.LINES.unsupported.includes('아직 구할 수 없어요'));
  assert.ok(cls('내 마스터리 몇 등이야?').unsupported);
  assert.ok(!cls('내 킬이랑 레벨 상위 몇 %').unsupported);   // 지원하는 지표가 같이 있으면 그 지표로
});
t('항목 만들기: 승률은 승률이 있는 게임 모두, 지표 없는 질문은 게임마다 기본 지표, 최대 14개, 모드는 판 기록 지표만', () => {
  assert.deepStrictEqual(R.plan(cls('내 승률 상위 몇 %야?')).map((x) => x.g + ':' + x.m), ['stickseum:winrate', 'seumarena:winrate', 'dummyparty:winrate']);
  assert.deepStrictEqual(R.plan(cls('팀전에서 내 킬 상위 몇%')), [{ g: 'stickseum', m: 'kills_per_match', o: 'team' }]);
  assert.deepStrictEqual(R.plan(cls('내 텀블크라운 명예 상위 몇 %')), [{ g: 'tumblecrown', m: 'honor' }]);
  const all = R.plan(cls('내 순위 알려줘'));
  assert.ok(all.length <= 14 && all.some((x) => x.g === 'stickseum' && x.m === 'ranked_rating') && all.some((x) => x.m === 'plays'));
  const s = R.plan(cls('내 스틱세움 순위 알려줘'));
  assert.deepStrictEqual(s.map((x) => x.m), ['ranked_rating', 'kills_per_match', 'kd', 'damage_per_match', 'plays']);
  assert.ok(R.plan({ games: [], metrics: ['plays'], modes: [] }).length === R.GAMES.length);
});
t('퍼센트 규칙: 1명이면 비교 대상 없음, 2명부터 정확한 퍼센트(상위 = (높은 사람+1)/인원)', () => {
  assert.strictEqual(R.rankOf({ n: 1, above: 0, ties: 1, mine: 5 }).ok, false);
  assert.strictEqual(R.rankOf({ n: 1, above: 0, ties: 1, mine: 5 }).why, 'alone');
  assert.strictEqual(R.rankOf({ n: 3, above: 0, ties: 1, mine: 5 }).top, 33);
  assert.strictEqual(R.rankOf({ n: 3, above: 1, ties: 1, mine: 5 }).top, 67);
  assert.strictEqual(R.rankOf({ n: 2, above: 1, ties: 1, mine: 5 }).top, 100);
  assert.strictEqual(R.rankOf({ n: 2, above: 0, ties: 2, mine: 5 }).top, 50);   // 둘 다 같은 값이면 둘 다 1등
  assert.strictEqual(R.rankOf({ n: 138, above: 47, ties: 3, mine: 2.4 }).top, 35);
  assert.strictEqual(R.rankOf({ n: 214, above: 0, ties: 1, mine: 9 }).top, 0 + Math.max(1, Math.round(100 / 214)));
  assert.strictEqual(R.rankOf({ n: 5, mine: null }).why, 'few');
  assert.strictEqual(R.rankOf({ n: 0, mine: null }).why, 'none');
  assert.strictEqual(R.rankOf({ n: 3, above: 99, ties: 1, mine: 1 }).top, 100);   // 값이 어긋나도 100을 넘지 않음
  assert.strictEqual(R.rankOf(null).ok, false);
});
t('답: 한 항목이면 한 문장, 여러 항목이면 높은 순서, 범위·단계 표시 없음, 인원은 「N명 기준」', () => {
  const one = R.answer([{ g: 'stickseum', m: 'kills_per_match', o: 'team', n: 138, above: 47, ties: 3, mine: 2.4048, cnt: 42 }]);
  assert.ok(/Stickseum/.test(one.lead) && /상위 35%/.test(one.lead) && /2\.4/.test(one.lead), one.lead);
  assert.ok(!/범위|~|등\b/.test(one.lead.replace('판당', '')), one.lead);
  assert.strictEqual(one.card.est, '138명 기준');
  assert.ok(one.card.steps[0].note.includes('138명 기준') && one.card.steps[0].note.includes('42판'));
  const many = R.answer([
    { g: 'stickseum', m: 'kd', o: 'team', n: 3, above: 1, ties: 1, mine: 1.4, cnt: 42 },
    { g: 'stickseum', m: 'plays', n: 24, above: 2, ties: 1, mine: 120 },
    { g: 'seumarena', m: 'rp', n: 1, above: 0, ties: 1, mine: 300 }]);
  assert.ok(/가장 높은 건 Stickseum · 플레이 횟수\(상위 13%\)/.test(many.lead), many.lead);
  assert.strictEqual(many.card.steps.length, 2);   // 혼자뿐인 항목은 줄에서 빠진다
  assert.strictEqual(many.card.est, '지표마다 인원');
});
t('답: 혼자뿐이면 「아직 비교할 사람이 없어요」, 기록 없으면 한 줄, 카드 없음', () => {
  assert.strictEqual(R.answer([{ g: 'stickseum', m: 'plays', n: 1, above: 0, ties: 1, mine: 3 }]).lead, '아직 비교할 사람이 없어요.');
  assert.strictEqual(R.answer([{ g: 'stickseum', m: 'plays', n: 0, mine: null }]).lead, R.LINES.none);
  assert.strictEqual(R.answer([{ g: 'stickseum', m: 'kd', o: 'team', n: 4, mine: null }]).lead, R.LINES.few);
  assert.strictEqual(R.answer([]).card, null);
});
t('카드는 js/calc.js 카드 한도 안(칩 30자, 줄 12개, 글자 길이)', () => {
  const items = R.plan(cls('내 순위 알려줘')).map((x) => ({ g: x.g, m: x.m, o: x.o, n: 10, above: 3, ties: 1, mine: 12.3456, cnt: 20 }));
  const a = R.answer(items);
  assert.ok(a.card.chip.length <= 30 && a.card.title.length <= 100 && a.card.steps.length <= 12 && a.card.est.length <= 12);
  a.card.steps.forEach((s) => assert.ok(s.f.length <= 200 && s.r.length <= 60 && s.note.length <= 240));
  assert.ok(a.card.source.title.length <= 120);
});
t('지표 표가 SQL(31)의 지표 목록과 같다: 표의 (게임, 지표)가 SQL 에 모두 있다', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261130500000_taloric_rank.sql'), 'utf8');
  const body = sql.slice(sql.indexOf('create or replace function public.taloric__rank_vals'), sql.indexOf('create or replace function public.taloric__rank_one'));
  R.METRICS.forEach((m) => {
    if (m.games === '*') { assert.ok(body.includes("p_metric = '" + m.id + "'"), m.id); return; }
    Object.keys(m.games).forEach((g) => { assert.ok(body.includes("p_game = '" + g + "'"), g); assert.ok(body.includes("'" + m.games[g] + "'"), g + ':' + m.games[g]); });
  });
  assert.ok(!/\bdelete\b/i.test(sql.replace(/--.*$/gm, '')), 'DELETE 문 없음');
});
console.log('모두 통과', n);
