// 위키 검색기. 학습자료를 만들 때와 실제 Worker에서 같은 코드를 쓴다(그래야 연습 문제와 실전 모양이 같다).
// 글자 두 개씩 끊은 조각(한글·한자·가나)과 단어(영문·숫자)로 BM25 점수를 낸다. 외부 라이브러리는 없다.
(function (root) {
  'use strict';

  var STOP = { the: 1, a: 1, an: 1, of: 1, to: 1, in: 1, is: 1, and: 1, or: 1, for: 1, how: 1, what: 1, do: 1, i: 1, me: 1, about: 1,
    de: 1, la: 1, le: 1, les: 1, el: 1, los: 1, las: 1, un: 1, une: 1, que: 1, qué: 1, por: 1, der: 1, die: 1, das: 1, und: 1, ist: 1, wie: 1, ein: 1, eine: 1 };

  // 한글·한자·가나는 두 글자씩, 영문·숫자는 단어 하나씩
  function tokens(s) {
    var out = [], m, re = /([ᄀ-ᇿ㄰-㆏가-힯぀-ヿ一-鿿]+)|([A-Za-z0-9À-ɏ]+)/g;
    s = String(s || '');
    while ((m = re.exec(s))) {
      if (m[1]) {
        var r = m[1];
        if (r.length === 1) out.push(r);
        for (var i = 0; i + 1 < r.length; i++) out.push(r.slice(i, i + 2));
      } else {
        var w = m[2].toLowerCase();
        if (w.length >= 2 && !STOP[w]) out.push(w);
      }
    }
    return out;
  }

  // chunks: [{ id, game, title, heading, text, gname }]
  function build(chunks) {
    var df = Object.create(null), docs = [], totalLen = 0;
    chunks.forEach(function (c) {
      var tf = Object.create(null), len = 0;
      // 제목·소제목·게임 이름은 세 번 센다
      var parts = [[c.title + ' ' + c.heading + ' ' + (c.gname || ''), 3], [c.text, 1]];
      parts.forEach(function (p) {
        tokens(p[0]).forEach(function (t) { tf[t] = (tf[t] || 0) + p[1]; len += p[1]; });
      });
      Object.keys(tf).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
      docs.push({ c: c, tf: tf, len: len });
      totalLen += len;
    });
    return { docs: docs, df: df, n: docs.length, avg: totalLen / Math.max(1, docs.length) };
  }

  var K1 = 1.4, B = 0.7;

  // 점수 높은 순으로 k개. exclude(chunk) 가 true 이면 건너뛴다.
  function search(idx, query, k, exclude) {
    var qt = tokens(query), seen = Object.create(null), q = [];
    qt.forEach(function (t) { if (!seen[t]) { seen[t] = 1; q.push(t); } });
    var scored = [];
    idx.docs.forEach(function (d) {
      if (exclude && exclude(d.c)) return;
      var s = 0;
      q.forEach(function (t) {
        var f = d.tf[t];
        if (!f) return;
        var n = idx.df[t] || 0;
        var idf = Math.log(1 + (idx.n - n + 0.5) / (n + 0.5));
        s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / idx.avg));
      });
      if (s > 0) scored.push({ c: d.c, s: s });
    });
    scored.sort(function (a, b) { return b.s - a.s || (a.c.id < b.c.id ? -1 : 1); });
    return scored.slice(0, k);
  }

  var api = { tokens: tokens, build: build, search: search };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TaloricRetrieve = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
