/* 날씨·미세먼지 말로 묻기 (TaloricWeather): "서울 날씨 어때", "부산 미세먼지". 연결도 키도 필요 없다(서버가 공개 예보 API 를 부른다). 읽기만 한다.
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. 오늘 기준만 보여 준다(내일·주간 예보는 아직 아니다). 서버: worker/knowledge/weatherconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var WX = /날씨|기온|미세\s*먼지|초미세|우산|몇\s*도\b|weather/i;
  var INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|api|키\s*발급|원인|이유|왜/i;
  var LATER = /내일|모레|주말|이번\s*주|다음\s*주|일주일|주간|어제|작년|올해|월\s*평균|\d+\s*월|\d+\s*일/;
  var NOISE = /웹에서|웹|인터넷에서|인터넷|검색해서|검색해|검색|찾아서|찾아|오늘|지금|현재|요즘|날씨|기온|초?미세\s*먼지|초미세|우산|몇\s*도|어때요?|어떄|어떤가요?|알려\s*줘|알려\s*주세요|알려|보여\s*줘|좀|주세요|줘|인가요|인지|이야|입니까|\?|？|있어|챙겨야|필요해|필요한가요|weather|in|how|is|the|today|what/gi;

  function placeOf(q) {
    var t = String(q || '').replace(NOISE, ' ').replace(/[「」"'“”,.!]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/(?:의|에서|에는|에|은|는|이|가)(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
    return t.slice(0, 40);
  }
  function classify(q) {
    q = String(q || '').trim();
    if (!q || q.length > 120 || !WX.test(q) || INFO_STRONG.test(q) || LATER.test(q)) return null;
    return { kind: 'weather', place: placeOf(q) };
  }
  var num = function (v, u) { return v == null ? '-' : (Math.round(v * 10) / 10) + u; };
  function flow(q, c, item, signal) {
    if (!c.place) return Promise.resolve({ lead: '어느 지역인지 말해 주세요. (예: 서울 날씨 어때)' });
    return Ops.post('weather', { place: c.place }, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.error === 'nofound') return { lead: '「' + c.place + '」 지역을 찾지 못했어요. 도시나 구 이름으로 말해 주세요.' };
      if (r.s !== 200 || j.error) return { lead: Ops.lineFor(j.error === 'net' ? 'net' : 'fail') };
      return { lead: j.place + ' 오늘 날씨예요.', card: { svc: 'weather', type: 'wx', w: j } };
    });
  }
  function build(spec, O) {
    if (spec.type !== 'wx') return null;
    var w = spec.w || {}, card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    O.head(card, '날씨', w.place + (w.area ? ' · ' + w.area : ''));
    var rows = [['지금', (w.sky ? w.sky + ', ' : '') + num(w.temp, '°')], ['체감', num(w.feels, '°')], ['오늘', num(w.min, '°') + ' ~ ' + num(w.max, '°') + (w.chance == null ? '' : ' · 비 올 확률 ' + w.chance + '%')], ['습도', w.humidity == null ? '' : w.humidity + '%'], ['바람', w.wind == null ? '' : num(w.wind, 'km/h')]];
    if (w.pm10 != null) rows.push(['미세먼지', Math.round(w.pm10) + '㎍/㎥ ' + (w.pm10Grade || '')]);
    if (w.pm25 != null) rows.push(['초미세먼지', Math.round(w.pm25) + '㎍/㎥ ' + (w.pm25Grade || '')]);
    body.appendChild(O.dl(rows)); card.appendChild(body); return { el: card, focus: null };
  }
  Ops.register({ id: 'weather', name: '날씨', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify };
  root.TaloricWeather = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
