/* 답변 예시 (TaloricExamples): 사장님이 data/answer-examples.md 에 적은 「입력 / 원하는 답」.
   사용자 말이 어느 예시와 같은 상황인지는 라우터(js/router.js)의 하이쿠가 정한다. 같은 상황이면 그 예시의 원하는 답을 글자 그대로 쓴다(자료 검색, 라마, 출처 줄 없음).
   맞는 예시가 없거나 예시가 하나도 없으면 아무 일도 하지 않고 평소처럼 답한다. 데이터는 node tools/examples/sync.js 가 js/examples-data.js 로 옮긴다. */
(function (root) {
  'use strict';
  var MAX = 60, MAXIN = 120, forced = null;
  function raw() {
    if (forced) return forced;
    if (!root.TaloricExampleData && typeof require === 'function') { try { require('./examples-data.js'); } catch (e) { } }
    return Array.isArray(root.TaloricExampleData) ? root.TaloricExampleData : [];
  }
  function oneLine(s, n) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n); }
  // 입력과 원하는 답이 둘 다 있는 예시만(번호는 이 목록의 1부터)
  function list() { return raw().filter(function (x) { return x && typeof x.input === 'string' && typeof x.answer === 'string' && x.input.trim() && x.answer.trim(); }).slice(0, MAX); }
  function count() { return list().length; }
  function answer(n) { var x = list()[(n | 0) - 1]; return x ? x.answer : ''; }
  // 라우터가 하이쿠에게 보여 줄 예시 목록(입력만. 원하는 답은 보여 주지 않는다)
  function desc() {
    return '사장님이 적어 둔 예시 입력 목록입니다. 사용자 말이 아래 번호 중 하나와 같은 상황일 때만 이것을 고르고, 고르면 JSON 에 "n" 으로 번호를 쓰세요(예: {"route":"example","n":2}). 괄호 설명(예: 앞에도 같은 말을 보냄)은 앞 대화까지 그 상황이어야 맞는 것입니다. 비슷하지 않거나 확실하지 않으면 이것을 고르지 마세요. 다른 기능을 부르는 말이면 그 기능을 고르세요.\n'
      + list().map(function (x, i) { return '  ' + (i + 1) + '. ' + oneLine(x.input, MAXIN); }).join('\n');
  }
  var api = { list: list, count: count, answer: answer, desc: desc, _set: function (a) { forced = Array.isArray(a) ? a : null; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricExamples = api;
})(typeof window !== 'undefined' ? window : globalThis);
