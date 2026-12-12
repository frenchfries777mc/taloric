/* 경제 실시간 시세 말로 묻기 (TaloricMarket): "달러 환율 얼마야", "비트코인 시세", "미국 10년물 금리", "코스피", "금값", "유가". 연결도 키도 필요 없다(서버가 공개 출처에 질문 시점에 바로 묻는다). 읽기만 한다.
   무슨 값을 묻는지는 글자 패턴이 아니라 AI(Haiku)가 판단한다. 아래 GATE 는 AI 를 부를지 말지만 정하는 넓은 거름망이라서, 시세와 상관없는 말에는 AI 를 부르지 않는다.
   AI 가 시세가 아니라고 하거나 깨진 글을 주면 아무것도 하지 않고 평소 채팅으로 넘어간다. 서버(worker/knowledge/marketconn.js)가 AI 가 고른 값을 다시 목록으로 확인한다.
   카드는 숫자, 기준 시각, 출처를 같이 보여 준다. 못 가져온 값은 못 가져왔다고 적고, 옛 값을 최신처럼 보여 주지 않는다. js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var GATE = /환율|달러|엔화|유로|위안|파운드|원화|\b(?:usd|krw|jpy|eur|cny|gbp)\b|비트코인|이더리움|리플|도지코인|솔라나|에이다|\b(?:btc|eth|xrp|doge|sol)\b|(?:코인|암호화폐|가상화폐).{0,6}(?:시세|가격|얼마|시황)|(?:시세|가격|얼마).{0,6}(?:코인|암호화폐|가상화폐)|금리|국채|기준금리|sofr|코스피|코스닥|나스닥|다우|s&p|닛케이|주가\s*지수|증시|금값|금\s*시세|은값|은\s*시세|유가|wti|브렌트|원유|천연가스|구리\s*(?:값|시세|가격)|시황/i;
  var LIVE_KINDS = { fx: 1, metal: 1, coin: 1, rate: 1, commodity: 1, index: 1, none: 1 };
  var RATE_IDS = { us2y: 1, us10y: 1, us30y: 1, fedfunds: 1, sofr: 1, spread: 1, krbase: 1 }, COM_IDS = { wti: 1, brent: 1, natgas: 1 }, IDX_IDS = { kospi: 1, kosdaq: 1, kospi200: 1 }, METAL_IDS = { gold: 1, silver: 1 };

  function classify(q) {
    q = String(q || '').trim();
    if (!q || q.length > 120 || q.indexOf('```') >= 0 || !GATE.test(q)) return null;
    return { kind: 'market' };
  }
  function prompt(q) {
    return '사용자의 말이 "지금 이 순간의 시세·환율·금리 값"을 알고 싶은 것인지 판단하고, 그렇다면 어떤 값인지 골라서 JSON 한 줄로만 답하세요(설명·코드 울타리 금지).\n'
      + '- 개념·용어 설명, 역사, 특정 과거 날짜의 값, 전망·예측, 투자 조언, 게임 안 코인·재화 이야기라면 {"live":false} 만 쓰세요.\n'
      + '- 지금 값을 원하면 {"live":true,"items":[...]} (최대 6개). items 의 종류:\n'
      + '  {"k":"fx","from":"USD","to":"KRW","amount":1}  환율(통화 코드 3글자 대문자; 말에 금액이 있으면 amount, 없으면 생략; 원화로 얼마냐고 하면 to 는 KRW)\n'
      + '  {"k":"metal","id":"gold|silver","to":"KRW","per":"g"}  금·은 시세(per 는 그램이면 "g", 온스면 생략)\n'
      + '  {"k":"coin","sym":"BTC"}  코인 시세(원화, 심볼 대문자: 비트코인 BTC, 이더리움 ETH, 리플 XRP, 도지코인 DOGE, 솔라나 SOL)\n'
      + '  {"k":"rate","id":"us2y|us10y|us30y|fedfunds|sofr|spread|krbase"}  금리(미국 국채 2·10·30년, 미국 기준금리 fedfunds, SOFR, 10년-2년 금리차 spread, 한국 기준금리 krbase)\n'
      + '  {"k":"commodity","id":"wti|brent|natgas"}  원자재(WTI, 브렌트유, 천연가스). 유가라고만 하면 wti 와 brent 둘 다.\n'
      + '  {"k":"index","id":"kospi|kosdaq|kospi200"}  한국 주가지수\n'
      + '  {"k":"none","what":"나스닥"}  시세를 원하지만 위 목록에 없는 것(예: 나스닥, S&P 500, 다우, 닛케이, 구리, 개별 주식, 목록에 없는 코인). what 에는 그 이름을 쓰세요.\n'
      + '- 어떤 값인지 말에 없으면 지어내지 마세요. "환율"만 말했다면 달러-원(USD→KRW)으로 보세요.\n말: ' + String(q).slice(0, 300);
  }
  function str(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n) : ''; }
  // AI 가 준 글 → 서버에 보낼 목록. 모양이 틀리면 null(평소 채팅으로), 시세가 아니라고 하면 null.
  function itemsFrom(text) {
    var o = Ops.jsonOf(text);
    if (!o || o.live !== true || !Array.isArray(o.items)) return null;
    var out = [];
    o.items.slice(0, 6).forEach(function (x) {
      if (!x || typeof x !== 'object' || !LIVE_KINDS[x.k]) return;
      var k = x.k;
      if (k === 'fx') { var f = str(x.from, 3).toUpperCase(), t = str(x.to, 3).toUpperCase(), a = typeof x.amount === 'number' && isFinite(x.amount) && x.amount > 0 ? x.amount : undefined; if (/^[A-Z]{3}$/.test(f) && /^[A-Z]{3}$/.test(t)) out.push({ k: k, from: f, to: t, amount: a }); }
      else if (k === 'metal') { if (METAL_IDS[x.id]) out.push({ k: k, id: x.id, to: /^[A-Za-z]{3}$/.test(str(x.to, 3)) ? str(x.to, 3).toUpperCase() : 'KRW', per: x.per === 'g' ? 'g' : '' }); }
      else if (k === 'coin') { var s = str(x.sym, 10).toUpperCase(); if (/^[A-Z0-9]{2,10}$/.test(s)) out.push({ k: k, sym: s }); }
      else if (k === 'rate') { if (RATE_IDS[x.id]) out.push({ k: k, id: x.id }); }
      else if (k === 'commodity') { if (COM_IDS[x.id]) out.push({ k: k, id: x.id }); }
      else if (k === 'index') { if (IDX_IDS[x.id]) out.push({ k: k, id: x.id }); }
      else if (k === 'none') { out.push({ k: k, what: str(x.what, 40) || '요청한 값' }); }
    });
    return out.length ? out : null;
  }

  // ---------- 보여 주기 ----------
  function group(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function trim(n, d) { var s = n.toFixed(d); return s.indexOf('.') >= 0 ? s.replace(/0+$/, '').replace(/\.$/, '') : s; }
  function fmtNum(v, unit) {
    if (typeof v !== 'number' || !isFinite(v)) return '-';
    var a = Math.abs(v), s;
    if (unit === 'KRW') s = a >= 1000000 ? group(Math.round(v)) : a >= 100 ? (function () { var f = v.toFixed(2).split('.'); return group(f[0]) + '.' + f[1]; })().replace(/\.00$/, '') : trim(v, 2);
    else if (unit === '%' || unit === '%p') s = v.toFixed(2);
    else if (a >= 1000) { var f = v.toFixed(2).split('.'); s = group(f[0]) + '.' + f[1]; }
    else if (a >= 1) s = trim(v, 4);
    else s = trim(v, 6);
    return s;
  }
  var UNIT = { KRW: '원', '%': '%', '%p': '%p' };
  function fmtValue(it) { var u = it.unit || ''; return fmtNum(it.value, u) + (UNIT[u] ? (u === 'KRW' ? '' : '') + UNIT[u] : u ? ' ' + u : ''); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function when(it) {
    if (it.asOfKind === 'time' && typeof it.asOf === 'number') { var d = new Date(it.asOf + 9 * 3600000); return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()); }
    return String(it.asOf || '').slice(0, 10) + ' 기준';
  }
  function pct(it) { return typeof it.pct === 'number' && isFinite(it.pct) ? (it.pct > 0 ? '+' : '') + it.pct.toFixed(2) + '%' : ''; }
  var WHY = { net: '지금 가져오지 못했어요', nokey: '아직 준비 중이에요', nosource: '쓸 수 있는 공개 출처가 없어요', nofound: '찾지 못했어요', bad: '무슨 값인지 알아듣지 못했어요' };
  var FRED_NOTICE = 'This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.';

  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) {
      var items = itemsFrom(t);
      if (!items) return null;   // 시세가 아니거나 AI 가 거절·깨진 글: 평소 채팅으로 넘어간다
      return Ops.post('market', { items: items }, signal).then(function (r) {
        var j = r.j || {};
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (r.s !== 200 || j.error) return { lead: Ops.lineFor(j.error === 'net' ? 'net' : 'fail') };
        var got = Array.isArray(j.items) ? j.items : [], fails = Array.isArray(j.fails) ? j.fails : [];
        if (!got.length) return { lead: '지금 시세를 가져오지 못했어요.' + (fails.length ? ' ' + fails.map(function (f) { return f.what + ': ' + (WHY[f.why] || WHY.net); }).join(', ') : '') };
        return { lead: '지금 시세예요.', card: { svc: 'market', type: 'mk', items: got, fails: fails, fred: !!j.fred, at: j.fetchedAt } };
      });
    });
  }
  function build(spec, O) {
    if (spec.type !== 'mk') return null;
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec mk-list');
    O.head(card, '시세', '');
    (spec.items || []).forEach(function (it) {
      var row = O.el('div', 'mk-row'), ch = pct(it), v = O.el('span', 'mk-v', fmtValue(it));
      row.appendChild(O.el('span', 'mk-l', it.label));
      if (ch) v.appendChild(O.el('span', 'mk-ch' + (it.pct > 0 ? ' up' : it.pct < 0 ? ' down' : ''), ' ' + ch));
      row.appendChild(v);
      row.appendChild(O.el('span', 'mk-s', when(it) + ' · ' + String(it.source || '')));
      body.appendChild(row);
    });
    (spec.fails || []).forEach(function (f) {
      var row = O.el('div', 'mk-row');
      row.appendChild(O.el('span', 'mk-l', f.what)); row.appendChild(O.el('span', 'mk-v bad', WHY[f.why] || WHY.net));
      body.appendChild(row);
    });
    if (spec.fred) body.appendChild(O.el('p', 'mk-s mk-note', FRED_NOTICE));
    card.appendChild(body); return { el: card, focus: null };
  }
  Ops.register({ id: 'market', name: '시세', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, itemsFrom: itemsFrom, prompt: prompt, fmtValue: fmtValue, when: when };
  root.TaloricMarket = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
