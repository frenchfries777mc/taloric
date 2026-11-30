/* 내 순위 비교 (계산 쪽): "내 판당 킬 상위 몇 %야?" 같은 질문을 알아보고, 서버가 돌려준 인원·등수로 퍼센트와 카드를 만든다.
   게임과 지표 목록은 아래 GAMES·METRICS 표 한 곳에 있다(supabase/migrations/…_taloric_rank.sql 의 taloric__rank_vals 와 같은 목록이어야 한다: 시험이 맞는지 본다).
   숫자는 모두 코드가 만든다. 규칙: 비교 대상(나 포함)이 1명뿐이면 「아직 비교할 사람이 없어요」, 2명 이상이면 항상 정확한 퍼센트 하나. 상위 % = (나보다 높은 사람 수 + 1) ÷ 인원, 같은 값은 같은 등수. */
(function (root) {
  'use strict';
  // 사이트 게임. id 는 계정 기록(ff_played, ff_game_saves)에 쓰는 게임 이름이다.
  var GAMES = [
    { id: 'stickseum', name: 'Stickseum', alias: ['스틱세움', '스틱시움', 'stickseum', '스틱'] },
    { id: 'seumarena', name: 'SeumArena', alias: ['세움아레나', '스움아레나', 'seumarena', '세움 아레나'] },
    { id: 'tumblecrown', name: 'Tumble Crown', alias: ['텀블크라운', '텀블 크라운', 'tumblecrown'] },
    { id: 'vowkeep', name: 'Vowkeep', alias: ['보우킵', '바우킵', 'vowkeep'] },
    { id: 'gatecrash', name: 'Gatecrash', alias: ['게이트크래시', '게이트 크래시', 'gatecrash'] },
    { id: 'crownenvoy', name: 'Crown Envoy', alias: ['크라운엔보이', '크라운 엔보이', 'crownenvoy', '엔보이'] },
    { id: 'beaconfall', name: 'Beaconfall', alias: ['비콘폴', '비컨폴', 'beaconfall'] },
    { id: 'isleport', name: 'Isleport', alias: ['아일포트', 'isleport', '아일 포트'] },
    { id: 'dummyparty', name: 'Dummy Party', alias: ['더미파티', '더미 파티', 'dummyparty'] },
    { id: 'kitchendefense', name: 'Kitchen Defense', alias: ['키친디펜스', '키친 디펜스', 'kitchendefense'] }
  ];
  // 지표. word: 질문에서 찾는 말(정규식). games: 이 지표를 지원하는 게임과 서버 쪽 지표 이름 { 게임: 서버 지표 }.
  // modal: 모드마다 따로 비교(Stickseum 판 기록). fmt: 값 모양. cnt: 카드에 판 수를 같이 쓰는지.
  var METRICS = [
    { id: 'kills', label: '판당 킬', word: /(판당\s*킬|킬\s*수|킬|kill)/i, fmt: 'd1', games: { stickseum: 'kills_per_match' }, modal: true },
    { id: 'kd', label: '킬/데스', word: /(k\s*\/?\s*d|킬\s*\/?\s*데스|킬데|킬뎃|kda)/i, fmt: 'd2', games: { stickseum: 'kd' }, modal: true },
    { id: 'damage', label: '판당 피해', word: /(피해|딜량?|데미지|damage)/i, fmt: 'int', games: { stickseum: 'damage_per_match' }, modal: true },
    { id: 'winrate', label: '승률', word: /(승률|이긴\s*비율|이기는\s*비율)/, fmt: 'pct', games: { stickseum: 'winrate', seumarena: 'winrate', dummyparty: 'winrate' }, modal: { stickseum: true } },
    { id: 'rating', label: '랭크 점수', word: /(랭크전?|랭킹\s*점수|점수|티어|rp|레이팅|엘로)/i, fmt: 'int', games: { stickseum: 'ranked_rating', seumarena: 'rp' }, names: { stickseum: '랭크전 점수', seumarena: '랭크 점수' } },
    { id: 'peak', label: '최고 점수', word: /(최고\s*(점수|랭크|rp))/i, fmt: 'int', games: { seumarena: 'peak' } },
    { id: 'matches', label: '판 수', word: /(판\s*수|몇\s*판|경기\s*수|판을\s*많이|많이\s*한)/, fmt: 'int', games: { seumarena: 'games', dummyparty: 'matches' } },
    { id: 'wins', label: '승리 수', word: /(승리\s*수|이긴\s*판|이긴\s*횟수|승수|승리\s*횟수)/, fmt: 'int', games: { seumarena: 'wins', dummyparty: 'wins' } },
    { id: 'plays', label: '플레이 횟수', word: /(플레이\s*(횟수|수)|접속\s*횟수|얼마나\s*(많이\s*)?(했|해|플레이)|많이\s*플레이)/, fmt: 'int', games: '*' },
    { id: 'ach', label: '도전과제 달성 수', word: /(도전\s*과제|업적|도전과제)/, fmt: 'int', games: '*' },
    { id: 'honor', label: '명예', word: /(명예|honor|vc)/i, fmt: 'int', games: { tumblecrown: 'honor', vowkeep: 'honor' } },
    { id: 'clears', label: '클리어 수', word: /(클리어|깬\s*(장|스테이지|맵))/, fmt: 'int', games: { tumblecrown: 'clears', vowkeep: 'clears' } },
    { id: 'deep', label: '최고 깊이', word: /(깊이|심연|어디까지\s*갔)/, fmt: 'int', games: { vowkeep: 'deep' } },
    { id: 'best', label: '최고 기록', word: /(최고\s*기록|최고\s*웨이브|최고\s*라운드|베스트)/, fmt: 'int', games: { kitchendefense: 'best' } },
    { id: 'kdkills', label: '처치 수', word: /(처치|잡은\s*(적|몹))/, fmt: 'int', games: { kitchendefense: 'kills' } },
    { id: 'stars', label: '별 합계', word: /(별\s*(합계|개수|수|몇)|스타\s*(합계|수))/, fmt: 'int', games: { crownenvoy: 'stars' } },
    { id: 'earned', label: '번 돈 합계', word: /(번\s*돈|재산|수익|돈\s*(많이|얼마나))/, fmt: 'int', games: { isleport: 'earned' } }
  ];
  // 게임마다 지표를 말하지 않았을 때 보여 주는 기본 지표(서버 지표 이름). 공통의 plays 도 같이 보여 준다.
  var MAIN = { stickseum: ['ranked_rating', 'kills_per_match', 'kd', 'damage_per_match'], seumarena: ['rp'], dummyparty: ['winrate'], tumblecrown: ['honor'], vowkeep: ['honor'], crownenvoy: ['stars'], isleport: ['earned'], kitchendefense: ['best'] };
  // 지원하지 않는 지표(계정 저장이 압축돼 있어 서버가 모든 사람의 값을 못 읽음): 지어내지 않고 안내만 한다
  var UNSUPPORTED = /(레벨|level|lv\.?|마스터리|숙련|계급|퀘스트|미션|경험치|시즌\s*패스|패스\s*단계|exp)/i;
  var RE_CUE = /(상위|하위|몇\s*%|몇\s*퍼|퍼센트|몇\s*등|순위|등수|몇\s*위|랭킹\s*몇|잘\s*하는\s*편|못\s*하는\s*편|평균\s*(보다|이상|이하)|다른\s*(사람|유저|플레이어)들?\s*(보다|중|이랑|에\s*비해)|남들\s*(보다|중|에\s*비해))/;
  var RE_SELF = /(^|[\s,.!?])(내|나의|나는|나도|내가|제가|저의|저는|나|제)(?=\s|$)/;   // 「안내」「국내」 속의 내는 아님
  var RE_OTHER = /(친구|형|누나|언니|오빠|동생|걔|그\s*사람|남의|다른\s*사람의|상대)(의|가|는|은)?\s*[^?]{0,10}(순위|랭크|기록|등수|상위)/;

  function pctText(n) { return n + '%'; }
  function fmtNum(v, fmt) {
    var x = Number(v); if (!isFinite(x)) return '';
    if (fmt === 'd1') return (Math.round(x * 10) / 10).toFixed(1);
    if (fmt === 'd2') return (Math.round(x * 100) / 100).toFixed(2);
    if (fmt === 'pct') return Math.round(x) + '%';
    return String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function gameOf(id) { return GAMES.filter(function (g) { return g.id === id; })[0] || null; }
  function metricByServer(game, sm) { return METRICS.filter(function (m) { var s = serverMetric(m, game); return s === sm; })[0] || null; }
  function serverMetric(m, game) { if (!m) return null; if (m.games === '*') return m.id === 'plays' ? 'plays' : m.id === 'ach' ? 'ach' : null; return m.games[game] || null; }
  function isModal(m, game) { return !!(m && (m.modal === true || (m.modal && m.modal[game]))); }
  function nameOf(m, game) { return (m.names && m.names[game]) || m.label; }

  function findGames(q) {
    var s = String(q || '').toLowerCase().replace(/\s+/g, ''), out = [];
    GAMES.forEach(function (g) { for (var i = 0; i < g.alias.length; i++) { if (s.indexOf(g.alias[i].toLowerCase().replace(/\s+/g, '')) >= 0) { out.push(g.id); break; } } });
    return out;
  }
  function findMetrics(q) {
    var s = String(q || ''), out = [];
    METRICS.forEach(function (m) { if (m.word.test(s) && out.indexOf(m.id) < 0) out.push(m.id); });
    // 「최고 점수」「최고 기록」 같은 긴 말이 잡히면 짧은 말(점수·기록)은 뺀다
    if (out.indexOf('peak') >= 0) out = out.filter(function (x) { return x !== 'rating'; });
    if (out.indexOf('kdkills') >= 0) out = out.filter(function (x) { return x !== 'kills'; });
    if (out.indexOf('kd') >= 0) out = out.filter(function (x) { return x !== 'kills'; });
    return out;
  }

  // 질문이 순위 비교인지. 맞으면 { games, metrics, modes, unsupported } 를 돌려준다. 코치 질문과 겹치면 코치가 먼저 쓰도록 코치 쪽에서 부른다.
  function classify(q, modesOf) {
    q = String(q || '').trim();
    if (!q || q.length > 200) return null;
    if (RE_OTHER.test(q)) return null;
    if (!RE_CUE.test(q) || !RE_SELF.test(q)) return null;
    var games = findGames(q), metrics = findMetrics(q), unsup = UNSUPPORTED.test(q);
    if (unsup && !metrics.length) return { kind: 'rank', games: games, metrics: [], modes: [], unsupported: true };
    var modes = typeof modesOf === 'function' ? modesOf(q) : [];
    return { kind: 'rank', games: games, metrics: metrics, modes: modes, unsupported: false };
  }

  // 질문 -> 서버에 보낼 항목 [{ g, m, o? }] (최대 14개)
  function plan(c) {
    var items = [], seen = {};
    function add(g, sm, o) { var k = g + '|' + sm + '|' + (o || ''); if (seen[k] || items.length >= 14) return; seen[k] = 1; var it = { g: g, m: sm }; if (o) it.o = o; items.push(it); }
    var games = c.games.length ? c.games : GAMES.map(function (g) { return g.id; });
    var mode = c.modes && c.modes.length ? c.modes[0] : '';
    if (c.metrics.length) {
      c.metrics.forEach(function (mid) {
        var m = METRICS.filter(function (x) { return x.id === mid; })[0]; if (!m) return;
        games.forEach(function (g) { var sm = serverMetric(m, g); if (sm) add(g, sm, isModal(m, g) ? mode : ''); });
      });
      return items;
    }
    // 지표를 말하지 않았다: 말한 게임의 기본 지표(+ 플레이 횟수), 게임도 말하지 않았으면 게임마다 기본 지표
    games.forEach(function (g) {
      (MAIN[g] || []).forEach(function (sm) { var m = metricByServer(g, sm); add(g, sm, m && isModal(m, g) ? mode : ''); });
      add(g, 'plays', '');
    });
    return items;
  }

  // 서버 항목 하나 -> 순위. 비교 대상이 2명 미만이거나 내 값이 없으면 { ok:false, why }
  function rankOf(it) {
    if (!it || typeof it !== 'object') return { ok: false, why: 'none' };
    var n = Math.floor(Number(it.n)); if (!isFinite(n) || n < 0) n = 0;
    if (it.mine === null || it.mine === undefined || !isFinite(Number(it.mine))) return { ok: false, why: n > 0 ? 'few' : 'none' };
    var above = Math.max(0, Math.floor(Number(it.above) || 0));
    if (n < 2) return { ok: false, why: 'alone', n: n };
    above = Math.min(above, n - 1);
    return { ok: true, n: n, above: above, top: Math.max(1, Math.min(100, Math.round(100 * (above + 1) / n))), mine: Number(it.mine), cnt: it.cnt == null ? null : Number(it.cnt) };
  }

  function label(it) {
    var g = gameOf(it.g), m = metricByServer(it.g, it.m);
    var mn = m ? nameOf(m, it.g) : it.m;
    var mode = it.o && root.TaloricCoachCalc && root.TaloricCoachCalc.modeName ? root.TaloricCoachCalc.modeName(it.o) : (it.o || '');
    return (g ? g.name : it.g) + ' · ' + (mode ? mode + ' ' : '') + mn;
  }
  function valueText(it, r) {
    var m = metricByServer(it.g, it.m), s = fmtNum(r.mine, m ? m.fmt : 'int');
    if (r.cnt) s += ' (' + fmtNum(r.cnt, 'int') + '판)';
    return s;
  }

  var LINES = {
    none: '해당 기록이 아직 없어요. 한 판 하면 내 숫자로 답해요.',
    alone: '아직 비교할 사람이 없어요.',
    unsupported: '레벨·마스터리·퀘스트 순위는 아직 구할 수 없어요. 랭크 점수, 판당 킬, 킬/데스, 판당 피해, 승률, 플레이 횟수, 도전과제 수로는 물어볼 수 있어요.',
    few: '비교하려면 같은 모드를 10판 이상 한 기록이 필요해요.'
  };

  // 서버 응답 items -> { lead, card } . 카드 모양은 js/calc.js 카드와 같다.
  function answer(items) {
    items = Array.isArray(items) ? items : [];
    var rows = [], reasons = {};
    items.forEach(function (it) {
      var r = rankOf(it);
      if (r.ok) rows.push({ it: it, r: r }); else reasons[r.why] = 1;
    });
    if (!rows.length) {
      var why = reasons.alone ? 'alone' : reasons.few ? 'few' : 'none';
      return { lead: LINES[why], card: null };
    }
    // 같은 줄이 겹치지 않게, 위 순위(작은 %)부터
    rows.sort(function (a, b) { return a.r.top - b.r.top; });
    var lead;
    if (rows.length === 1) {
      var x = rows[0];
      lead = label(x.it) + ' ' + valueText(x.it, x.r) + '로 상위 ' + pctText(x.r.top) + '예요.';
    } else {
      var hi = rows[0], lo = rows[rows.length - 1];
      lead = '가장 높은 건 ' + label(hi.it) + '(상위 ' + pctText(hi.r.top) + ')이고, 가장 낮은 건 ' + label(lo.it) + '(상위 ' + pctText(lo.r.top) + ')예요.';
    }
    var steps = rows.slice(0, 12).map(function (x) {
      return { f: label(x.it), r: '상위 ' + pctText(x.r.top), note: '내 값 ' + valueText(x.it, x.r) + ' · ' + x.r.n + '명 기준' };
    });
    var card = { chip: '내 순위 비교', title: rows.length === 1 ? label(rows[0].it) : '내 순위', steps: steps, est: rows.length === 1 ? rows[0].r.n + '명 기준' : '지표마다 인원', source: { title: '내 기록 · 같은 기록이 있는 모든 사람의 집계(이름·값은 안 나가요)' } };
    return { lead: lead, card: card };
  }

  var api = { GAMES: GAMES, METRICS: METRICS, MAIN: MAIN, LINES: LINES, classify: classify, plan: plan, rankOf: rankOf, answer: answer, fmtNum: fmtNum, serverMetric: serverMetric, label: label };
  root.TaloricRankCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
