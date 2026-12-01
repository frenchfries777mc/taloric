(function () {
  'use strict';

  // 개그 은행: data/jokes.json 에 있는 사람이 고른 아재개그만 쓴다. 모델이 개그를 만들지 않는다.
  var SEEN_KEY = 'taloric.v1.jokes.seen';
  var RING = 40;          // 최근 이만큼은 다시 안 나온다
  var AUTO_RATE = 0.1;    // 답변 뒤에 덤으로 붙을 확률

  var bank = null, loading = null;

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
    var pool = bank.filter(function (j) { return !onlyAuto || j.auto === true; });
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
  // "아재개그" 낱말이 있어도 부탁 말(하나, 좀, 해줘 …)말고 다른 내용이 남으면 사용자가 직접 낸 개그다("아재개그인데", "아재개그 퀴즈를 내가 낼게, 루이 16세의 유언은?").
  var ASK_WORDS = /(재밌는|웃긴|썰렁한|새로운|다른|그럼|이제|하나|한\s*번|한\s*개|두\s*개|좀|더|또|다시|부탁|해\s*줘|해\s*줄래|해\s*줄\s*수\s*있어|해\s*주세요|해\s*봐|해\s*볼래|들려\s*줘|들려\s*줄래|들려\s*주세요|말해\s*줘|말해\s*봐|있어|알아|를|을|는|은|도|만|요|ㅎ+|ㅋ+)/g;
  function isRequest(text) {
    var t = String(text || '').trim();
    if (!t || t.length > 40) return false;
    if (/아재\s*개그/.test(t)) {
      return t.replace(/아재\s*개그/g, '').replace(ASK_WORDS, '').replace(/[\s.,!?~]+/g, '') === '';
    }
    if (t.length > 20) return false;
    return /(개그|농담|웃긴\s*(얘기|이야기|말))/.test(t) &&
      /(해\s*줘|해\s*주세요|해\s*봐|해\s*볼래|들려\s*줘|들려\s*주세요|말해\s*줘|말해\s*봐)/.test(t);
  }

  // 사용자가 직접 낸 아재개그·말장난·수수께끼인지(개그를 해 달라는 부탁이 아니라 풀어 보라는 말)
  function isOwnRiddle(text) {
    var t = String(text || '').trim();
    return !!t && /(아재\s*개그|말장난|수수께끼|넌센스)/.test(t) && !isRequest(t);
  }

  // 개그 이야기가 나오면 AI 에게 개그 은행의 개그 하나를 "재료"로 건넨다. 부탁인지, 직접 낸 개그인지, 앞 질문을 말장난으로 다시 풀라는 말인지는 AI 가 정한다(코드는 정하지 않는다).
  var TOPIC = /(아재\s*개그|개그|농담|말장난|수수께끼|넌센스)/;
  function mentions(text) { return TOPIC.test(String(text || '')); }
  function noteOf(j) {
    return '[개그 은행] 사용자 말이 개그 이야기예요. 사용자가 개그를 해 달라고 하면 아래 개그를 그대로 들려주고(새로 짓지 마세요), 사용자가 직접 낸 아재개그나 수수께끼면 아래 개그는 쓰지 말고 소리 비슷한 말장난으로 직접 풀어 보세요(자료에 없어도 돼요, 확신이 없으면 그렇다고 말하세요, 퀴즈 범위를 되묻지 마세요). 질문 없이 "아재개그인데"처럼 오면 바로 앞 질문을 말장난으로 다시 풀어 보세요.' +
      (j ? '\n<개그>\n' + j.q + '\n답: ' + j.a + '\n</개그>' : '');
  }
  // 개그 이야기면 AI 에게 붙일 글(Promise<string>), 아니면 빈 글
  function note(text) {
    if (!mentions(text)) return Promise.resolve('');
    return load().then(function () { return noteOf(pick(false)); });
  }

  var api = { load: load, pick: pick, isRequest: isRequest, isOwnRiddle: isOwnRiddle, mentions: mentions, note: note, rate: AUTO_RATE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.TaloricJokes = api;
})();
