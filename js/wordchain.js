/* 끝말잇기 (TaloricWordChain): 끝말잇기를 하는 중의 대화는 자료를 찾아 설명하는 길이 아니라 게임 길로 간다.
   - 지금 말이 끝말잇기인지(시작하자는 말인지, 게임 중에 낱말 하나를 낸 말인지)는 하이쿠가 정한다(js/router.js). 여기 있는 wanted 는 "이 대화에 끝말잇기가 있다"는 후보만 모은다.
   - 이을 글자, 이미 나온 낱말, 한 글자 낱말, 두음법칙은 코드가 센다. 실제로 있는 말인지(고유명사 포함)는 AI 가 넓게 본다.
   - 답하는 AI 에게 규칙과 이을 글자를 붙이고, 답이 규칙을 어기면(다른 글자로 시작, 이미 나온 낱말) 한 번만 고쳐 쓰게 한다.
   순수 함수라 Node 에서도 돈다(test/wordchain.test.js). */
(function (root) {
  'use strict';
  var GAME = /끝말\s*잇기|끝말\s*이어|word\s*chain/i;
  var WINDOW = 12;   // 최근 6턴(말 12개) 안에서 게임이 시작됐으면 진행 중으로 본다
  var MAXW = 10;

  // ---- 글자 ----
  function isHangul(c) { var n = c ? c.charCodeAt(0) : 0; return n >= 0xAC00 && n <= 0xD7A3; }
  function split(c) { var n = c.charCodeAt(0) - 0xAC00; return { i: Math.floor(n / 588), v: Math.floor((n % 588) / 28), f: n % 28 }; }
  function make(i, v, f) { return String.fromCharCode(0xAC00 + i * 588 + v * 28 + f); }
  var I_N = 2, I_R = 5, I_O = 11;   // ㄴ ㄹ ㅇ
  var V_Y = [2, 6, 7, 12, 17, 20];   // ㅑ ㅕ ㅖ ㅛ ㅠ ㅣ
  var V_R2N = [0, 1, 8, 11, 13, 18];   // ㅏ ㅐ ㅗ ㅚ ㅜ ㅡ
  // 두음법칙: 랴려례료류리 → 야여예요유이, 라래로뢰루르 → 나내노뇌누느, 녀뇨뉴니 → 여요유이. 받침은 그대로. 해당 없으면 글자 그대로.
  function dueum(c) {
    if (!isHangul(c)) return c;
    var s = split(c);
    if (s.i === I_R && V_Y.indexOf(s.v) >= 0) return make(I_O, s.v, s.f);
    if (s.i === I_R && V_R2N.indexOf(s.v) >= 0) return make(I_N, s.v, s.f);
    if (s.i === I_N && [2, 6, 12, 17, 20].indexOf(s.v) >= 0) return make(I_O, s.v, s.f);
    return c;
  }
  // 반대로 이→리 같은 쪽(사용자가 그렇게 이어도 틀렸다고 하지 않는다)
  function dueumBack(c) {
    if (!isHangul(c)) return c;
    var s = split(c);
    return s.i === I_O && V_Y.indexOf(s.v) >= 0 ? make(I_R, s.v, s.f) : c;
  }

  function lastChar(w) { w = String(w || ''); for (var i = w.length - 1; i >= 0; i--) if (isHangul(w[i])) return w[i]; return ''; }
  function firstChar(w) { w = String(w || ''); for (var i = 0; i < w.length; i++) if (isHangul(w[i])) return w[i]; return ''; }
  // 이을 수 있는 첫 글자들: 끝 글자와 그 두음법칙 글자
  function need(w) { var c = lastChar(w); if (!c) return []; var d = dueum(c); return d === c ? [c] : [c, d]; }
  // 사용자가 낸 낱말 w 가 앞 낱말 prev 를 제대로 이었는지(두음법칙은 양쪽으로 너그럽게 본다)
  function chains(prev, w) {
    var f = firstChar(w), c = lastChar(prev);
    if (!f || !c) return true;
    return f === c || f === dueum(c) || dueum(f) === c || dueumBack(f) === c;
  }

  // ---- 대화 읽기 ----
  function textOf(m) { return String(m && m.text != null ? m.text : '').replace(/\s+/g, ' ').trim(); }
  // 봇이 낸 낱말: 굵게 쓴 첫 낱말
  function botWord(t) { var m = /\*\*([^*\n]{1,40}?)\*\*/.exec(String(t || '')); if (!m) return ''; var w = m[1].replace(/[^가-힣a-zA-Z0-9]/g, ''); return w.length >= 1 && w.length <= MAXW ? w : ''; }
  // 사용자가 낸 낱말: 한 낱말짜리 말(따옴표, 문장부호는 뗀다). 문장이면 ''.
  // 끝에 홀로 붙은 자음·모음(장롱ㄴ 같은 오타)은 조용히 뗀다.
  function userWord(t) { var w = String(t || '').replace(/[\s"'“”‘’「」『』.,!?~…]+/g, ' ').trim().replace(/[\u3131-\u3163]+$/, ''); return /^[가-힣]{1,10}$/.test(w) ? w : ''; }

  // 끝말잇기가 시작된 자리(최근 12개 말 안에서 마지막으로 "끝말잇기"가 나온 말). 없으면 -1. before: 이 번호 앞까지만 본다.
  function startIdx(messages, before) {
    var ms = Array.isArray(messages) ? messages : [], end = before == null ? ms.length : before;
    for (var i = end - 1; i >= 0 && i >= end - WINDOW; i--) if (GAME.test(textOf(ms[i]))) return i;
    return -1;
  }
  // 후보 모으기: 방금 말이 끝말잇기를 꺼냈거나, 최근 말들 안에서 끝말잇기가 진행 중이다. messages 의 마지막이 방금 말.
  function wanted(text, messages) {
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!t || t.length > 80) return false;
    if (GAME.test(t)) return true;
    var ms = Array.isArray(messages) ? messages : [];
    var last = ms.length ? ms[ms.length - 1] : null, before = last && last.role !== 'bot' && textOf(last) === t ? ms.length - 1 : ms.length;
    return startIdx(ms, before) >= 0;
  }

  // 게임 상태: 지금까지 나온 낱말, 봇이 마지막에 낸 낱말, 사용자가 방금 낸 낱말과 판정
  function state(messages) {
    var ms = Array.isArray(messages) ? messages : [], last = ms.length ? ms[ms.length - 1] : null;
    var out = { used: [], prev: '', word: '', problem: '', need: [] };
    if (!last || last.role === 'bot') return out;
    var s = startIdx(ms, ms.length - 1), from = s < 0 ? ms.length - 1 : s;
    for (var k = ms.length - 2; k >= 0 && k >= ms.length - 1 - WINDOW; k--) if (ms[k] && ms[k].role !== 'bot' && GAME.test(textOf(ms[k]))) { from = k; break; }   // 사용자가 새로 하자고 한 자리가 있으면 거기서부터 새 판
    var inGame = [];
    for (var i = from; i < ms.length - 1; i++) {
      var m = ms[i];
      if (!m) continue;
      var w = m.role === 'bot' ? botWord(m.text) : (GAME.test(textOf(m)) ? '' : userWord(m.text));
      if (w) inGame.push({ role: m.role === 'bot' ? 'bot' : 'user', w: w });
    }
    out.used = inGame.map(function (x) { return x.w; });
    for (var j = inGame.length - 1; j >= 0; j--) if (inGame[j].role === 'bot') { out.prev = inGame[j].w; break; }
    var lw = GAME.test(textOf(last)) ? '' : userWord(textOf(last));
    out.word = lw;
    if (lw) {
      if (lw.length < 2) out.problem = 'short';
      else if (out.used.indexOf(lw) >= 0) out.problem = 'dup';
      else if (out.prev && !chains(out.prev, lw)) out.problem = 'wrong';
      out.need = need(lw);
    }
    return out;
  }

  var PROBLEM = {
    short: '한 글자 낱말이라 규칙에 안 맞아요(낱말은 두 글자 이상). 사용자가 졌다고 짧게 알려 주세요.',
    dup: '이미 나온 낱말이에요. 사용자가 졌다고 짧게 알려 주세요.',
    wrong: '앞 낱말의 끝 글자로 시작하지 않아요. 사용자가 졌다고 짧게 알려 주세요.'
  };

  // 답하는 AI 에게 붙일 글
  function block(messages) {
    var st = state(messages), L = [];
    L.push('[끝말잇기 진행 중] 지금은 사용자와 끝말잇기를 하는 중이에요. 이번 답은 게임의 한 수예요. 낱말 뜻을 설명하거나 자료를 찾거나 위키·도구를 쓰지 마세요.');
    L.push('규칙: 내 낱말은 상대가 낸 낱말의 끝 글자로 시작해야 해요(두음법칙은 허용: 리→이, 력→역, 라→나, 녀→여). 이미 나온 낱말과 한 글자 낱말은 쓰지 마세요. 일반 낱말뿐 아니라 도시·나라·지명, 사람 이름, 작품·브랜드 같은 고유명사도 실제로 있는 이름이면 사용자도 나도 쓸 수 있어요. 뜻 없는 글자 나열만 안 돼요. 상대가 이을 수 있는 낱말을 고르세요(한방 낱말 금지).');
    L.push('말투: 짧게. 낱말 하나를 **굵게** 쓰고, 그 밖에는 한마디 이내로만 쓰세요. 이을 글자를 길게 안내하거나 낱말을 설명하지 마세요. 출처, 링크, 목록은 쓰지 마세요.');
    if (st.used.length) L.push('이미 나온 낱말: ' + st.used.join(', '));
    if (!st.word) {
      L.push('사용자의 말이 낱말 하나가 아니에요. 게임을 시작하자는 말이면 흔한 낱말 하나(두 글자 이상)로 먼저 시작하세요. 그만하자는 말이면 게임을 끝내고 짧게 답하세요. 낱말이 아닌 말이면 짧게 받아 주고 게임을 이어 가세요.');
    } else if (st.problem) {
      L.push('사용자가 낸 낱말: 「' + st.word + '」' + (st.prev ? ' (앞 낱말 「' + st.prev + '」의 끝 글자는 「' + lastChar(st.prev) + '」' + (need(st.prev).length > 1 ? ', 두음법칙으로 「' + need(st.prev)[1] + '」도 가능' : '') + ')' : ''));
      L.push('판정: ' + PROBLEM[st.problem] + ' 낱말을 새로 내지 말고, 한두 문장으로 알려 준 뒤 새 판을 하자고 하세요. 다만 이 말이 낱말이 아니라 다른 뜻(그만하자, 질문 등)이면 졌다고 하지 말고 그 뜻대로 답하세요.');
    } else {
      L.push('사용자가 낸 낱말: 「' + st.word + '」' + (st.prev ? ' (앞 낱말 「' + st.prev + '」를 제대로 이었어요)' : ''));
      L.push('사용자 말 끝에 자음·모음 한 글자가 잘못 붙어 있어도 그 얘기는 하지 말고 조용히 무시하세요(위 낱말로 보면 돼요). 답은 낱말 하나만 **굵게** 짧게 쓰세요.');
      L.push('판정: 「' + st.word + '」이(가) 실제로 있는 낱말인지 먼저 보세요(일반 낱말, 도시·지명, 인명 같은 고유명사 모두 인정). 뜻 없는 글자 나열이거나 실제로 없는 말이면 사용자가 졌다고 짧게 알려 주세요. 애매하면 인정하고 이어 가세요. 맞으면 내 낱말은 반드시 ' + st.need.map(function (c) { return '「' + c + '」'; }).join(' 또는 ') + '(으)로 시작하는 두 글자 이상의 낱말 하나예요.');
    }
    return L.join('\n');
  }

  // 답이 규칙을 지켰는지. 돌려주는 값: '' (괜찮음) 또는 다시 쓰게 할 때 AI 에게 줄 지적 한 줄.
  function verify(reply, messages) {
    var st = state(messages), t = String(reply || '');
    if (!st.word || st.problem) return '';   // 낱말을 내야 하는 차례가 아니면 보지 않는다
    var w = botWord(t);
    if (!w) return /졌|틀렸|사전에|없는 (?:말|낱말|단어)|규칙/.test(t) ? '' : '낱말을 **굵게** 한 개 쓰세요.';
    var f = firstChar(w);
    if (st.need.indexOf(f) < 0) return '「' + w + '」는 「' + st.need.join('」 또는 「') + '」(으)로 시작하지 않아요. 그 글자로 시작하는 다른 낱말로 다시 쓰세요.';
    if (w.length < 2) return '한 글자 낱말은 안 돼요. 두 글자 이상으로 다시 쓰세요.';
    if (st.used.indexOf(w) >= 0 || w === st.word) return '「' + w + '」는 이미 나온 낱말이에요. 다른 낱말로 다시 쓰세요.';
    return '';
  }

  var api = { wanted: wanted, state: state, block: block, verify: verify, need: need, chains: chains, dueum: dueum, lastChar: lastChar, botWord: botWord, userWord: userWord, startIdx: startIdx };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricWordChain = api;
})(typeof window !== 'undefined' ? window : globalThis);
