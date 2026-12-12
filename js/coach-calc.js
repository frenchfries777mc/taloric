/* 내 기록 코치 계산 모듈 (Stickseum). 화면·네트워크와 무관한 순수 계산이라 Node 시험에서도 그대로 돈다.
   게임 코드(Stickseum-game.html 빌드 885, 규칙 1.1)의 식을 그대로 옮겼다. 숫자는 전부 여기서 코드로 구하고 AI 는 숫자를 만들지 않는다.
   입력은 본인 기록뿐이다: 랭크전 한 줄, 기기 통계 요약, 계정 저장(마스터리·퀘스트·시즌). 못 읽은 값은 null 로 두고, 모르는 것은 모른다고 한다. */
(function (root) {
  'use strict';

  var RULES = {
    ver: '1.1', build: 885, seasonKey: '1.1-r', rankScale: 2,
    ranked: { start: 1000, k: 32, pairCap: 3, tiers: [
      { min: 0, name: '브론즈' }, { min: 950, name: '실버' }, { min: 1050, name: '골드' }, { min: 1150, name: '플래티넘' },
      { min: 1250, name: '다이아' }, { min: 1400, name: '마스터' }, { min: 1550, name: '그랜드 마스터' }] },
    pts: { kill: 3, assist: 1, win: 3, match: 1, defendWave: 5, defendDone: 3, gain: 1.5 },
    streak: [[10, 5], [7, 4], [5, 3], [3, 2], [1, 1]],
    mode: { hyperbr: 3.25, tournament: 3, gold: 1.75, duo: 1.5, raid: 1.5, br: 1.5, dashbr: 1.25, duel: 1.25, vault: 1.25, ctf: 1.25, conquest: 1, turf: 1, team: 1, rush: 0.75, dd: 0.75, koth: 0.75, ffa: 0.75, crownhold: 0.75, bounty: 0.75, vip: 0.75, redlight: 0.5, freeze: 0.5, lowg: 0.5 },
    noPts: { none: 1, hotpotato: 1, survival: 1, parkour: 1, xkit: 1, usermap: 0 },
    mission: { gold: 50, souls: 5, sxp: 120 },
    season: { tiers: 61, early: 300, lateFrom: 30, late: 450, match: 20, win: 20, kill: 5, killCap: 15 },
    names: {
      plague: '역병 의사', detective: '탐정', edward: '에드워드', medium: '영매사', cleon: '크레온 1세', pel: '펠', tionis: '티오니스', harald: '하랄드', tell: '빌헬름 텔',
      dragonslayer: '용살자', puppeteer: '인형술사', pizarro: '피사로', kan: '칸', horemheb: '호렘헵', lightsaber: '자다이', pistol: '제임스', smg: '특수요원', bow: '로빈 후드', sword: '기사', bat: '야구선수', boomerang: '사냥꾼',
      shuriken: '닌자', shotgun: '보안관', rifle: '군인', gloves: '복서', grenade: '폭발광', bazooka: '중화기병', dagger: '암살자', magiccard: '마술사', dracula: '드라큘라', gambler: '도박사', wizard: '마법사',
      flamethrower: '학살자', portalgun: '차원여행자', vacuum: '청소부', pirate: '해적', shade: '네온', kadas: '카다스', samurai: '사무라이', kurus: '쿠루스' },
    modeNames: {
      ffa: '데스매치', br: '배틀로얄', dashbr: '무한 대쉬 배틀로얄', duo: '배틀로얄 듀오', team: '팀전', duel: '듀얼', conquest: '점령전', ctf: '깃발 뺏기', gold: '황금 쟁탈', raid: '보스 레이드', defend: '제국 수호전',
      tournament: '토너먼트', vip: '왕 지키기', dd: '데스매치 더블', vault: '금고 약탈', koth: '언덕의 왕', relay: '무기 릴레이', freeze: '얼음땡', rush: '보물 약탈', roulette: '무기 룰렛', turf: '색칠 전쟁',
      bounty: '현상금 사냥', redlight: '무궁화 꽃이 피었습니다', crownhold: '왕관 잡기', hyperbr: '하이퍼 배틀로얄', lowg: '저중력 난투' },
    // 미션이 세는 계열(총/근접). 다른 계열은 미션 킬에 안 들어간다.
    gun: ['pistol', 'smg', 'bow', 'puppeteer', 'kan', 'shuriken', 'rifle', 'gambler', 'detective', 'edward', 'tell', 'kadas'],
    melee: ['sword', 'bat', 'dagger', 'samurai', 'harald', 'pizarro', 'horemheb', 'lightsaber', 'gloves', 'dragonslayer', 'plague', 'shade']
  };

  // ---------- 작은 도구 ----------
  function num(x, d) { x = Number(x); return isFinite(x) ? x : (d == null ? 0 : d); }
  function int(x) { return Math.max(0, Math.floor(num(x))); }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function sum(a) { var s = 0; a.forEach(function (x) { s += x; }); return s; }
  function pct(x) { return Math.round(x * 100) + '%'; }

  // 95% 윌슨 구간(승률 범위). 4/6 → 30~90, 1/4 → 5~70
  function wilson(w, n) {
    if (!(n > 0)) return { lo: 0, hi: 1, p: 0 };
    var z = 1.96, p = w / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return { lo: Math.max(0, (c - m) / d), hi: Math.min(1, (c + m) / d), p: p };
  }

  // ---------- 랭크전 (엘로) ----------
  function eloDelta(winner, loser) { return Math.max(1, Math.round(RULES.ranked.k * (1 - 1 / (1 + Math.pow(10, (loser - winner) / 400))))); }
  function rankedTier(r) { var t = RULES.ranked.tiers[0]; RULES.ranked.tiers.forEach(function (x) { if (r >= x.min) t = x; }); return t; }
  function rankedNext(r) { var ts = RULES.ranked.tiers; for (var i = 0; i < ts.length; i++) if (ts[i].min > r) return ts[i]; return null; }
  function rankedFind(name) { return RULES.ranked.tiers.filter(function (t) { return t.name === name; })[0] || null; }
  // 상대 점수가 내 점수보다 off 만큼 높다고 가정하고 계속 이길 때, 목표 점수까지 필요한 승수(상한 200)
  function winsToReach(rating, target, off) {
    var r = rating, n = 0;
    while (r < target && n < 200) { r += eloDelta(r, r + off); n++; }
    return n;
  }
  // 아래로 내려가기까지 연패 수(비슷한/높은 상대에게 질 때). 지는 쪽은 0 아래로 안 내려간다.
  function lossesToDrop(rating, floor, off) {
    var r = rating, n = 0;
    while (r >= floor && n < 200) { r -= eloDelta(r + off, r); n++; if (r <= 0) break; }
    return n;
  }
  function kstMonthKey(now) { return new Date((now || new Date()).getTime() + 9 * 3600e3).toISOString().slice(0, 7); }
  function kstDaysLeft(now) {
    var k = new Date((now || new Date()).getTime() + 9 * 3600e3), y = k.getUTCFullYear(), m = k.getUTCMonth();
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return last - k.getUTCDate() + 1;
  }

  // ---------- 캐릭터 계급(마스터리 점수) ----------
  var CHAR_BASE = [[0, '입문'], [90, '브론즈'], [260, '실버'], [530, '골드'], [880, '플래티넘'], [1750, '다이아'], [3050, '크리스탈'], [4800, '아메시스트'], [7000, '마스터'], [9000, '그랜드 마스터']];
  var CHAR_RANKS = (function () {
    var out = [];
    CHAR_BASE.forEach(function (r, i) {
      out.push({ min: r[0], name: r[1] });
      var nx = CHAR_BASE[i + 1];
      if (nx && i > 0) for (var k = 1; k <= 2; k++) out.push({ min: Math.round((r[0] + (nx[0] - r[0]) * k / 3) / 10) * 10, name: r[1] + (k === 1 ? ' II' : ' III') });
    });
    var gi = -1; out.forEach(function (r, i) { if (r.name === '그랜드 마스터') gi = i; });
    var g = out[gi], roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'], rep = roman.map(function (n, k) { return { min: g.min + k * 1000, name: '그랜드 마스터 ' + n }; });
    out.splice.apply(out, [gi, 1].concat(rep));
    return out;
  })();
  function charRank(p) { var t = CHAR_RANKS[0]; CHAR_RANKS.forEach(function (x) { if (p >= x.min) t = x; }); return t; }
  function charRankNext(p) { for (var i = 0; i < CHAR_RANKS.length; i++) if (CHAR_RANKS[i].min > p) return CHAR_RANKS[i]; return null; }
  // 이름으로 찾기: '실버' 는 실버(I)이고 'II'/'III' 는 같은 계급의 중간 단계
  function charRankFind(name) { var n = String(name || '').trim(); return CHAR_RANKS.filter(function (r) { return r.name === n; })[0] || null; }

  function streakBonus(n) { var t = RULES.streak; for (var i = 0; i < t.length; i++) if (n >= t[i][0]) return t[i][1]; return 0; }
  function modeMult(m) { var v = RULES.mode[m]; return (v === undefined ? 1 : v) * RULES.pts.gain; }
  // 한 판에서 오르는 마스터리 점수(연승 보너스는 streak 로 따로 준다). 점수가 없는 모드는 null.
  function matchPoints(x) {
    var m = x.mode;
    if (RULES.noPts[m] === 1 || m === 'defend' || m === 'relay' || m === 'roulette') return null;
    var k = int(x.k), a = m === 'duel' ? 0 : int(x.a), won = !!x.win;
    var raw = k * RULES.pts.kill + a * RULES.pts.assist + (won ? RULES.pts.win : 0) + RULES.pts.match;
    return Math.ceil(raw * modeMult(m) - 1e-9) + (won ? Math.ceil(streakBonus(int(x.streak)) - 1e-9) : 0);
  }
  // 모드 배율을 뺀 점수(모드가 섞여도 같은 눈금으로 비교)
  function basePoints(x) {
    var k = int(x.k), a = x.mode === 'duel' ? 0 : int(x.a);
    return k * RULES.pts.kill + a * RULES.pts.assist + (x.win ? RULES.pts.win : 0) + RULES.pts.match;
  }
  // 필요한 점수를 한 판 점수 per 로 채우는 판 수
  function matchesFor(need, per) { return per > 0 ? Math.ceil(need / per - 1e-9) : null; }

  // ---------- 시즌 패스 ----------
  function seasonXpForTier(n) { var s = RULES.season; n = Math.max(0, Math.min(s.tiers, n)); return n <= s.lateFrom ? n * s.early : s.lateFrom * s.early + (n - s.lateFrom) * s.late; }
  function seasonTier(xp) { var t = 0; while (t < RULES.season.tiers && xp >= seasonXpForTier(t + 1)) t++; return t; }
  function seasonMatchXp(k, win) { var s = RULES.season; return s.match + (win ? s.win : 0) + Math.min(int(k), s.killCap) * s.kill; }

  // ---------- 질문 알아보기 ----------
  var CHAR_ALIAS = (function () {
    var a = []; Object.keys(RULES.names).forEach(function (id) { a.push([RULES.names[id], id]); });
    [['총잡이', 'pistol'], ['샷건', 'shotgun'], ['보안관', 'shotgun'], ['로빈후드', 'bow'], ['빌헬름텔', 'tell'], ['빌헬름 텔', 'tell'], ['스파이', 'smg']].forEach(function (x) { a.push(x); });
    return a.sort(function (x, y) { return y[0].length - x[0].length; });
  })();
  var MODE_ALIAS = (function () {
    var a = []; Object.keys(RULES.modeNames).forEach(function (id) { a.push([RULES.modeNames[id], id]); });
    return a.sort(function (x, y) { return y[0].length - x[0].length; });
  })();
  function findAll(q, list) {
    var s = String(q || '').replace(/\s+/g, ''), out = [], used = s;
    list.forEach(function (p) {
      var key = p[0].replace(/\s+/g, ''), i = used.indexOf(key);
      if (i >= 0 && out.indexOf(p[1]) < 0) { out.push([i, p[1]]); used = used.slice(0, i) + new Array(key.length + 1).join('·') + used.slice(i + key.length); }
    });
    return out.sort(function (x, y) { return x[0] - y[0]; }).map(function (x) { return x[1]; });
  }

  var OTHER_GAME = /(롤|리그\s*오브\s*레전드|\blol\b|발로란트|오버워치|배그|배틀그라운드|메이플|로스트\s*아크|스타크래프트|던파|피파|fifa|포켓몬|마인크래프트)/i;
  var TIERWORD = '(브론즈|실버|골드|플래티넘|플레티넘|다이아|다이아몬드|크리스탈|아메시스트|마스터|그랜드\\s*마스터)';
  var RE_TIER = new RegExp(TIERWORD + '[^?]{0,12}(까지|되려면|가려면|올리려면|올라가려면|승급|승격|달성|찍으려면|가기|되기)|(랭크전?|마스터리|숙련|계급|티어)[^?]{0,16}(몇\\s*판|얼마나|남았|올리|올려|언제|까지)|몇\\s*판[^?]{0,10}' + TIERWORD);
  var RE_WEEKLY = /(이번\s*주|주간|위클리|일주일)[^?]{0,10}(퀘스트|미션)|(퀘스트|미션)[^?]{0,16}(다\s*깨|전부|모두|다\s*하|다\s*끝|클리어|완료|깨면|하면)|(퀘스트|미션)[^?]{0,8}(몇\s*판|보상|남았)/;
  var RE_COMPARE = /(이득|더\s*좋|더\s*나|나은|유리|추천|뭐가\s*(?:더\s*)?(?:좋|나|세)|어느\s*(?:쪽|게)|비교|누가|뭘\s*(?:써|쓰|하))/;

  // 코치 질문인가. 애매하면 null(평소 답으로 간다).
  function classify(q) {
    q = String(q || '').trim();
    if (!q || q.length > 200) return null;
    if (OTHER_GAME.test(q)) return null;   // 다른 게임 얘기면 코치가 아니다
    var chars = findAll(q, CHAR_ALIAS), modes = findAll(q, MODE_ALIAS);
    if (RE_WEEKLY.test(q)) return { kind: 'weekly', chars: chars, modes: modes };
    var mt = RE_TIER.exec(q);
    if (mt) {
      var tw = new RegExp(TIERWORD).exec(q), t = tw ? tw[1].replace(/\s+/g, '').replace('플레티넘', '플래티넘').replace('다이아몬드', '다이아').replace('그랜드마스터', '그랜드 마스터') : null;
      return { kind: 'tier', target: t, chars: chars, modes: modes };
    }
    if (RE_COMPARE.test(q) && (chars.length >= 2 || (chars.length >= 1 && modes.length >= 1) || modes.length >= 2) && /(이랑|랑|와|과|하고|중에|중|vs|VS|대|아니면|또는|,)/.test(q)) return { kind: 'compare', chars: chars, modes: modes };
    return null;
  }

  // ---------- 입력 정리 ----------
  // 서버가 준 통계 행: [{mode,w,m,wn,k,d,a,dm}], 최근 판: [{mode,w,win,k,d,a,ts}]
  function cleanStats(s) {
    var out = { rows: [], recent: [] };
    if (!s || typeof s !== 'object') return out;
    (Array.isArray(s.rows) ? s.rows.slice(0, 400) : []).forEach(function (r) {
      if (!r || !/^[A-Za-z0-9_-]{1,24}$/.test(String(r.w || '')) || !/^[A-Za-z0-9_-]{1,24}$/.test(String(r.mode || ''))) return;
      var m = int(r.m); if (!m) return;
      out.rows.push({ mode: r.mode, w: r.w, m: m, wn: Math.min(m, int(r.wn)), k: int(r.k), d: int(r.d), a: int(r.a), dm: int(r.dm) });
    });
    (Array.isArray(s.recent) ? s.recent.slice(0, 20) : []).forEach(function (r) {
      if (!r || !/^[A-Za-z0-9_-]{1,24}$/.test(String(r.w || '')) || !/^[A-Za-z0-9_-]{1,24}$/.test(String(r.mode || ''))) return;
      out.recent.push({ mode: r.mode, w: r.w, win: r.win ? 1 : 0, k: int(r.k), d: int(r.d), a: int(r.a), dm: int(r.dm), ts: num(r.ts, 0) });
    });
    return out;
  }
  function cleanSave(s) {
    if (!s || typeof s !== 'object') return null;
    var o = { rk: int(s.rk), streak: int(s.winStreak), at: num(s.at, 0), charPts: {}, modeMatches: {}, missions: null, season: null };
    if (s.charPts && typeof s.charPts === 'object') Object.keys(s.charPts).slice(0, 80).forEach(function (k) { if (/^[A-Za-z0-9_-]{1,24}$/.test(k)) o.charPts[k] = int(s.charPts[k]); });
    if (s.modeMatches && typeof s.modeMatches === 'object') Object.keys(s.modeMatches).slice(0, 80).forEach(function (k) { if (/^[A-Za-z0-9_-]{1,24}$/.test(k)) o.modeMatches[k] = int(s.modeMatches[k]); });
    var ms = s.missions;
    if (ms && typeof ms === 'object' && Array.isArray(ms.weekly) && /^\d{4}-\d{2}-\d{2}$/.test(String(ms.wk || ''))) {
      o.missions = { wk: ms.wk, weekly: [] };
      ms.weekly.slice(0, 5).forEach(function (m) {
        if (!m || typeof m !== 'object' || !/^[a-z]{1,12}$/.test(String(m.t || ''))) return;
        o.missions.weekly.push({ t: m.t, k: /^[a-z]{1,12}$/.test(String(m.k || '')) ? m.k : '', m: /^[A-Za-z0-9_-]{1,24}$/.test(String(m.m || '')) ? m.m : '', n: int(m.n), p: int(m.p), c: m.c ? 1 : 0 });
      });
    }
    if (s.season && typeof s.season === 'object' && /^\d+\.\d+-r$/.test(String(s.season.key || ''))) o.season = { key: s.season.key, xp: int(s.season.xp) };
    return o;
  }

  // ---------- 확신 표시 ----------
  var CONF = [{ id: 'high', mark: '◕', text: '높음' }, { id: 'mid', mark: '◑', text: '보통' }, { id: 'low', mark: '◔', text: '낮음' }];
  function conf(level) { var c = CONF.filter(function (x) { return x.id === level; })[0] || CONF[2]; return c.mark + ' ' + c.text; }
  function lower(a, b) { var o = ['high', 'mid', 'low']; return o[Math.max(o.indexOf(a), o.indexOf(b))]; }
  function sampleConf(n, sameMode) { return n >= 10 && sameMode ? 'high' : n >= 5 ? 'mid' : 'low'; }

  function cname(id) { return RULES.names[id] || id; }
  function mname(id) { return RULES.modeNames[id] || id; }
  function srcTitle(parts) { return parts.join(' · ') + ' · 규칙 ' + RULES.ver + ' (' + RULES.build + ')'; }

  // 가장 많이 한 캐릭터(통계 기준, 같으면 마스터리 점수가 높은 쪽)
  function mainChar(st, sv) {
    var tot = {};
    st.rows.forEach(function (r) { if (r.w !== 'none') tot[r.w] = (tot[r.w] || 0) + r.m; });
    var ids = Object.keys(tot);
    if (!ids.length && sv) ids = Object.keys(sv.charPts);
    ids.sort(function (a, b) { return (tot[b] || 0) - (tot[a] || 0) || (sv && sv.charPts[b] || 0) - (sv && sv.charPts[a] || 0); });
    return ids[0] || null;
  }

  // ---------- 질문 1: 계급까지 몇 판 ----------
  function tierAnswer(c, inp) {
    var now = inp.now || new Date(), steps = [], rows = [], level = 'high', used = [], assumed = false;
    var lead = [];
    // (a) 랭크전
    var rk = inp.ranked, rating = rk && isFinite(rk.rating) ? rk.rating : null, rankedNote = '';
    if (inp.ranked !== undefined) {
      if (rating == null) { rating = RULES.ranked.start; rankedNote = '이번 달 랭크전 기록이 없어서 시작 점수 1,000으로 계산했어요'; level = lower(level, 'low'); }
      used.push('내 랭크전');
      var cur = rankedTier(rating), target = c.target ? rankedFind(c.target) : rankedNext(rating);
      if (c.target && !target) target = null;
      if (target && target.min > rating) {
        var wEq = winsToReach(rating, target.min, 0), wHi = winsToReach(rating, target.min, 100), wLo = winsToReach(rating, target.min, -100);
        var dEq = eloDelta(rating, rating), dHi = eloDelta(rating, rating + 100), dLo = eloDelta(rating, rating - 100);
        steps.push({ f: '랭크전 ' + fmt(rating) + '점 → ' + target.name + ' ' + fmt(target.min) + '점', r: '+' + fmt(target.min - rating) + '점', note: rankedNote || ('지금 ' + cur.name + ' · 한 판은 3판 2선승 세트 · 같은 상대와는 24시간에 ' + RULES.ranked.pairCap + '번까지만 점수가 바뀌어요') });
        steps.push({ f: '이기는 상대 점수에 따라 필요한 승수', r: '최소 ' + wHi + '승 · 평균 ' + wEq + '승 · 최대 ' + wLo + '승', note: '최소=나보다 100 높은 상대(+' + dHi + '), 평균=비슷한 상대(+' + dEq + '), 최대=100 낮은 상대(+' + dLo + ') 에게 계속 이길 때' });
        rows.push({ c: ['랭크전 ' + target.name, '+' + dHi + ' / +' + dEq + ' / +' + dLo, wHi + ' · ' + wEq + ' · ' + wLo + '승'], use: 1 });
        var dl = kstDaysLeft(now);
        steps.push({ f: '이번 시즌은 한국 시간 월말까지 ' + dl + '일 남았어요', r: dl + '일', note: '다음 달이 되면 1,000점에서 새로 시작해요' });
        lead.push('랭크전은 ' + target.name + '까지 ' + fmt(target.min - rating) + '점 남아서 비슷한 상대 기준 ' + wEq + '승(범위 ' + wHi + '~' + wLo + '승)이에요');
      } else if (target) {
        lead.push('랭크전은 이미 ' + cur.name + ' 이상이에요 (' + fmt(rating) + '점)');
        steps.push({ f: '랭크전 ' + fmt(rating) + '점 (' + cur.name + ')', r: '이미 달성', note: rankedNote || '' });
      } else {
        lead.push('랭크전은 더 위 계급이 없어요');
        steps.push({ f: '랭크전 ' + fmt(rating) + '점 (' + cur.name + ')', r: '최고 계급' });
      }
    }
    // (b) 캐릭터 계급
    var sv = inp.save, st = inp.stats || { rows: [], recent: [] };
    var cid = c.chars && c.chars[0] || mainChar(st, sv);
    if (sv && cid) {
      if (sv.rk && sv.rk !== RULES.rankScale) {
        steps.push({ f: '저장된 점수 체계(' + sv.rk + ')가 지금 규칙(' + RULES.rankScale + ')과 달라서 캐릭터 계급은 계산하지 않았어요', r: '모름', warn: 1 });
        level = lower(level, 'low');
      } else {
        used.push('내 마스터리 저장');
        var pts = sv.charPts[cid] || 0, curR = charRank(pts), tgt = c.target ? charRankFind(c.target) : charRankNext(pts);
        // 캐릭터 계급 목표는 이름으로 못 정하면(예: '마스터') 같은 이름의 첫 단계
        if (c.target && !tgt) tgt = null;
        if (tgt && tgt.min > pts) {
          var need = tgt.min - pts;
          var samples = st.recent.filter(function (r) { return r.w === cid; }), fallback = false;
          if (samples.length < 3) { samples = st.recent.filter(function (r) { return r.w !== 'none'; }); fallback = true; }
          var per = samples.map(function (r) { return matchPoints({ mode: r.mode, k: r.k, a: r.a, win: r.win }); }).filter(function (v) { return v != null; });
          var assume = false;
          if (per.length < 3) { per = [matchPoints({ mode: 'team', k: 3, a: 1, win: 1 })]; assume = true; }
          var best = Math.max.apply(null, per), worst = Math.min.apply(null, per), avg = sum(per) / per.length;
          var wins = samples.filter(function (r) { return r.win; }), losses = samples.filter(function (r) { return !r.win; });
          var avgOf = function (list) { var v = list.map(function (r) { return matchPoints({ mode: r.mode, k: r.k, a: r.a, win: r.win }); }).filter(function (x) { return x != null; }); return v.length ? sum(v) / v.length : null; };
          var aw = avgOf(wins), al = avgOf(losses);
          var mm = samples.length ? samples[0].mode : 'team', lowest = modeMult(mm), theory = Math.ceil(RULES.pts.match * lowest - 1e-9);
          var nBest = matchesFor(need, best), nAvg = matchesFor(need, avg), nWorst = matchesFor(need, worst);
          steps.push({ f: cname(cid) + ' 마스터리 ' + fmt(pts) + '점 (' + curR.name + ') → ' + tgt.name + ' ' + fmt(tgt.min) + '점', r: '+' + fmt(need) + '점', note: assume ? '최근 판 기록이 3판 미만이라 보통 한 판(3킬 1어시 승, 팀전)으로 가정했어요' : (fallback ? '이 캐릭터 기록이 3판 미만이라 최근 판 전체로 계산했어요' : '최근 ' + per.length + '판의 내 기록으로 계산했어요') });
          steps.push({ f: '한 판 점수가 이만큼일 때 필요한 판 수', r: '최소 ' + nBest + '판 · 평균 ' + nAvg + '판 · 최대 ' + nWorst + '판', note: '최소=내 최고 판(' + best + '점) 반복, 평균=' + (Math.round(avg * 10) / 10) + '점, 최대=내 최저 판(' + worst + '점) 반복' });
          if (aw != null) rows.push({ c: ['전부 이김', Math.round(aw * 10) / 10 + '점', matchesFor(need, aw) + '판'] });
          rows.push({ c: ['내 최고 판', best + '점', nBest + '판'], use: 1 });
          rows.push({ c: ['내 평균', Math.round(avg * 10) / 10 + '점', nAvg + '판'], use: 1 });
          if (al != null) rows.push({ c: ['전부 짐', Math.round(al * 10) / 10 + '점', matchesFor(need, al) + '판'] });
          rows.push({ c: ['내 최저 판', worst + '점', nWorst + '판'], use: 1 });
          rows.push({ c: ['이론 최악(킬 0 패배)', theory + '점', matchesFor(need, theory) + '판'] });
          if (sv.streak) steps.push({ f: '지금 ' + sv.streak + '연승 중이라 이기면 보너스 +' + streakBonus(sv.streak) + '점이 더 붙어요', r: '+' + streakBonus(sv.streak), note: '표의 점수에는 연승 보너스를 넣지 않았어요' });
          lead.push(cname(cid) + ' 계급은 ' + tgt.name + '까지 ' + fmt(need) + '점, 내 최근 기록으로 최소 ' + nBest + '판 · 평균 ' + nAvg + '판 · 최대 ' + nWorst + '판이에요');
          if (assume) { assumed = true; level = lower(level, 'low'); } else level = lower(level, sampleConf(per.length, new Set(samples.map(function (r) { return r.mode; })).size === 1));
          if (per.length < 10 && !assume) level = lower(level, 'mid');
        } else if (tgt) {
          lead.push(cname(cid) + ' 계급은 이미 ' + curR.name + '이에요 (' + fmt(pts) + '점)');
          steps.push({ f: cname(cid) + ' 마스터리 ' + fmt(pts) + '점 (' + curR.name + ')', r: '이미 달성' });
        } else {
          lead.push(cname(cid) + ' 계급은 더 위가 없어요');
          steps.push({ f: cname(cid) + ' 마스터리 ' + fmt(pts) + '점 (' + curR.name + ')', r: '최고 계급' });
        }
        if (sv.at && now.getTime() - sv.at > 3 * 86400e3) level = lower(level, 'low');
      }
    } else if (sv && !cid) {
      steps.push({ f: '아직 마스터리 점수가 있는 캐릭터가 없어요', r: '기록 없음', warn: 1 });
    }
    if (!steps.length) return null;
    return finish({ title: '계급까지 몇 판', steps: steps, rows: rows, cols: ['가정', '한 판', '필요'], level: level, used: used, lead: lead.join('. ') + '.', assume: assumed });
  }

  // ---------- 질문 2: 캐릭터·모드 비교 ----------
  function aggregate(rows, filter) {
    var a = { m: 0, wn: 0, k: 0, d: 0, a: 0, dm: 0, modes: {} };
    rows.forEach(function (r) { if (!filter(r)) return; a.m += r.m; a.wn += r.wn; a.k += r.k; a.d += r.d; a.a += r.a; a.dm += r.dm; a.modes[r.mode] = (a.modes[r.mode] || 0) + r.m; });
    return a;
  }
  function compareAnswer(c, inp) {
    var st = inp.stats || { rows: [], recent: [] }, sv = inp.save, steps = [], rows = [], items = [], level = 'high';
    var subjects = [];
    if (c.chars.length >= 2) c.chars.slice(0, 3).forEach(function (id) { subjects.push({ label: cname(id), filter: function (r) { return r.w === id && (!c.modes.length || c.modes.indexOf(r.mode) >= 0); }, id: id }); });
    else if (c.modes.length >= 2) c.modes.slice(0, 3).forEach(function (m) { subjects.push({ label: mname(m), filter: function (r) { return r.mode === m && (!c.chars.length || r.w === c.chars[0]); }, mode: m }); });
    else if (c.chars.length === 1) {
      // 한 캐릭터를 모드별로
      var id1 = c.chars[0], md = {}; st.rows.forEach(function (r) { if (r.w === id1) md[r.mode] = (md[r.mode] || 0) + r.m; });
      Object.keys(md).sort(function (a, b) { return md[b] - md[a]; }).slice(0, 3).forEach(function (m) { subjects.push({ label: cname(id1) + ' · ' + mname(m), filter: function (r) { return r.w === id1 && r.mode === m; }, mode: m, id: id1 }); });
    }
    if (subjects.length < 2) return { kind: 'unknown', lead: '비교할 두 가지를 기록에서 찾지 못했어요. 캐릭터 이름 두 개나 모드 두 개를 말해 주세요.', card: null };
    subjects.forEach(function (s) {
      var a = aggregate(st.rows, s.filter), w = wilson(a.wn, a.m);
      var topMode = Object.keys(a.modes).sort(function (x, y) { return a.modes[y] - a.modes[x]; })[0];
      var ppm = a.m ? (a.k * RULES.pts.kill + a.a * RULES.pts.assist + a.wn * RULES.pts.win + a.m * RULES.pts.match) / a.m : 0;
      s.a = a; s.w = w; s.ppm = ppm; s.top = topMode;
      items.push(s);
    });
    var enough = items.filter(function (s) { return s.a.m > 0; });
    if (enough.length < 2) return { kind: 'unknown', lead: '두 가지 모두 기록이 있어야 비교할 수 있는데, ' + items.filter(function (s) { return !s.a.m; }).map(function (s) { return s.label; }).join('·') + ' 기록이 아직 없어요.', card: null };
    items.forEach(function (s) {
      var a = s.a, kd = a.d ? (a.k / a.d) : a.k, lo = Math.round(s.w.lo * 100), hi = Math.round(s.w.hi * 100);
      rows.push({ c: [s.label, a.m + '판', a.wn + '/' + a.m + ' · ' + lo + '~' + hi + '%', (Math.round(kd * 10) / 10) + ' · ' + (Math.round(s.ppm * 10) / 10) + '점'], use: 1 });
    });
    var sorted = enough.slice().sort(function (x, y) { return y.w.p - x.w.p; }), top = sorted[0], sec = sorted[1];
    var overlap = top.w.lo <= sec.w.hi, minM = Math.min.apply(null, enough.map(function (s) { return s.a.m; }));
    steps.push({ f: '내 기록의 판 수와 승률(95% 범위), 킬/데스, 한 판 점수(모드 배율 뺀 값)', r: enough.map(function (s) { return s.label + ' ' + s.a.m + '판'; }).join(' · ').slice(0, 58), note: '이 기기에서 쌓인 내 캐릭터·모드별 기록이에요. 모드 배율을 뺀 점수라 모드가 섞여도 같은 눈금이에요' });
    var lead;
    if (overlap) { lead = enough.map(function (s) { return s.label + ' ' + s.a.wn + '/' + s.a.m + '(' + pct(s.w.p) + ')'; }).join(', ') + ' 승률 범위가 겹쳐서 아직 어느 쪽이 더 낫다고 단정할 수 없어요'; steps.push({ f: '승률 범위가 겹쳐요', r: '단정 못 함', warn: 1, note: '판이 더 쌓이면 범위가 좁아져요' }); }
    else { lead = top.label + '이(가) 승률 ' + pct(top.w.p) + '(범위 ' + Math.round(top.w.lo * 100) + '~' + Math.round(top.w.hi * 100) + '%)로 ' + sec.label + ' ' + pct(sec.w.p) + '보다 확실히 높아요'; steps.push({ f: top.label + ' 승률 범위가 ' + sec.label + ' 범위와 겹치지 않아요', r: '차이 있음' }); }
    // 한 판 점수 차이 한 줄
    var pp = enough.slice().sort(function (x, y) { return y.ppm - x.ppm; });
    steps.push({ f: '한 판 점수(모드 배율 뺀 값)가 가장 높은 쪽', r: pp[0].label + ' ' + (Math.round(pp[0].ppm * 10) / 10) + '점' });
    // 모드가 섞였는지
    var mixed = enough.some(function (s) { return Object.keys(s.a.modes).length > 1; });
    level = minM >= 10 ? 'high' : minM >= 5 ? 'mid' : 'low';
    if (mixed) level = lower(level, 'mid');
    if (mixed && minM < 10) level = 'low';
    if (inp.stats && !st.rows.length) level = 'low';
    if (sv && sv.rk && sv.rk !== RULES.rankScale) level = lower(level, 'low');
    return finish({ title: '캐릭터·모드 비교', steps: steps, rows: rows, cols: ['대상', '판 수', '승 · 승률 범위', 'K/D · 점수'], level: level, used: ['내 판 기록'], lead: lead + '.' });
  }

  // ---------- 질문 3: 이번 주 퀘스트 ----------
  function weekEnd(wk) { var p = wk.split('-'); return new Date(+p[0], +p[1] - 1, +p[2] + 7); }
  function questLabel(m) {
    var base = { kills: '킬', wins: '승리', matches: '경기', damage: '피해', assists: '어시스트' }[m.t];
    if (m.t === 'kind') return (m.k === 'gun' ? '총 계열' : m.k === 'melee' ? '근접 계열' : '계열') + ' 캐릭터로 킬';
    if (m.t === 'mode') return mname(m.m) + ' 경기';
    return base || m.t;
  }
  function weeklyAnswer(c, inp) {
    var sv = inp.save, st = inp.stats || { rows: [], recent: [] }, now = inp.now || new Date(), steps = [], rows = [], level = 'high';
    if (!sv || !sv.missions || !sv.missions.weekly.length) return { kind: 'unknown', lead: '계정에 저장된 이번 주 퀘스트를 읽지 못했어요. 게임에서 한 판 마친 뒤 다시 물어봐 주세요.', card: null };
    var mis = sv.missions, ws = mis.wk, we = weekEnd(ws);
    var stale = now.getTime() >= we.getTime();
    if (stale) return { kind: 'unknown', lead: '저장된 퀘스트가 지난주 것이에요. 게임을 한 번 켜서 이번 주 퀘스트를 받은 뒤 물어봐 주세요.', card: null };
    var unclaimed = mis.weekly.filter(function (m) { return !m.c && m.p >= m.n; }), open = mis.weekly.filter(function (m) { return !m.c && m.p < m.n; }), claimed = mis.weekly.filter(function (m) { return m.c; });
    var daysLeft = Math.max(1, Math.ceil((we.getTime() - now.getTime()) / 86400e3));
    var rec = st.recent.filter(function (r) { return r.w !== 'none'; });
    var assume = rec.length < 3;
    var per = assume ? [{ k: 3, a: 1, dm: 500, win: 1 }] : rec;
    var winRate = assume ? 0.5 : sum(per.map(function (r) { return r.win; })) / per.length, wl = wilson(sum(per.map(function (r) { return r.win; })), per.length);
    var avg = function (key) { return sum(per.map(function (r) { return r[key]; })) / per.length; };
    var maxv = function (key) { return Math.max.apply(null, per.map(function (r) { return r[key]; })); }, minv = function (key) { return Math.min.apply(null, per.map(function (r) { return r[key]; })); };
    var plain = open.filter(function (m) { return m.t !== 'mode' && m.t !== 'kind'; }), special = open.filter(function (m) { return m.t === 'mode' || m.t === 'kind'; });
    var need = function (m) { return m.n - m.p; };
    // 한 판에 같이 오르는 값: 가장 빡빡한 조건이 판 수를 정한다
    function count(perMatch) {
      var worst = 0, bad = false;
      plain.forEach(function (m) {
        var v = m.t === 'kills' ? perMatch.k : m.t === 'wins' ? perMatch.w : m.t === 'matches' ? 1 : m.t === 'damage' ? perMatch.dm : m.t === 'assists' ? perMatch.a : 0;
        var n = matchesFor(need(m), v);
        if (n == null) bad = true; else worst = Math.max(worst, n);
      });
      return bad ? null : worst;
    }
    var scMin = count({ k: maxv('k'), w: 1, dm: maxv('dm'), a: maxv('a') }), scAvg = count({ k: avg('k'), w: winRate, dm: avg('dm'), a: avg('a') }), scMax = count({ k: minv('k'), w: wl.lo, dm: minv('dm'), a: minv('a') });
    // 모드·계열 퀘스트는 그 모드·계열로 해야 올라간다: 최소는 매판 그렇게 한다고 보고, 나머지는 따로 센다
    var specialMin = 0;
    special.forEach(function (m) { specialMin = Math.max(specialMin, m.t === 'mode' ? need(m) : matchesFor(need(m), maxv('k')) || 0); });
    if (scMin != null) scMin = Math.max(scMin, specialMin);
    var allDone = !open.length;
    var total = unclaimed.length + open.length;
    steps.push({ f: '이번 주 퀘스트 ' + mis.weekly.length + '개 (완료 ' + (claimed.length + unclaimed.length) + ', 남음 ' + open.length + ', 보상 못 받은 것 ' + unclaimed.length + ')', r: '일요일까지 ' + daysLeft + '일', note: '주는 월요일 0시에 바뀌고 게임이 기기 시간으로 재요' });
    mis.weekly.forEach(function (m) { steps.push({ f: questLabel(m) + ' ' + m.n, r: m.c ? '수령함' : m.p >= m.n ? '완료, 수령 대기' : m.p + '/' + m.n }); });
    var R = RULES.mission, rewardN = unclaimed.length + open.length;
    steps.push({ f: '남은 것까지 모두 받으면 보상', r: '골드 ' + R.gold * rewardN + ' · 영혼석 ' + R.souls * rewardN + ' · 시즌 XP ' + R.sxp * rewardN, note: '퀘스트 하나당 골드 ' + R.gold + ', 영혼석 ' + R.souls + ', 시즌 경험치 ' + R.sxp });
    // 시즌 패스
    var seasonOk = sv.season && sv.season.key === RULES.seasonKey, xp0 = seasonOk ? sv.season.xp : 0;
    var sxpGain = R.sxp * rewardN;
    var matchXp = function (k, w) { return seasonMatchXp(k, w); };
    var t0 = seasonTier(xp0);
    function tierAfter(n, k, w) { return seasonTier(xp0 + sxpGain + n * matchXp(k, w)); }
    var lead;
    if (allDone) {
      lead = unclaimed.length ? '퀘스트는 모두 끝났고 아직 못 받은 ' + unclaimed.length + '개를 받으면 골드 ' + R.gold * unclaimed.length + ' · 영혼석 ' + R.souls * unclaimed.length + ' · 시즌 XP ' + R.sxp * unclaimed.length + '이에요' : '이번 주 퀘스트를 이미 모두 받았어요';
      var tA = seasonTier(xp0 + sxpGain);
      steps.push({ f: '시즌 패스 ' + t0 + '단계 → ' + tA + '단계', r: seasonOk ? '+' + (tA - t0) + '단계' : '시즌이 달라요', note: seasonOk ? '' : '저장된 시즌이 지금 시즌(' + RULES.seasonKey.replace('-r', '') + ')과 달라서 경험치 0으로 봤어요' });
    } else {
      var f = function (x) { return x == null ? '계산 못 함' : x + '판'; };
      steps.push({ f: '남은 퀘스트를 모두 깨는 데 필요한 판 수', r: '최소 ' + f(scMin) + ' · 평균 ' + f(scAvg) + ' · 최대 ' + f(scMax), note: '승·킬·경기가 한 판에 같이 올라가요. 최소=내 최고 판 수치로 매판 승리, 평균=내 평균(승률 ' + pct(winRate) + '), 최대=내 최저 수치와 승률 하한 ' + pct(wl.lo) });
      rows.push({ c: ['최소', scMin == null ? '-' : String(scMin), (scMin == null ? '-' : Math.ceil(scMin / daysLeft * 10) / 10) + '판'], use: 1 });
      rows.push({ c: ['평균', scAvg == null ? '-' : String(scAvg), (scAvg == null ? '-' : Math.ceil(scAvg / daysLeft * 10) / 10) + '판'], use: 1 });
      rows.push({ c: ['최대', scMax == null ? '-' : String(scMax), (scMax == null ? '-' : Math.ceil(scMax / daysLeft * 10) / 10) + '판'], use: 1 });
      var tA2 = scAvg == null ? tierAfter(0, 0, 0) : tierAfter(scAvg, avg('k'), winRate >= 0.5);
      steps.push({ f: '시즌 패스 ' + t0 + '단계 → 평균 기준 ' + tA2 + '단계', r: seasonOk ? '+' + (tA2 - t0) + '단계' : '시즌이 달라요', note: seasonOk ? '퀘스트 보상과 판 경험치(경기 20, 승리 20, 킬당 5)를 더했어요' : '저장된 시즌이 지금 시즌과 달라서 경험치 0으로 봤어요' });
      if (special.length) steps.push({ f: special.map(function (m) { return questLabel(m) + ' ' + need(m) + (m.t === 'mode' ? '판' : '킬') + ' 더'; }).join(', '), r: '해당 모드·계열만 인정', warn: 1, note: '최소 판 수는 그 모드·계열로만 한다고 보았고, 평균과 최대에는 넣지 않았어요' });
      var cand = scAvg == null ? scMax : scAvg;
      lead = '남은 퀘스트를 모두 깨려면 내 기록으로 최소 ' + f(scMin) + ' · 평균 ' + f(scAvg) + ' · 최대 ' + f(scMax) + '이고, 모두 받으면 골드 ' + R.gold * rewardN + ' · 영혼석 ' + R.souls * rewardN + ' · 시즌 XP ' + R.sxp * rewardN + '이에요';
      if (cand != null) lead += ' (일요일까지 ' + daysLeft + '일, 하루 약 ' + Math.ceil(cand / daysLeft * 10) / 10 + '판)';
    }
    level = assume ? 'low' : sampleConf(per.length, false);
    if (!assume && per.length >= 10) level = 'mid';
    if (!seasonOk) level = lower(level, 'low');
    if (sv.rk && sv.rk !== RULES.rankScale) level = lower(level, 'mid');
    return finish({ title: '이번 주 퀘스트', steps: steps, rows: rows, cols: ['가정', '판 수', '하루'], level: level, used: ['내 마스터리 저장', '내 판 기록'], lead: lead + '.', assume: assume });
  }

  function finish(o) {
    if (o.assume) o.steps.push({ f: '최근 판 기록이 3판 미만이라 보통 한 판을 가정했어요', r: '가정', warn: 1 });
    var card = { chip: '내 기록 코치', title: o.title, steps: o.steps.slice(0, 12), est: conf(o.level), source: { title: srcTitle(o.used) } };
    if (o.rows && o.rows.length) card.table = { cols: o.cols, rows: o.rows.slice(0, 12), more: 0 };
    return { kind: 'ok', lead: o.lead, card: card, level: o.level };
  }

  // ---------- 진입점 ----------
  // inp: { now, ranked: {rating,wins,losses}|null|undefined, stats: cleanStats(...), save: cleanSave(...)|null }
  function answer(c, inp) {
    inp = inp || {};
    if (!c) return null;
    if (c.kind === 'tier') return tierAnswer(c, inp);
    if (c.kind === 'compare') return compareAnswer(c, inp);
    if (c.kind === 'weekly') return weeklyAnswer(c, inp);
    return null;
  }

  var api = {
    RULES: RULES, wilson: wilson, eloDelta: eloDelta, rankedTier: rankedTier, rankedNext: rankedNext, winsToReach: winsToReach, lossesToDrop: lossesToDrop, kstMonthKey: kstMonthKey, kstDaysLeft: kstDaysLeft,
    CHAR_RANKS: CHAR_RANKS, charRank: charRank, charRankNext: charRankNext, streakBonus: streakBonus, modeMult: modeMult, matchPoints: matchPoints, basePoints: basePoints,
    seasonXpForTier: seasonXpForTier, seasonTier: seasonTier, seasonMatchXp: seasonMatchXp, classify: classify, cleanStats: cleanStats, cleanSave: cleanSave, answer: answer, conf: conf, findModes: function (q) { return findAll(q, MODE_ALIAS); }, modeName: function (id) { return RULES.modeNames[id] || id; }
  };
  root.TaloricCoachCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
