(function () {
  'use strict';

  // 개그 은행: data/jokes.json 에 있는 사람이 고른 아재개그만 쓴다. 모델이 개그를 만들지 않는다.
  var SEEN_KEY = 'taloric.v1.jokes.seen';
  var RING = 40;          // 최근 이만큼은 다시 안 나온다
  var AUTO_RATE = 0.1;    // 답변 뒤에 덤으로 붙을 확률

  var AGE_KEY = 'taloric.v1.audience';   // 'kid'(만 12세 이하) | 'teen'(만 13세 이상)
  var bank = null, loading = null;

  // 나이를 모르면 어린이 기준으로 보여 준다. 생년월일은 묻지도 저장하지도 않는다.
  function getAudience() {
    try { return localStorage.getItem(AGE_KEY) === 'teen' ? 'teen' : 'kid'; } catch (e) { return 'kid'; }
  }
  function setAudience(a) {
    try { localStorage.setItem(AGE_KEY, a === 'teen' ? 'teen' : 'kid'); } catch (e) { /* 저장 안 돼도 괜찮아요 */ }
  }

  function valid(j) {
    return j && typeof j.q === 'string' && typeof j.a === 'string' &&
      j.q.length > 0 && j.a.length > 0 && j.q.length + j.a.length <= 200;
  }

  function load() {
    if (bank) return Promise.resolve(bank);
    if (loading) return loading;
    loading = fetch('data/jokes.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('http')); })
      .then(function (d) { bank = Array.isArray(d && d.jokes) ? d.jokes.filter(valid) : []; return bank; })
      .catch(function () { bank = []; return bank; });
    return loading;
  }

  function readSeen() {
    try {
      var a = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function writeSeen(a) {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(a.slice(-RING))); } catch (e) { /* 저장 안 돼도 괜찮아요 */ }
  }

  // onlyAuto: true 이면 "덤으로 붙여도 되는" 개그만 고른다
  function pick(onlyAuto) {
    if (!bank || !bank.length) return null;
    var kid = getAudience() === 'kid';
    var pool = bank.filter(function (j) {
      if (onlyAuto && j.auto !== true) return false;
      if (kid && j.kids === false) return false;
      return true;
    });
    if (!pool.length) return null;
    var seen = readSeen();
    var fresh = pool.filter(function (j) { return seen.indexOf(j.id) < 0; });
    if (!fresh.length) { seen = []; fresh = pool; }
    var j = fresh[Math.floor(Math.random() * fresh.length)];
    seen.push(j.id);
    writeSeen(seen);
    return j;
  }

  // "아재개그 해줘", "개그 하나 해봐" 같은 짧은 부탁만 잡는다. 긴 질문 속 단어는 무시한다.
  function isRequest(text) {
    var t = String(text || '').trim();
    if (!t || t.length > 40) return false;
    if (/아재\s*개그/.test(t)) return true;
    if (t.length > 20) return false;
    return /(개그|농담|웃긴\s*(얘기|이야기|말))/.test(t) &&
      /(해\s*줘|해\s*주세요|해\s*봐|해\s*볼래|들려\s*줘|들려\s*주세요|말해\s*줘|말해\s*봐)/.test(t);
  }

  window.TaloricJokes = { load: load, pick: pick, isRequest: isRequest, rate: AUTO_RATE, getAudience: getAudience, setAudience: setAudience };
})();
