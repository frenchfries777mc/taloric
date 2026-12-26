/* Taloric × FF777 (챗 · FF777 +). 대화 안에 내장돼 있어서 칩도 메뉴도 새 설정 스위치도 없다.
   "FF777 안 읽은 채팅 있어?", "FF777에서 다혜한테 내일 7시에 보자고 보내줘", "FF777 스틱세움 골드 1000이면 몇 코인?"을 알아본다.
   저장하는 비밀이 없다: FF777 은 Taloric 로그인과 같은 Supabase 프로젝트라서, 로그인한 사용자의 토큰으로 사이트가 이미 정해 둔 규칙(RLS, 함수) 안에서만 일한다.
   서비스 키는 쓰지 않는다. 그래서 남의 계정이나 관리자 기능은 말로 시켜도 서버가 거절한다.
   1) 말이 FF777 일인지 글자 규칙으로 알아본다(애매하면 부르지 않는다. 방법을 묻는 질문은 평소 답으로).
   2) 읽기(Taloric 전용 통로: 오늘 할 일, 코인 내역, 내 앱 심사, 지금 사이트는 Worker 의 /connections/siteread 가 서비스 키로 한 번에 묶어 준다. 사이트에 로그인한 토큰만으로는 못 받는 묶음이다. 내 계정, 친구, 안 읽은 방, 채팅 읽기, 내 게시물, 허브 코인 계산)는 바로 한다. AI 를 거치지 않고 코드가 보여 준다(남이 쓴 글이 AI 를 속일 길이 없다).
   3) 쓰기(챗 보내기, 친구 신청·수락, 게시물, 닉네임, 알림, 코인 선물)는 확인 카드를 눌러야 한다. 관리자 기능(코인·칭호 주기, 소식 올리기)은 관리자 계정에만 열리고 빨강 카드, 처음 포커스는 「취소」.
   답과 카드는 AI 회의·기억·공유·서버 대화 동기화에서 뺀다(남의 비공개 글이 섞여서). 카드는 저장하지 않는다. 하루 쓰기 20회(관리자는 제외). */
(function (root) {
  'use strict';
  var DAY_LIMIT = 20, doc = root.document;

  // ---------- 순수 함수 ----------
  var FFW = /ff\s?777|에프\s?에프\s?777|프렌치\s?프라이|frenchfries/i;
  var HUBCOIN = /허브\s*코인|ff\s*코인|에프에프\s*코인/i;
  var INFO = /방법|하는\s*법|만드는\s*법|뭐야|무엇|왜\s|어떻게\s*(?:해|하|쓰|보내|바꿔|바꾸)|설명|차이|이란|란\?|뭔가요|알려\s*줘$/;
  var ASK = /줘|주세요|줄래|주라|해\s*봐|해봐|해라|부탁|해요|하자|please|보내|올려|바꿔|꺼|켜|수락|신청|지급|선물|읽어|보여|알려|확인|있어|몇|얼마|\?/i;
  var QUOTE = /[“"‘'「『`]([^”"’'」』`]{1,2000})[”"’'」』`]/g;

  var MINECHAT = /(?:내|나의)\s*(?:챗|채팅)(?:방)?(?!봇|창|앱)/;
  var SENDV = /(보내|전해|남겨|전달)/;
  var BESTW = /(이득|이익|최적|효율|가성비|본전|뭐\s*(?:사|살|쓸|써|하면|바꿀)|뭘\s*(?:사|살|쓸|써|바꿀)|어디에?\s*(?:쓰|써|쓸)|뭐에\s*(?:쓰|써|쓸)|(?:살|쓸)\s*만)/;
  var BESTNO = /(내역|기록|벌었|썼|어디서|흐름|선물|지급)/;
  function noName(q) { return String(q || '').replace(/ff\s?777\+?|에프\s?에프\s?777|프렌치\s?프라이즈?|frenchfries777?/ig, ' '); }
  function quotes(q) { var out = [], m; QUOTE.lastIndex = 0; while ((m = QUOTE.exec(q))) out.push(m[1].trim()); return out; }
  function num(s) { var n = parseInt(String(s || '').replace(/,/g, ''), 10); return isFinite(n) ? n : 0; }
  function cut(s, n) { return String(s == null ? '' : s).slice(0, n); }
  function today(now) { return new Date((now || Date.now()) + 9 * 3600e3).toISOString().slice(0, 10); }   // 한국 날짜

  // 돌려주는 값: { kind, ... } 또는 null.  kind: me friends unread chat posts calc best | send friendreq accept post nick mute gift | a_coin a_title a_news
  function classify(q) {
    q = String(q || '').trim();
    if (!q || q.length > 700) return null;
    var has = FFW.test(q) || HUBCOIN.test(q);
    if (/코인/.test(q) && BESTW.test(q) && !BESTNO.test(q) && (has || /(내|나의)\s*코인/.test(q))) return { kind: 'best', q: q };   // "내 코인으로 뭐가 이득이야?": 이름 없이도 내 코인이면 알아본다
    if (!has) {   // FF777 이라는 말이 없어도 "내 챗에서 'OO방'에 "글"이라고 보내줘"는 FF777 챗 보내기다(챗·채팅은 사이트의 내 챗방을 뜻한다)
      if (MINECHAT.test(q) && SENDV.test(q) && !/(읽|확인|있어|안\s*읽)/.test(q) && !(INFO.test(q) && !quotes(q).length)) return { kind: 'send', q: q, quotes: quotes(q) };
      return null;
    }
    if (INFO.test(q) && !quotes(q).length) return null;   // 방법·뜻을 묻는 말은 평소 답으로(따옴표로 내용을 준 시킴은 제외)
    var ask = ASK.test(q), b = noName(q);   // b: FF777 이라는 이름의 숫자(777)가 계산에 끼지 않게 뺀 글
    var qs = quotes(q), amt = (/(\d[\d,]*)\s*(?:코인|개)/.exec(b) || [])[1];
    // 관리자 기능
    if (/(칭호)/.test(q) && /(줘|주기|주세요|지급|바꿔|지워|없애)/.test(q)) return { kind: 'a_title', q: q, quotes: qs };
    if (/(소식|공지)/.test(q) && /(올려|올리|보내|발행|써\s*줘|작성)/.test(q)) return { kind: 'a_news', q: q, quotes: qs };
    if (/코인/.test(q) && /(지급|관리자)/.test(q) && /(주|지급|보내)/.test(q) && amt) return { kind: 'a_coin', q: q, amount: num(amt), quotes: qs };
    // 내 것에 쓰는 일: 출석 받기, 퀘스트 보상 받기
    if (/출석/.test(q) && /(체크|받아|해\s*줘|해줘|해\s*주|해\s*봐|도장|찍어)/.test(q) && !/(몇|얼마|하면|동안|\d\s*일|일주일|한\s*달|연속|며칠)/.test(b)) return { kind: 'daily', q: q };
    if (/(퀘스트|미션)/.test(q) && /(받아|보상|수령|청구)/.test(q)) return { kind: 'quest', q: q };
    // 내 것에 쓰는 일
    if (/선물/.test(q) && /코인/.test(q) && amt) return { kind: 'gift', q: q, amount: num(amt) };
    if (/친구/.test(q) && /(수락|받아|승낙)/.test(q)) return { kind: 'accept', q: q };
    if (/친구/.test(q) && /(신청|추가|요청)/.test(q) && /(보내|해|걸어|할래|줘|하고\s*싶)/.test(q) && !/(목록|누구|몇\s*명)/.test(q)) return { kind: 'friendreq', q: q };
    if (/(닉네임|별명|표시\s*이름)/.test(q) && /(바꿔|바꾸|변경|고쳐|으로\s*해|로\s*해)/.test(q)) return { kind: 'nick', q: q, quotes: qs };
    if (/(알림|음소거|뮤트)/.test(q) && /(꺼|끄|켜|켤|끌|해제|음소거|뮤트)/.test(q) && /(방|채팅|챗|친구|님)/.test(q)) return { kind: 'mute', q: q, on: !/(켜|켤|해제)/.test(q) };
    if (/(게시물|게시글|글)/.test(q) && /(올려|써\s*줘|작성|등록|쓰고|써\s*주)/.test(q) && !/(내\s*(?:게시물|글)|목록)/.test(q)) return { kind: 'post', q: q, quotes: qs };
    if (/(보내|전해|남겨|써\s*줘|전달)/.test(q) && (/(채팅|챗|메시지|메세지|DM|디엠|쪽지|말)/i.test(q) || PART.test(b) || /(방에|단톡|그룹)/.test(q)) && !/(읽|확인|있어|안\s*읽)/.test(q)) return { kind: 'send', q: q, quotes: qs };
    // 읽기: Taloric 전용 통로(/connections/siteread)가 묶어 주는 것
    if (/코인/.test(q) && /(내역|흐름|기록|어디서|어디에|뭐로|뭘로|벌었|썼|쓴\s|썼)/.test(q)) return { kind: 'coinlog', q: q };
    if (/(앱|게임)\s*심사|심사\s*(?:중|결과|상태|어떻|됐|현황)/.test(q)) return { kind: 'apps', q: q };
    if (/(접속자|접속\s*중|몇\s*명\s*(?:접속|들어|있)|랭킹|순위|투표|공지|지금\s*사이트)/.test(q) && !/(내\s*순위)/.test(q)) return { kind: 'live', q: q };
    if (!/(채팅|챗|메시지|메세지|대화|친구|게시)/.test(q) && /(할\s*일|해야\s*(?:할|돼|되|해|하)|뭐\s*해야|퀘스트|미션|이번\s*주|한눈에|요약|출석\s*(?:했|안\s*했|됐|상태))/.test(q)) return { kind: 'todo', q: q };
    // 읽기
    if (/(내|나의)\s*(?:코인|계정|프로필|정보|칭호)|계정\s*(?:정보|상태)|프로필/.test(q) && !/\d|바꾸|바꿀|환전|교환|골드|출석/.test(b)) return { kind: 'me', q: q };
    if (/코인/.test(q) && (/(몇|얼마|계산|바꾸면|바꿀|환전|교환|출석|며칠|일째)/.test(q) || /\d/.test(b)) && !/(내\s*코인\s*(?:있|얼마|몇)\s*$)/.test(q)) return { kind: 'calc', q: q };
    if (/(안\s*읽|못\s*읽|새\s*(?:채팅|메시지|메세지)|읽지\s*않)/.test(q) || (/(채팅|챗|메시지|메세지|DM)/i.test(q) && /(왔|있어|있나|확인|목록)/.test(q) && !/(읽어|보여)/.test(q))) return { kind: 'unread', q: q };
    if (/(채팅|챗|메시지|메세지|대화|DM)/i.test(q) && /(읽어|보여|확인|뭐라|무슨|내용|최근)/.test(q)) return { kind: 'chat', q: q };
    if (/친구/.test(q) && /(목록|누구|몇\s*명|있어|보여|알려|확인)/.test(q)) return { kind: 'friends', q: q };
    if (/(내|나의)\s*(?:게시물|게시글|글)/.test(q) || (/(게시물|게시글)/.test(q) && /(목록|보여|확인|알려)/.test(q))) return { kind: 'posts', q: q };
    if (/(내\s*(?:계정|프로필|정보|코인|칭호)|계정\s*(?:정보|상태)|프로필|코인\s*(?:얼마|몇|있)|출석|연속)/.test(q) && ask) return { kind: 'me', q: q };
    return null;
  }

  // "다혜한테 내일 7시에 보자고 보내줘" → { target: '다혜', body: '내일 7시에 보자' }.  따옴표 글이 있으면 그 글이 본문이다.
  var PART = /([0-9A-Za-z가-힣_.\-]{1,20})\s*(?:님께|님에게|님한테|한테|에게|께|님)(?![가-힣])/;
  function sendSlots(q, qs) {
    q = noName(q);
    var t = PART.exec(q), g = !t ? /([0-9A-Za-z가-힣_\-]{1,20}(?:방|단톡|그룹))\s*(?:에게|에|으로|로)?/.exec(q) : null, body = '';
    qs = qs || quotes(q);
    var m = t || g;
    // 따옴표가 둘이고 앞의 것 뒤에 「에·에게·한테」가 붙으면 앞은 받는 곳, 뒤는 글: 내 챗에서 '그룹채팅'에 "명령어 다 짬"이라고 보내줘
    if (qs.length >= 2) {
      var ti = q.indexOf(qs[0]), after = q.slice(ti + qs[0].length + 1, ti + qs[0].length + 8);
      if (/^\s*(?:에게|에|한테|께|으로|로)/.test(after)) return { target: cut(qs[0], 40), body: cut(qs[1], 2000) };
    }
    if (qs.length) body = qs[0];
    else if (m) {
      body = q.slice(q.indexOf(m[0]) + m[0].length).replace(/^\s*(?:서|에서)?\s*/, '');
      body = body.replace(/\s*(?:이?라고|라고|하고|고)?\s*(?:(?:채팅|챗|메시지|메세지|DM|디엠)(?:으로|을|를|로)?\s*)?(?:좀\s*)?(?:보내|전해|남겨|전달|써)\S*\s*$/i, '').trim();
      body = body.replace(/^(?:이라고|라고)\s*/, '').trim();
    }
    return { target: m ? m[1] : '', body: cut(body, 2000) };
  }
  function nameSlot(q) {   // 친구 신청·선물·관리자 대상 이름
    var t = PART.exec(noName(q));
    if (t) return t[1];
    var m = /([0-9A-Za-z가-힣_.\-]{1,20})\s*(?:을|를|이|가)?\s*친구/.exec(String(q || '').replace(/ff\s?777/ig, ' '));
    return m ? m[1] : '';
  }
  // 게시물: 따옴표 둘이면 제목·본문, 하나면 그 글이 본문(제목은 앞부분). 게임 이름이 있으면 그 게시판, 없으면 자유(free)
  var BOARDS = { free: /자유/, stickseum: /스틱(?:세|시)움|stickseum/i, beaconfall: /비콘폴|beaconfall/i, seumarena: /(?:세|스)[움음]\s*아레나|seumarena/i, devlog: /개발\s*일지|devlog/i };
  function postSlots(q, qs) {
    qs = qs || quotes(q);
    var board = 'free', k; for (k in BOARDS) if (BOARDS[k].test(q) && k !== 'devlog') { board = k; break; }
    var title = '', body = '';
    if (qs.length >= 2) { title = qs[0]; body = qs[1]; } else if (qs.length === 1) { body = qs[0]; title = cut(body.split(/[\n.!?。]/)[0], 40).trim(); }
    return { game: board, title: cut(title, 80), body: cut(body, 4000) };
  }
  function nickSlot(q, qs) {
    if (qs && qs.length) return cut(qs[0], 60).trim();
    var m = /([0-9A-Za-z가-힣_.\- ]{1,30}?)\s*(?:으로|로)\s*(?:내\s*)?(?:닉네임|별명)?\s*(?:을|를)?\s*(?:바꿔|바꾸|변경|고쳐|해)/.exec(String(q).replace(/ff\s?777/ig, ' '));
    return m ? m[1].replace(/^(?:내|나의)\s*(?:닉네임|별명)(?:을|를)?\s*/, '').trim() : '';
  }

  // 허브 코인 계산. rates: [{game, unit, per_coin}] (사이트의 ff_coin_rates)
  var GAMEWORD = { stickseum: /스틱(?:세|시)움|stickseum|골드|gold/i, beaconfall: /비콘폴|beaconfall|beacoin|비코인/i, crownenvoy: /크라운\s*엔보이|crownenvoy|\bcc\b/i,
    dummyparty: /더미\s*파티|dummyparty|\bdc\b/i, vowkeep: /보우\s*킵|vowkeep|\bvc\b/i, tumblecrown: /텀블\s*크라운|tumblecrown|\btc\b/i, gatecrash: /게이트\s*크래시|gatecrash|\bgc\b/i };
  function pickRate(q, rates) {
    var found = null;
    (rates || []).forEach(function (r) { if (!found && ((GAMEWORD[r.game] && GAMEWORD[r.game].test(q)) || new RegExp('(^|[^a-z])' + String(r.unit).replace(/[^A-Za-z0-9]/g, '') + '([^a-z]|$)', 'i').test(q))) found = r; });
    return found;
  }
  function dailyTotal(days, startStreak) {   // 하루 10코인, 연속 7일째마다 20코인 더
    var sum = 0, i, s;
    for (i = 0; i < days; i++) { s = startStreak + i; sum += 10 + (s % 7 === 0 ? 20 : 0); }
    return sum;
  }
  function nextStreak(coins, now) {   // 다음에 받을 출석이 연속 며칠째인지
    var t = today(now), y = today((now || Date.now()) - 86400000), c = coins || {};
    if (c.last_day === t) return (c.streak || 0) + 1;   // 오늘은 받았으니 내일부터
    return c.last_day === y ? (c.streak || 0) + 1 : 1;
  }
  function calc(q, rates, coins, now) {
    q = noName(q);
    var days = null, m;
    if ((m = /(\d{1,3})\s*일/.exec(q)) && /출석/.test(q)) days = num(m[1]);
    else if ((m = /(\d{1,2})\s*주/.exec(q)) && /출석/.test(q)) days = num(m[1]) * 7;
    else if (/(일주일|한\s*주)/.test(q) && /출석/.test(q)) days = 7;
    else if (/(한\s*달|한달|30일)/.test(q) && /출석/.test(q)) days = 30;
    else if (/하루/.test(q) && /출석/.test(q)) days = 1;
    if (days) {
      days = Math.min(Math.max(days, 1), 365);
      var from = nextStreak(coins, now), total = dailyTotal(days, from);
      return { kind: 'daily', rows: [['기간', days + '일'], ['시작', from + '일째부터'], ['받는 코인', total + '코인']], lead: days + '일 연속으로 출석하면 ' + total + '코인이에요.' };
    }
    var rate = pickRate(q, rates), n = (/(\d[\d,]*)/.exec(q) || [])[1];
    n = n ? num(n) : 0;
    var coinSide = /(\d[\d,]*)\s*코인/.test(q) || /코인\s*(\d[\d,]*)/.test(q);
    if (rate && n > 0) {
      if (coinSide) { var a = n * rate.per_coin; return { kind: 'ex', rows: [['코인', n + '코인'], ['바꾸면', a + ' ' + rate.unit], ['비율', '1코인 = ' + rate.per_coin + ' ' + rate.unit]], lead: n + '코인은 ' + a + ' ' + rate.unit + '로 바꿀 수 있어요.' }; }
      var c = Math.floor(n / rate.per_coin), rest = n - c * rate.per_coin;
      return { kind: 'ex', rows: [[rate.unit, n + ' ' + rate.unit], ['바꾸면', c + '코인'], ['남는 것', rest + ' ' + rate.unit], ['비율', '1코인 = ' + rate.per_coin + ' ' + rate.unit]], lead: n + ' ' + rate.unit + '는 ' + c + '코인이에요.' + (rest ? ' (' + rest + ' ' + rate.unit + ' 남아요)' : '') };
    }
    if (n > 0 && coinSide && (rates || []).length) {   // 게임을 말하지 않았으면 모두 보여 준다
      return { kind: 'ex', rows: rates.map(function (r) { return [r.unit, n * r.per_coin + ' ' + r.unit]; }), lead: n + '코인으로 바꿀 수 있는 양이에요.' };
    }
    if ((rates || []).length) return { kind: 'rates', rows: rates.map(function (r) { return [r.unit, '1코인 = ' + r.per_coin + ' ' + r.unit]; }), lead: '코인 바꾸는 비율이에요. 하루 출석은 10코인, 연속 7일째마다 20코인을 더 줘요.' };
    return null;
  }

  // ---------- 코인 최적 사용 ----------
  // 사이트 규칙(DB 함수와 같은 값): 출석 10코인, 연속 7일째마다 +20. 퀘스트는 「게임 한 판」5코인이 늘 있고 날마다 둘이 더 뽑힌다(프로토 3, 게시물 3, 3종류 5, 투표 2, 위키 3 → 하나 평균 3.2).
  var Q_LATER = 5 + 2 * ((3 + 3 + 5 + 2 + 3) / 5);   // 퀘스트를 다 하는 날의 평균(11.4코인)
  var ATT_AVG = 10 + 20 / 7;
  // 모자라는 코인(deficit)을 채우는 데 며칠 걸리나. withQ: 퀘스트도 한다. 0 이면 오늘 안에.
  function daysToReach(deficit, c, now, remainQ, withQ, qLater) {
    if (deficit <= 0) return 0;
    var t = today(now), claimed = c && c.last_day === t, s = nextStreak(c || {}, now), got = 0, d, att;
    qLater = qLater == null ? Q_LATER : qLater;
    for (d = 0; d <= 400; d++) {
      att = 0;
      if (!(d === 0 && claimed)) { att = 10 + (s % 7 === 0 ? 20 : 0); s++; }
      got += att + (withQ ? (d === 0 ? remainQ : qLater) : 0);
      if (got >= deficit) return d;
    }
    return 999;
  }
  function whenText(d) { return d === 0 ? '오늘' : d >= 400 ? '아주 오래' : d + '일 뒤'; }
  // items: [{kind:'이모티콘'|'꾸러미'|'아바타', name, price}], quests: [{qid,done,claimed,reward}], rates: [{unit,per_coin}]
  function bestPlan(items, rates, c, quests, now) {
    c = c || {}; quests = quests || [];
    var coins = c.coins || 0, rows = [], t = today(now), claimed = c.last_day === t;
    var attNow = claimed ? 0 : 10 + (nextStreak(c, now) % 7 === 0 ? 20 : 0);
    var readyQ = quests.filter(function (x) { return x.done && !x.claimed; }), openQ = quests.filter(function (x) { return !x.done && !x.claimed; });
    var sumQ = function (a) { return a.reduce(function (n, x) { return n + (x.reward || 0); }, 0); };
    var free = attNow + sumQ(readyQ), remainQ = sumQ(readyQ) + sumQ(openQ);
    if (attNow) rows.push(['오늘 출석', '+' + attNow + '코인 · 바로 받아요']);
    if (readyQ.length) rows.push(['끝난 퀘스트', '+' + sumQ(readyQ) + '코인 · 바로 받아요']);
    if (openQ.length) rows.push(['남은 퀘스트', '+' + sumQ(openQ) + '코인 · 오늘 하면']);
    var perDay = Math.round(ATT_AVG + Q_LATER);
    var list = (items || []).filter(function (x) { return x.price > 0; }).sort(function (a, b) { return a.price - b.price; });
    var buyable = list.filter(function (x) { return x.price <= coins; }), later = list.filter(function (x) { return x.price > coins; });
    buyable.slice(0, 3).concat(later.slice(0, 3)).forEach(function (x) {
      var nm = x.kind + ' · ' + cut(x.name, 16), pay = Math.max(1, Math.ceil(x.price / (ATT_AVG + Q_LATER))) + '일';
      if (x.price <= coins) rows.push([nm, x.price + '코인 · 지금 살 수 있어요 · 본전 ' + pay]);
      else {
        var d1 = daysToReach(x.price - coins, c, now, remainQ, false), d2 = daysToReach(x.price - coins, c, now, remainQ, true);
        rows.push([nm, x.price + '코인 · ' + (d1 === d2 ? whenText(d1) : '출석만 ' + whenText(d1) + ', 퀘스트까지 ' + whenText(d2)) + ' · 본전 ' + pay]);
      }
    });
    if ((rates || []).length) rows.push(['게임 재화로', rates.map(function (r) { return r.unit + ' ' + r.per_coin; }).join(' · ') + ' (1코인당)']);
    var lead;
    if (free) lead = '먼저 오늘 받을 ' + free + '코인부터 받으면 ' + (coins + free) + '코인이 돼요.';
    else lead = '지금 ' + coins + '코인이에요. 하루에 출석과 퀘스트로 평균 ' + perDay + '코인쯤 벌어요.';
    if (list.length) {
      var first = buyable.length ? buyable[0] : later[0];
      lead += buyable.length ? ' 가장 싼 건 ' + cut(first.name, 16) + '(' + first.price + '코인)이에요.' : ' 가장 가까운 건 ' + cut(first.name, 16) + '(' + first.price + '코인)이에요.';
    } else lead += ' 지금 코인으로 살 만한 상점 물건은 없어요.';
    return { rows: rows, lead: lead, perDay: perDay };
  }

  // 하루 쓰기 한도(이 브라우저). 서버도 따로 막는다.
  function quotaKey(uid, now) { return 'taloric.v1.ffW.' + uid + '.' + today(now); }
  function store(k, v) { try { if (v === undefined) return root.localStorage.getItem(k); root.localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 동작 */ } return null; }
  function used(uid, now) { return num(store(quotaKey(uid, now))); }
  function useOne(uid, now) { store(quotaKey(uid, now), String(used(uid, now) + 1)); }

  function same(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
  // 이름으로 사람 하나 찾기. list: [{id, username, display_name}]. 돌려주는 값: {one}|{many:[..]}|{none:true}
  function matchName(list, name) {
    name = String(name || '').trim().replace(/님$/, '');
    if (!name) return { none: true };
    var ex = list.filter(function (p) { return same(p.display_name, name) || same(p.username, name); });
    if (ex.length === 1) return { one: ex[0] };
    if (ex.length > 1) return { many: ex };
    var part = list.filter(function (p) { var n = String(name).toLowerCase(); return String(p.display_name || '').toLowerCase().indexOf(n) === 0 || String(p.username || '').toLowerCase().indexOf(n) === 0; });
    if (part.length === 1) return { one: part[0] };
    return part.length ? { many: part } : { none: true };
  }
  function label(p) { return (p && (p.display_name || p.username)) || '(이름 없음)'; }
  function errText(e) {
    var m = String((e && (e.message || e.details)) || e || '');
    if (/too many|slow down/i.test(m)) return '너무 빨라요. 잠시 뒤에 다시 해 주세요.';
    if (/not friends/i.test(m)) return '친구에게만 할 수 있어요.';
    if (/not enough coins/i.test(m)) return '코인이 모자라요.';
    if (/daily gift limit/i.test(m)) return '오늘 선물 한도(100코인)를 다 썼어요.';
    if (/denied|forbidden|row-level security|permission/i.test(m)) return '이 계정에는 이 일을 할 권한이 없어요.';
    if (/duplicate|unique/i.test(m)) return '이미 있어요.';
    if (/no such user/i.test(m)) return '그런 사용자가 없어요.';
    if (/bad amount/i.test(m)) return '코인 수가 맞지 않아요.';
    if (/check constraint|violates/i.test(m)) return '글자 수나 형식이 맞지 않아요.';
    if (/fetch|network|Failed/i.test(m)) return 'FF777에 닿지 못했어요. 잠시 뒤에 다시 해 주세요.';
    return 'FF777 일을 하지 못했어요. 잠시 뒤에 다시 해 주세요.';
  }

  // ---------- 서버(Supabase, 사용자 토큰) ----------
  function A() { return root.TaloricAuth; }
  function astate() { var a = A(); return a && a.state ? a.state() : { signedIn: false, ff: false }; }
  function sb() { var a = A(); return a && a.client ? a.client() : Promise.reject(new Error('login')); }
  function uidOf(c) { return c.auth.getSession().then(function (r) { return r && r.data && r.data.session ? r.data.session.user.id : ''; }); }
  function ok(r) { if (r && r.error) throw r.error; return r ? r.data : null; }

  var D = {
    profiles: function (c, ids) { ids = ids.filter(Boolean); return ids.length ? c.from('profiles').select('id,username,display_name').in('id', ids).then(ok) : Promise.resolve([]); },
    findProfiles: function (c, name) {
      name = String(name || '').trim().replace(/님$/, '');
      if (!/^[0-9A-Za-z가-힣_.\- ]{1,30}$/.test(name)) return Promise.resolve([]);
      return Promise.all([c.from('profiles').select('id,username,display_name').ilike('username', name).limit(8).then(ok), c.from('profiles').select('id,username,display_name').ilike('display_name', name).limit(8).then(ok)]).then(function (r) {
        var seen = {}, out = []; (r[0] || []).concat(r[1] || []).forEach(function (p) { if (!seen[p.id]) { seen[p.id] = 1; out.push(p); } }); return out;
      });
    },
    friendRows: function (c, me, status) {
      return c.from('friendships').select('id,requester_id,addressee_id,status').eq('status', status).or('requester_id.eq.' + me + ',addressee_id.eq.' + me).limit(200).then(ok);
    },
    friends: function (c, me) {
      return D.friendRows(c, me, 'accepted').then(function (rows) {
        var ids = (rows || []).map(function (r) { return r.requester_id === me ? r.addressee_id : r.requester_id; });
        return D.profiles(c, ids);
      });
    },
    rooms: function (c, me) {
      return c.from('ffc_members').select('room_id,last_read_at,muted').eq('user_id', me).limit(300).then(ok).then(function (mem) {
        mem = mem || []; var ids = mem.map(function (m) { return m.room_id; });
        if (!ids.length) return [];
        return c.from('ffc_rooms').select('id,kind,name,dm_key,last_at,last_text').in('id', ids).order('last_at', { ascending: false }).limit(300).then(ok).then(function (rooms) {
          var by = {}; mem.forEach(function (m) { by[m.room_id] = m; });
          return (rooms || []).map(function (r) { r.last_read_at = by[r.id] && by[r.id].last_read_at; r.muted = !!(by[r.id] && by[r.id].muted); return r; });
        });
      });
    },
    roomTitle: function (room, me, names) {
      if (/^news_/.test(String(room.dm_key || ''))) return 'FF777 소식';
      if (room.kind === 'dm' && room.dm_key) { var other = String(room.dm_key).split('_').filter(function (x) { return x !== me; })[0]; return names[other] || '1:1 대화'; }
      return room.name || '단체방';
    }
  };
  function nameMap(list) { var m = {}; (list || []).forEach(function (p) { m[p.id] = label(p); }); return m; }

  // 이름으로 보낼 곳 정하기: 친구면 1:1, 아니면 내가 들어간 단체방 이름. 돌려주는 값: {room?, dmWith?, title} 또는 {ask: 글} / {err: 글}
  function resolveTarget(c, me, name) {
    return Promise.all([D.friends(c, me), D.rooms(c, me)]).then(function (R) {
      var friends = R[0], rooms = R[1], fm = matchName(friends, name);
      if (fm.one) return { dmWith: fm.one.id, title: label(fm.one) + ' (1:1 대화)', name: label(fm.one) };
      if (fm.many) return { ask: '어느 친구인가요? ' + fm.many.slice(0, 5).map(label).join(', ') };
      var groups = rooms.filter(function (r) { return r.kind !== 'dm' && r.name && (same(r.name, name) || String(r.name).toLowerCase().indexOf(String(name).toLowerCase()) >= 0); });
      if (groups.length === 1) return { room: groups[0].id, title: groups[0].name + ' (단체방)', name: groups[0].name };
      if (groups.length > 1) return { ask: '어느 방인가요? ' + groups.slice(0, 5).map(function (g) { return g.name; }).join(', ') };
      return { err: '"' + cut(name, 20) + '" 이름의 친구나 단체방을 찾지 못했어요.' };
    });
  }
  function roomOf(c, me, target) {
    if (target.room) return Promise.resolve(target.room);
    return c.rpc('ffc_open_dm', { friend: target.dmWith }).then(ok);
  }

  // ---------- 질문에 답하기 ----------
  var L = {
    login: '먼저 로그인해 주세요.', link: 'FF777 계정을 연결해 주세요.', fail: 'FF777에 닿지 못했어요. 잠시 뒤에 다시 해 주세요.',
    limit: '오늘 FF777 쓰기를 다 썼어요. 내일 다시 해 주세요.', notadmin: '관리자 계정에서만 할 수 있어요.',
    nobody: '누구에게 하는 일인지 말해 주세요. 예: 다혜한테', nobody2: '어느 이름인지 말해 주세요.'
  };
  var pending = null;   // 빠진 값을 되물은 뒤 짧은 대답을 이어 붙이기 위한 기억(10분)
  function continuation(q) {
    if (!pending || Date.now() - pending.t > 600000) { pending = null; return null; }
    q = String(q || '').trim();
    if (!q || q.length > 200 || /\n/.test(q)) return null;
    return pending;
  }
  function wants(q) { return !!(classify(q) || continuation(q)); }

  function gate() {
    var s = astate();
    if (!s.signedIn) return { lead: L.login, action: 'login' };
    if (!s.ff) return { lead: L.link, action: 'link' };
    return null;
  }
  var adminCache = null;
  function isAdmin(c, uid) {
    if (adminCache && adminCache.uid === uid && Date.now() - adminCache.t < 300000) return Promise.resolve(adminCache.v);
    return c.rpc('ff_is_admin').then(function (r) { var v = !r.error && r.data === true; adminCache = { uid: uid, v: v, t: Date.now() }; return v; }, function () { return false; });
  }
  function status() {
    var s = astate();
    if (!s.signedIn || !s.ff) return Promise.resolve({ linked: false, name: '', admin: false });
    return sb().then(function (c) { return uidOf(c).then(function (uid) { return isAdmin(c, uid).then(function (adm) { return { linked: true, name: s.name || '', admin: adm }; }); }); }, function () { return { linked: true, name: s.name || '', admin: false }; });
  }

  function answer(q, signal) {
    var c = classify(q), cont = c ? null : continuation(q);
    if (!c && !cont) return Promise.resolve(null);
    if (cont) { c = Object.assign({}, cont.c, { reply: String(q).trim() }); q = cont.q + ' ' + String(q).trim(); pending = null; }
    else pending = null;
    var g = gate(); if (g) return Promise.resolve(g);
    return sb().then(function (cl) {
      return uidOf(cl).then(function (me) {
        if (!me) return { lead: L.login, action: 'login' };
        return dispatch(cl, me, c, q);
      });
    }).catch(function (e) {
      if (signal && signal.aborted) return null;
      return { lead: e && e.message === 'login' ? L.login : errText(e) };
    });
  }
  function ask(c, q, lead) { pending = { c: c, q: q, t: Date.now() }; return { lead: lead }; }

  function dispatch(cl, me, c, q) {
    var k = c.kind;
    if (k === 'me') return readMe(cl, me);
    if (k === 'friends') return readFriends(cl, me);
    if (k === 'unread') return readUnread(cl, me);
    if (k === 'chat') return readChat(cl, me, c, q);
    if (k === 'posts') return readPosts(cl, me);
    if (k === 'calc') return readCalc(cl, me, q);
    if (k === 'best') return readBest(cl, me, q);
    if (k === 'todo' || k === 'coinlog' || k === 'apps' || k === 'live') return readSite(k === 'todo' ? 'today' : k === 'coinlog' ? 'coins' : k);
    if (/^a_/.test(k)) return isAdmin(cl, me).then(function (adm) { return adm ? adminPlan(cl, me, c, q) : { lead: L.notadmin }; });
    return planWrite(cl, me, c, q);
  }

  // ---- 읽기 ----
  // 읽은 값은 상자 없이 답 글에 담는다(별도 카드를 만들지 않는다).
  function info(title, rows, lead) {
    var lines = (rows || []).map(function (r) { return '- ' + r[0] + ': ' + r[1]; });
    return { lead: String(lead || title) + (lines.length ? '\n\n' + lines.join('\n') : ''), card: null, title: title, rows: rows || [] };
  }
  function readMe(cl, me) {
    return Promise.all([cl.from('profiles').select('username,display_name').eq('id', me).maybeSingle().then(ok), cl.from('ff_coins').select('coins,earned,streak,last_day').eq('user_id', me).maybeSingle().then(ok), isAdmin(cl, me)]).then(function (R) {
      var p = R[0] || {}, w = R[1] || { coins: 0, earned: 0, streak: 0 }, claimed = w.last_day === today();
      var rows = [['닉네임', p.display_name || p.username || '-'], ['아이디', p.username || '-'], ['코인', (w.coins || 0) + '코인'], ['지금까지 번 코인', (w.earned || 0) + '코인'], ['연속 출석', (w.streak || 0) + '일' + (claimed ? ' (오늘 받음)' : '')]];
      if (R[2]) rows.push(['관리자', '예']);
      return info('내 FF777 계정', rows, (p.display_name || p.username || '내') + ' 님은 지금 ' + (w.coins || 0) + '코인이 있어요.');
    });
  }
  function readFriends(cl, me) {
    return Promise.all([D.friends(cl, me), D.friendRows(cl, me, 'pending')]).then(function (R) {
      var fr = R[0] || [], pend = (R[1] || []).filter(function (r) { return r.addressee_id === me; });
      return D.profiles(cl, pend.map(function (r) { return r.requester_id; })).then(function (pp) {
        var rows = fr.slice(0, 40).map(function (p) { return [label(p), '@' + p.username]; });
        if (pp.length) rows.push(['받은 친구 신청', pp.map(label).join(', ')]);
        if (!rows.length) return { lead: '아직 친구가 없어요.' };
        return info('친구 ' + fr.length + '명', rows, '친구는 ' + fr.length + '명이에요.' + (pp.length ? ' 받은 신청이 ' + pp.length + '개 있어요.' : ''));
      });
    });
  }
  function readUnread(cl, me) {
    return D.rooms(cl, me).then(function (rooms) {
      var cand = rooms.filter(function (r) { return !r.muted && r.last_at && (!r.last_read_at || r.last_at > r.last_read_at); }).slice(0, 8);
      if (!cand.length) return { lead: '안 읽은 채팅이 없어요.' };
      var dmIds = []; cand.forEach(function (r) { if (r.kind === 'dm' && r.dm_key && !/^news_/.test(r.dm_key)) dmIds.push.apply(dmIds, String(r.dm_key).split('_')); });
      return D.profiles(cl, dmIds.filter(function (x) { return x !== me; })).then(function (pp) {
        var names = nameMap(pp);
        return Promise.all(cand.map(function (r) {
          return cl.from('ffc_msgs').select('id', { count: 'exact', head: true }).eq('room_id', r.id).neq('user_id', me).gt('created_at', r.last_read_at || '1970-01-01T00:00:00Z').then(function (x) { return x && !x.error ? (x.count || 0) : 0; }, function () { return 0; });
        })).then(function (cnt) {
          var rows = [], total = 0;
          cand.forEach(function (r, i) { if (cnt[i] > 0) { rows.push([D.roomTitle(r, me, names), cnt[i] + '개']); total += cnt[i]; } });
          if (!rows.length) return { lead: '안 읽은 채팅이 없어요.' };
          return info('안 읽은 채팅 ' + total + '개', rows, '안 읽은 채팅이 ' + total + '개 있어요.');
        });
      });
    });
  }
  function readChat(cl, me, c, q) {
    var m = /([0-9A-Za-z가-힣_\-]{1,20})\s*(?:와|과|랑|하고|이?랑|의)\s*(?:최근\s*)?(?:채팅|챗|대화|메시지|DM)/i.exec(q.replace(/ff\s?777/ig, ' ')), t = m ? m[1] : (c.reply || nameSlot(q));
    if (!t) return ask(c, q, '어느 친구나 방의 채팅인가요? 이름을 말해 주세요.');
    return resolveTarget(cl, me, t).then(function (tg) {
      if (tg.ask) return ask(c, q, tg.ask);
      if (tg.err) return { lead: tg.err };
      var roomP = tg.room ? Promise.resolve(tg.room) : D.rooms(cl, me).then(function (rooms) {
        var key = [me, tg.dmWith].sort().join('_'), r = rooms.filter(function (x) { return x.dm_key === key; })[0]; return r ? r.id : '';
      });
      return roomP.then(function (rid) {
        if (!rid) return { lead: tg.name + ' 님과는 아직 나눈 대화가 없어요.' };
        return cl.from('ffc_msgs').select('user_id,body,kind,created_at').eq('room_id', rid).order('created_at', { ascending: false }).limit(12).then(ok).then(function (msgs) {
          msgs = (msgs || []).filter(function (m) { return m.kind !== 'del'; }).reverse();
          if (!msgs.length) return { lead: '대화가 비어 있어요.' };
          return D.profiles(cl, msgs.map(function (m) { return m.user_id; })).then(function (pp) {
            var names = nameMap(pp), rows = msgs.map(function (m) { return [m.user_id === me ? '나' : (names[m.user_id] || '상대'), m.kind === 'text' || m.kind === 'ai' ? cut(m.body, 300) : m.kind === 'image' ? '[사진]' : m.kind === 'sticker' ? '[스티커]' : '[' + m.kind + ']']; });
            return info(tg.title.replace(/ \(.*\)$/, '') + ' 최근 대화', rows, tg.name + ' 대화의 최근 ' + rows.length + '개예요.');
          });
        });
      });
    });
  }
  // 내 챗 목록(읽기만): 내가 들어간 방을 최근 순으로. 안 읽은 방은 표시한다. 글은 보내지 않는다.
  function readRooms(cl, me) {
    return D.rooms(cl, me).then(function (rooms) {
      rooms = (rooms || []).slice(0, 15);
      if (!rooms.length) return { lead: '들어가 있는 챗방이 없어요.' };
      var dmIds = []; rooms.forEach(function (r) { if (r.kind === 'dm' && r.dm_key && !/^news_/.test(r.dm_key)) dmIds.push.apply(dmIds, String(r.dm_key).split('_')); });
      return D.profiles(cl, dmIds.filter(function (x) { return x !== me; })).then(function (pp) {
        var names = nameMap(pp), rows = rooms.map(function (r) {
          var unread = !r.muted && r.last_at && (!r.last_read_at || r.last_at > r.last_read_at);
          return [D.roomTitle(r, me, names), (r.last_at ? String(r.last_at).slice(5, 10) + ' · ' : '') + cut(String(r.last_text || '').replace(/\s+/g, ' '), 60) + (unread ? /*i18n-skip*/' · 안 읽음' : '')];
        });
        return info('내 챗 목록', rows, /*i18n-skip*/'챗방이 ' + rooms.length + /*i18n-skip*/'개예요.');
      });
    });
  }
  // 로그인한 내 토큰으로 fn(cl, me)를 부른다. 다른 모듈(js/ffplayer.js)이 같은 문(로그인·연결 확인)을 쓰게 한다.
  function withMe(fn, signal) {
    var g = gate(); if (g) return Promise.resolve(g);
    return sb().then(function (cl) {
      return uidOf(cl).then(function (me) { return me ? fn(cl, me) : { lead: L.login, action: 'login' }; });
    }).catch(function (e) {
      if (signal && signal.aborted) return null;
      return { lead: e && e.message === 'login' ? L.login : errText(e) };
    });
  }
  function readPosts(cl, me) {
    return cl.from('ff_posts').select('id,game,title,created_at').eq('user_id', me).order('created_at', { ascending: false }).limit(10).then(ok).then(function (rows) {
      if (!rows || !rows.length) return { lead: '쓴 게시물이 없어요.' };
      return info('내 게시물', rows.map(function (p) { return [String(p.created_at || '').slice(0, 10), cut(p.title, 60) + ' · ' + p.game]; }), '게시물을 ' + rows.length + '개 찾았어요(최근 10개까지).');
    });
  }
  // ---- Taloric 전용 통로: Worker 가 서비스 키로 묶어 준 "내 것"(읽기만). 토큰은 요청에만 실리고 어디에도 남기지 않는다 ----
  function cfg() { return root.TALORIC_CONFIG || {}; }
  function siteGet(kind) {
    var a = A();
    return (a && a.token ? a.token() : Promise.resolve('')).then(function (t) {
      if (!t) throw new Error('login');
      return root.fetch(String(cfg().knowledgeUrl || '').replace(/\/+$/, '') + '/connections/siteread', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ kind: kind }) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) { return { s: res.status, j: j || {} }; }); }, function () { throw new Error('fetch'); });
    });
  }
  var QNAME = { play: '게임 한 판', proto: '프로토타입 한 판', trio: '게임 3종류 하기', post: '게시물 쓰기', vote: '투표하기', wiki: '위키 보기' };
  var GNAME = { stickseum: 'Stickseum', crownenvoy: 'Crown Envoy', beaconfall: 'Beaconfall', isleport: 'Isleport', vowkeep: 'Vowkeep', dummyparty: 'Dummy Party', tumblecrown: 'Tumblecrown', gatecrash: 'Gatecrash', kitchendefense: 'Kitchen Defense', seumarena: 'SeumArena', hub: '허브', all: '전체' };
  var RNAME = { daily: '출석', streak: '연속 출석 보너스', quest: '퀘스트', exchange: '게임 재화로 바꿈', admin: '운영자가 줌', code: '코드', bet_in: '내기 이김', bet_out: '내기 건 코인', bet_refund: '내기 돌려받음', emote_buy: '이모티콘 샀음', emote_sale: '이모티콘 팔았음', gift_in: '선물 받음', gift_out: '선물 줌' };
  function gname(g) { return GNAME[g] || g; }
  function mins(secs) { var m = Math.round((secs || 0) / 60); return m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60) + '분' : m + '분'; }
  function keys(o) { return Object.keys(o || {}); }
  function siteRows(kind, d) {
    var rows = [], lead = '', title = '';
    if (kind === 'today') {
      title = '오늘 FF777';
      var qs = d.quests || [], open = qs.filter(function (x) { return !x.claimed; }), ready = qs.filter(function (x) { return x.done && !x.claimed; });
      rows.push(['코인', (d.coins || 0) + '코인 · 연속 출석 ' + (d.streak || 0) + '일']);
      rows.push(['출석', d.claimed ? '오늘 받았어요' : '아직 안 받았어요 (+' + (d.daily_next || 10) + '코인)']);
      qs.forEach(function (x) { rows.push([QNAME[x.qid] || x.qid, (x.claimed ? '받았어요' : x.done ? '끝! 보상 받기 +' + x.reward + '코인' : '아직 · +' + x.reward + '코인')]); });
      var nt = d.notes || {}, ncount = keys(nt).reduce(function (a, k) { return a + (nt[k] || 0); }, 0);
      if (ncount) rows.push(['안 읽은 알림', ncount + '개']);
      if (d.friend_requests) rows.push(['받은 친구 신청', d.friend_requests + '개']);
      if (d.grants) rows.push(['받을 선물 코인', d.grants + '건']);
      keys(d.coin_out).forEach(function (g) { rows.push([gname(g) + ' 바꾼 재화 안 받음', d.coin_out[g]]); });
      var pd = d.play_days || {}, pg = keys(pd).sort(function (a, b) { return pd[b] - pd[a]; });
      if (pg.length) rows.push(['이번 주 논 날', pg.map(function (g) { return gname(g) + ' ' + pd[g] + '일'; }).join(', ')]);
      var pt = d.playtime || {}, ptg = keys(pt).sort(function (a, b) { return pt[b] - pt[a]; }).slice(0, 3);
      if (ptg.length) rows.push(['많이 한 게임(전체)', ptg.map(function (g) { return gname(g) + ' ' + mins(pt[g]); }).join(', ')]);
      var ach = d.ach || {}, ag = keys(ach).filter(function (g) { return ach[g][0] < ach[g][1]; }).sort(function (a, b) { return (ach[b][0] / ach[b][1]) - (ach[a][0] / ach[a][1]); }).slice(0, 2);
      if (ag.length) rows.push(['도전과제 가장 가까운 것', ag.map(function (g) { return gname(g) + ' ' + ach[g][0] + '/' + ach[g][1]; }).join(', ')]);
      var todo = [];
      if (!d.claimed) todo.push('출석');
      if (ready.length) todo.push('퀘스트 보상 ' + ready.length + '개');
      var left = open.length - ready.length;
      lead = todo.length ? '오늘 받을 게 있어요: ' + todo.join(', ') + '.' : (left > 0 ? '받을 건 다 받았어요. 퀘스트 ' + left + '개가 남았어요.' : '오늘 할 일은 다 했어요.');
    } else if (kind === 'coins') {
      title = '코인 내역 (30일)';
      (d.by_reason || []).forEach(function (r) { rows.push([RNAME[r.reason] || r.reason, (r.sum > 0 ? '+' : '') + r.sum + '코인 · ' + r.n + '번' + (r.sum7 ? ' (이번 주 ' + (r.sum7 > 0 ? '+' : '') + r.sum7 + ')' : '')]); });
      rows.push(['지금 코인', (d.coins || 0) + '코인']);
      lead = '30일 동안 ' + (d.in30 || 0) + '코인이 들어오고 ' + Math.abs(d.out30 || 0) + '코인이 나갔어요.';
      if (!(d.by_reason || []).length) lead = '30일 동안 코인 움직임이 없어요.';
    } else if (kind === 'apps') {
      title = '내 앱 심사';
      var ST = { pending: '심사 중', approved: '승인됨', rejected: '거절됨', withdrawn: '철회함' };
      (d.apps || []).forEach(function (a) {
        var st = a.stats || {}, o = st.open || st.view || st.play || null;
        rows.push([cut(a.name, 40), (ST[a.status] || a.status) + (a.status === 'rejected' && a.reason ? ' · ' + cut(a.reason, 80) : '') + (a.has_edit ? ' · 고침 심사 중' : '') + (o ? ' · 이번 주 ' + o.last7 + '번 열림' : '') + (a.rating ? ' · 별점 ' + a.rating + ' (' + a.reviews + ')' : '')]);
      });
      lead = rows.length ? '올린 앱이 ' + rows.length + '개예요.' : '올린 앱이 없어요.';
    } else {
      title = '지금 FF777';
      var on = d.online || {};
      rows.push(['접속자', (on.all || 0) + '명' + (keys(on).filter(function (k) { return k !== 'all' && on[k] > 0; }).length ? ' (' + keys(on).filter(function (k) { return k !== 'all' && on[k] > 0; }).map(function (k) { return gname(k) + ' ' + on[k]; }).join(', ') + ')' : '')]);
      (d.announce || []).slice(0, 3).forEach(function (a) { rows.push(['소식', cut(a.body, 120)]); });
      (d.polls || []).slice(0, 3).forEach(function (p) { rows.push(['투표', cut(p.q, 100)]); });
      var top = d.top || {};
      keys(top).forEach(function (g) { rows.push([gname(g) + ' 랭킹', top[g].map(function (x, i) { return (i + 1) + '. ' + x.name + ' ' + x.points; }).join(' · ')]); });
      lead = (on.all || 0) + '명이 접속해 있어요.';
    }
    return { title: title, rows: rows, lead: lead };
  }
  function readSite(kind) {
    return siteGet(kind).then(function (r) {
      if (r.s === 401) return { lead: L.login, action: 'login' };
      if (r.j.error === 'unlinked') return { lead: L.link, action: 'link' };
      if (r.s === 429) return { lead: '너무 빨라요. 잠시 뒤에 다시 해 주세요.' };
      if (r.s !== 200 || !r.j.data) return { lead: L.fail };
      var v = siteRows(kind, r.j.data);
      if (!v.rows.length) return { lead: v.lead };
      return info(v.title, v.rows, v.lead);
    });
  }

  function readCalc(cl, me, q) {
    return Promise.all([cl.from('ff_coin_rates').select('game,unit,per_coin').eq('active', true).then(ok), cl.from('ff_coins').select('coins,earned,streak,last_day').eq('user_id', me).maybeSingle().then(ok)]).then(function (R) {
      var r = calc(q, R[0] || [], R[1] || {});
      if (!r) return { lead: '계산할 값을 못 찾았어요. 예: 스틱세움 골드 1000은 몇 코인?' };
      return info('코인 계산', r.rows, r.lead);
    });
  }

  function readBest(cl, me) {
    var one = function (p) { return p.then(ok, function () { return null; }); };   // 한 군데가 막혀도 나머지로 답한다
    return Promise.all([
      cl.from('ff_coins').select('coins,earned,streak,last_day').eq('user_id', me).maybeSingle().then(ok),
      cl.from('ff_coin_rates').select('game,unit,per_coin').eq('active', true).then(ok),
      one(cl.from('ffc_emotes').select('id,name,price,owner,listed,deleted').eq('listed', true).limit(60)),
      one(cl.from('ffc_emote_packs').select('id,name,price,owner,listed').eq('listed', true).limit(60)),
      one(cl.from('ffc_emote_own').select('emote_id').eq('user_id', me)),
      one(cl.from('ffc_pack_own').select('pack_id').eq('user_id', me)),
      one(cl.from('ff_avatar_items').select('id,kind,price').eq('kind', 'coin').limit(100)),
      one(cl.from('ff_avatar_own').select('avatar_id').eq('user_id', me)),
      cl.rpc('ff_quest_status').then(function (r) { return r.error || !Array.isArray(r.data) ? [] : r.data; }, function () { return []; })
    ]).then(function (R) {
      var c = R[0] || { coins: 0 }, items = [], own = {}, i;
      (R[4] || []).forEach(function (x) { own['e' + x.emote_id] = 1; }); (R[5] || []).forEach(function (x) { own['p' + x.pack_id] = 1; }); (R[7] || []).forEach(function (x) { own['a' + x.avatar_id] = 1; });
      (R[2] || []).forEach(function (e) { if (!e.deleted && e.owner !== me && !own['e' + e.id]) items.push({ kind: '이모티콘', name: e.name || '이름 없음', price: e.price || 0 }); });
      (R[3] || []).forEach(function (p) { if (p.owner !== me && !own['p' + p.id]) items.push({ kind: '꾸러미', name: p.name || '이름 없음', price: p.price || 0 }); });
      (R[6] || []).forEach(function (a) { if (!own['a' + a.id]) items.push({ kind: '아바타', name: a.id, price: a.price || 0 }); });
      var plan = bestPlan(items, R[1] || [], c, R[8] || [], Date.now());
      return info('코인 쓰는 법', plan.rows, plan.lead);
    });
  }

  // ---- 쓰기: 계획(카드) 만들기 ----
  // 카드 하나 = {type:'act', title, tag, rows, danger, run: () => Promise<{msg, record?}>}
  function limitHit(me, adm) { return !adm && used(me) >= DAY_LIMIT; }
  function act(spec) { return { lead: spec.lead, card: Object.assign({ type: 'act' }, spec.card) }; }

  function planWrite(cl, me, c, q) {
    return isAdmin(cl, me).then(function (adm) {
      if (limitHit(me, adm)) return { lead: L.limit };
      var k = c.kind;
      if (k === 'send') return planSend(cl, me, c, q);
      if (k === 'friendreq') return planFriend(cl, me, c, q);
      if (k === 'accept') return planAccept(cl, me, c, q);
      if (k === 'post') return planPost(cl, me, c, q);
      if (k === 'nick') return planNick(cl, me, c, q);
      if (k === 'mute') return planMute(cl, me, c, q);
      if (k === 'gift') return planGift(cl, me, c, q);
      if (k === 'daily') return planDaily(cl, me);
      if (k === 'quest') return planQuest(cl, me);
      return { lead: L.fail };
    });
  }
  function planDaily(cl, me) {
    return cl.from('ff_coins').select('coins,streak,last_day').eq('user_id', me).maybeSingle().then(ok).then(function (w) {
      w = w || {};
      if (w.last_day === today()) return { lead: '오늘 출석은 이미 받았어요. 코인은 ' + (w.coins || 0) + '코인이에요.' };
      var n = nextStreak(w), amt = 10 + (n % 7 === 0 ? 20 : 0);
      return { lead: '이렇게 받을게요.', card: { type: 'act', title: '출석 받기', rows: [['받는 코인', amt + '코인'], ['연속', n + '일째']], label: '받기', undoable: false,
        run: function () { return cl.rpc('ff_coin_daily').then(ok).then(function (rows) { var r = Array.isArray(rows) ? rows[0] : rows; r = r || {}; return { msg: r.got ? r.got + '코인을 받았어요. 코인은 ' + r.coins + '코인이에요.' : '오늘 출석은 이미 받았어요.', record: { kind: 'ffsite.daily', label: 'FF777 출석을 받았어요', after: { got: r.got || 0 } } }; }); } } };
    });
  }
  function planQuest(cl, me) {
    return siteGet('today').then(function (r) {
      if (r.j.error === 'unlinked') return { lead: L.link, action: 'link' };
      if (r.s !== 200 || !r.j.data) return { lead: L.fail };
      var ready = (r.j.data.quests || []).filter(function (x) { return x.done && !x.claimed; });
      if (!ready.length) return { lead: '받을 퀘스트 보상이 없어요.' };
      var sum = ready.reduce(function (a, x) { return a + x.reward; }, 0);
      return { lead: '이렇게 받을게요.', card: { type: 'act', title: '퀘스트 보상 받기', rows: ready.map(function (x) { return [QNAME[x.qid] || x.qid, '+' + x.reward + '코인']; }).concat([['합계', sum + '코인']]), label: '받기', undoable: false,
        run: function () {
          var got = 0;
          return ready.reduce(function (p, x) { return p.then(function () { return cl.rpc('ff_quest_claim', { p_qid: x.qid }).then(ok).then(function (rows) { var o = Array.isArray(rows) ? rows[0] : rows; got += (o && o.got) || 0; }); }); }, Promise.resolve())
            .then(function () { return { msg: got + '코인을 받았어요.', record: { kind: 'ffsite.quest', label: 'FF777 퀘스트 보상을 받았어요', after: { got: got } } }; });
        } } };
    });
  }
  function planSend(cl, me, c, q) {
    var s = sendSlots(q, c.quotes), tname = c.reply && !s.target ? c.reply : s.target, body = s.body;
    if (!tname && !c.reply) return ask(c, q, L.nobody);
    if (!body) return ask(Object.assign({}, c, { target: tname }), q, '무슨 글을 보낼까요? 따옴표 안에 적어 주세요.');
    return resolveTarget(cl, me, tname).then(function (tg) {
      if (tg.ask) return ask(c, q, tg.ask);
      if (tg.err) return { lead: tg.err };
      return { lead: '이렇게 보낼게요. 아직 아무에게도 보내지 않았어요.', card: { type: 'act', title: '챗 보내기', rows: [['받는 곳', tg.title], ['보내는 사람', '나'], ['글', body]], label: '보내기', undoable: true,
        run: function () {
          return roomOf(cl, me, tg).then(function (rid) {
            return cl.from('ffc_msgs').insert({ room_id: rid, user_id: me, body: body, kind: 'text' }).select('id').single().then(ok).then(function (row) {
              return { msg: tg.room ? tg.name + ' 방에 보냈어요.' : tg.name + ' 님에게 보냈어요.', record: { kind: 'ffsite.chat_send', label: 'FF777 챗을 보냈어요: ' + tg.name, after: { mid: row.id } } };
            });
          });
        } } };
    });
  }
  function planFriend(cl, me, c, q) {
    var name = c.reply || nameSlot(q); if (!name) return ask(c, q, L.nobody2);
    return Promise.all([D.findProfiles(cl, name), D.friendRows(cl, me, 'accepted'), D.friendRows(cl, me, 'pending')]).then(function (R) {
      var m = matchName(R[0].filter(function (p) { return p.id !== me; }), name);
      if (m.many) return ask(c, q, '어느 분인가요? ' + m.many.slice(0, 5).map(function (p) { return label(p) + '(@' + p.username + ')'; }).join(', '));
      if (!m.one) return { lead: '"' + cut(name, 20) + '" 이름의 사용자를 찾지 못했어요.' };
      var t = m.one, rel = R[1].concat(R[2]).filter(function (r) { return r.requester_id === t.id || r.addressee_id === t.id; })[0];
      if (rel) return { lead: rel.status === 'accepted' ? label(t) + ' 님과는 이미 친구예요.' : (rel.requester_id === me ? '이미 신청을 보냈어요.' : label(t) + ' 님이 보낸 신청이 있어요. "친구 신청 수락해 줘"라고 말해 주세요.') };
      return { lead: '이렇게 신청할게요.', card: { type: 'act', title: '친구 신청', rows: [['받는 사람', label(t) + ' (@' + t.username + ')']], label: '신청하기', undoable: true,
        run: function () { return cl.from('friendships').insert({ requester_id: me, addressee_id: t.id, status: 'pending' }).select('id').single().then(ok).then(function (row) { return { msg: label(t) + ' 님에게 친구 신청을 보냈어요.', record: { kind: 'ffsite.friend_request', label: 'FF777 친구 신청: ' + label(t), after: { id: row.id } } }; }); } } };
    });
  }
  function planAccept(cl, me, c, q) {
    return D.friendRows(cl, me, 'pending').then(function (rows) {
      rows = rows.filter(function (r) { return r.addressee_id === me; });
      if (!rows.length) return { lead: '받은 친구 신청이 없어요.' };
      return D.profiles(cl, rows.map(function (r) { return r.requester_id; })).then(function (pp) {
        var name = c.reply || nameSlot(q), pick = rows;
        if (name) { var m = matchName(pp, name); if (m.one) pick = rows.filter(function (r) { return r.requester_id === m.one.id; }); else if (m.many) pick = rows.filter(function (r) { return m.many.some(function (p) { return p.id === r.requester_id; }); }); }
        if (pick.length !== 1) return ask(c, q, '누구의 신청을 받을까요? ' + pp.slice(0, 6).map(label).join(', '));
        var who = pp.filter(function (p) { return p.id === pick[0].requester_id; })[0], rid = pick[0].id;
        return { lead: '이렇게 받을게요.', card: { type: 'act', title: '친구 신청 받기', rows: [['보낸 사람', label(who) + ' (@' + (who && who.username) + ')']], label: '받기', undoable: false,
          run: function () { return cl.from('friendships').update({ status: 'accepted' }).eq('id', rid).eq('addressee_id', me).select('id').then(ok).then(function (r) { if (!r || !r.length) throw new Error('denied'); return { msg: label(who) + ' 님과 친구가 됐어요.', record: { kind: 'ffsite.friend_accept', label: 'FF777 친구 신청을 받았어요: ' + label(who), after: { id: rid } } }; }); } } };
      });
    });
  }
  function planPost(cl, me, c, q) {
    var s = postSlots(q, c.quotes);
    if (c.reply && !s.body) s = postSlots(q, [c.reply]);
    if (!s.body) return ask(c, q, '게시물 글을 따옴표 안에 적어 주세요. 제목과 글을 따옴표 둘로 적으면 나눠서 올려요.');
    if (!s.title) s.title = cut(s.body, 40);
    return { lead: '이렇게 올릴게요. 아직 올리지 않았어요.', card: { type: 'act', title: '게시물 올리기', rows: [['게시판', s.game === 'free' ? '자유' : s.game], ['제목', s.title], ['글', s.body]], label: '올리기', undoable: true,
      run: function () { return cl.from('ff_posts').insert({ user_id: me, game: s.game, title: s.title, body: s.body }).select('id').single().then(ok).then(function (row) { return { msg: '게시물을 올렸어요.', record: { kind: 'ffsite.post_create', label: 'FF777 게시물을 올렸어요: ' + cut(s.title, 40), after: { id: row.id } } }; }); } } };
  }
  function planNick(cl, me, c, q) {
    var nn = c.reply || nickSlot(q, c.quotes);
    if (!nn) return ask(c, q, '바꿀 닉네임을 따옴표 안에 적어 주세요.');
    if (Array.from(nn).length > 15) return { lead: '닉네임은 15자까지예요.' };
    return cl.from('profiles').select('display_name,username').eq('id', me).maybeSingle().then(ok).then(function (p) {
      var cur = (p && p.display_name) || ''; if (same(cur, nn)) return { lead: '이미 그 닉네임이에요.' };
      return { lead: '이렇게 바꿀게요.', card: { type: 'act', title: '닉네임 바꾸기', tag: '되돌릴 수 있어요', rows: [['지금', cur || '(없음)'], ['바꿀 것', nn]], label: '바꾸기', undoable: true,
        run: function () { return cl.from('profiles').update({ display_name: nn }).eq('id', me).select('id').then(ok).then(function (r) { if (!r || !r.length) throw new Error('denied'); return { msg: '닉네임을 "' + nn + '"으로 바꿨어요.', afterRun: refreshProfile, record: { kind: 'ffsite.nick', label: 'FF777 닉네임을 바꿨어요: ' + nn, after: { before: cur, after: nn } } }; }); } } };
    });
  }
  function planMute(cl, me, c, q) {
    var t = c.reply || sendSlots(q, []).target || nameSlot(q); if (!t) return ask(c, q, '어느 친구나 방의 알림인가요?');
    return resolveTarget(cl, me, t).then(function (tg) {
      if (tg.ask) return ask(c, q, tg.ask); if (tg.err) return { lead: tg.err };
      return D.rooms(cl, me).then(function (rooms) {
        var key = tg.dmWith ? [me, tg.dmWith].sort().join('_') : '', room = tg.room ? tg.room : (rooms.filter(function (x) { return x.dm_key === key; })[0] || {}).id;
        if (!room) return { lead: '아직 나눈 대화가 없어요.' };
        var on = !!c.on;
        return { lead: '이렇게 바꿀게요.', card: { type: 'act', title: on ? '알림 끄기' : '알림 켜기', tag: '되돌릴 수 있어요', rows: [['대상', tg.title]], label: on ? '끄기' : '켜기', undoable: true,
          run: function () { return cl.from('ffc_members').update({ muted: on }).eq('room_id', room).eq('user_id', me).select('room_id').then(ok).then(function (r) { if (!r || !r.length) throw new Error('denied'); return { msg: tg.name + ' 알림을 ' + (on ? '껐어요' : '켰어요') + '.', record: { kind: 'ffsite.mute', label: 'FF777 알림을 ' + (on ? '껐어요' : '켰어요') + ': ' + tg.name, after: { room: room, was: !on } } }; }); } } };
      });
    });
  }
  function planGift(cl, me, c, q) {
    var name = c.reply || nameSlot(q), n = c.amount || 0;
    if (!name) return ask(c, q, L.nobody);
    if (n < 1 || n > 100) return { lead: '선물은 한 번에 1~100코인까지예요.' };
    return D.friends(cl, me).then(function (fr) {
      var m = matchName(fr, name);
      if (m.many) return ask(c, q, '어느 친구인가요? ' + m.many.slice(0, 5).map(label).join(', '));
      if (!m.one) return { lead: '친구 중에 "' + cut(name, 20) + '"을 찾지 못했어요. 코인 선물은 친구에게만 할 수 있어요.' };
      var t = m.one;
      return { lead: '이렇게 선물할게요. 보낸 코인은 돌려받을 수 없어요.', card: { type: 'act', title: '코인 선물', tag: '되돌릴 수 없어요', rows: [['받는 친구', label(t)], ['코인', n + '코인']], label: '선물하기', undoable: false, focusCancel: true,
        run: function () { return cl.rpc('ff_coin_gift', { p_to: t.id, p_coins: n }).then(ok).then(function (left) { return { msg: label(t) + ' 님에게 ' + n + '코인을 선물했어요. 남은 코인은 ' + left + '코인이에요.', record: { kind: 'ffsite.coin_gift', label: 'FF777 코인을 선물했어요: ' + label(t) + ' ' + n + '코인', after: { to: t.id, n: n } } }; }); } } };
    });
  }

  // ---- 관리자(빨강 카드, 처음 포커스는 「취소」) ----
  function adminPlan(cl, me, c, q) {
    var name = c.reply || nameSlot(q), k = c.kind, qs = c.quotes || [];
    if (k === 'a_news') {
      var text = qs[0] || c.reply || ''; if (!text) return ask(c, q, '올릴 소식 글을 따옴표 안에 적어 주세요.');
      return { lead: '이렇게 올릴게요. 올리면 모든 이용자의 소식방에 들어가요.', card: { type: 'act', danger: true, title: '소식 올리기', tag: '되돌릴 수 없어요', rows: [['글', cut(text, 2000)], ['받는 곳', '모든 FF777 이용자의 소식방']], label: '올리기', undoable: false,
        run: function () { return cl.rpc('ff_news_post', { msg: cut(text, 2000) }).then(ok).then(function (n) { return { msg: '소식을 ' + n + '개 방에 올렸어요.', record: { kind: 'ffsite.admin', label: 'FF777 소식을 올렸어요', after: { rooms: n } } }; }); } } };
    }
    if (!name) return ask(c, q, L.nobody2);
    return D.findProfiles(cl, name).then(function (list) {
      var m = matchName(list, name);
      if (m.many) return ask(c, q, '어느 분인가요? ' + m.many.slice(0, 5).map(function (p) { return label(p) + '(@' + p.username + ')'; }).join(', '));
      if (!m.one) return { lead: '"' + cut(name, 20) + '" 이름의 사용자를 찾지 못했어요.' };
      var t = m.one, who = label(t) + ' (@' + t.username + ')';
      if (k === 'a_coin') {
        var n = c.amount; if (!(n >= 1 && n <= 100000)) return { lead: '코인은 한 번에 1~100000까지 줄 수 있어요.' };
        var note = cut(qs[0] || '', 100);
        return { lead: '이렇게 줄게요. 준 코인은 되돌릴 수 없어요.', card: { type: 'act', danger: true, title: '코인 주기 (관리자)', tag: '되돌릴 수 없어요', rows: [['받는 사람', who], ['코인', n + '코인'], ['메시지', note]], label: '코인 주기', undoable: false,
          run: function () { return cl.rpc('ff_coin_give', { p_user: t.id, p_amount: n, p_msg: note }).then(ok).then(function (bal) { return { msg: label(t) + ' 님에게 ' + n + '코인을 줬어요. 그분의 코인은 ' + bal + '코인이에요.', record: { kind: 'ffsite.admin', label: 'FF777 코인을 줬어요: ' + label(t) + ' ' + n + '코인', after: { to: t.id, n: n } } }; }); } } };
      }
      var title = cut(qs[0] || '', 12);
      var clear = !title && /(지워|없애|뺏|삭제)/.test(q);
      if (!title && !clear) return ask(Object.assign({}, c, { reply: name }), q, '줄 칭호를 따옴표 안에 적어 주세요(12자까지).');
      return { lead: clear ? '이렇게 지울게요.' : '이렇게 줄게요.', card: { type: 'act', danger: true, title: '칭호 주기 (관리자)', tag: '되돌릴 수 없어요', rows: [['대상', who], ['칭호', clear ? '(지움)' : title]], label: clear ? '칭호 지우기' : '칭호 주기', undoable: false,
        run: function () { return cl.rpc('ff_title_give', { p_user: t.id, p_title: clear ? '' : title }).then(ok).then(function () { return { msg: clear ? label(t) + ' 님의 칭호를 지웠어요.' : label(t) + ' 님에게 칭호 "' + title + '"를 줬어요.', record: { kind: 'ffsite.admin', label: 'FF777 칭호: ' + label(t) + ' ' + (clear ? '(지움)' : title), after: { to: t.id } } }; }); } } };
    });
  }

  function refreshProfile() { var a = A(); if (a && a.recheck) { try { a.recheck(); } catch (e) { /* 화면 이름은 다음에 갱신 */ } } }

  // ---------- 화면 ----------
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function dl(rows) {
    var d = el('dl', 'gh-dl');
    rows.forEach(function (r) { if (r[1] == null || r[1] === '') return; d.appendChild(el('dt', null, r[0])); var dd = el('dd', null, String(r[1])); if (r[2]) dd.className = r[2]; d.appendChild(dd); });
    return d;
  }
  function head(card, title, tag, danger) {
    var h = el('div', 'cc-head'); h.appendChild(el('span', 'cc-chip' + (danger ? ' unk' : ''), 'FF777')); h.appendChild(el('span', 'cc-title', title)); if (tag) h.appendChild(el('span', 'cc-tag', tag));
    card.appendChild(h);
  }
  function record(r) { var Act = root.TaloricActions; if (Act && Act.record && r) { try { Act.record(r); } catch (e) { /* 기록이 안 돼도 일은 끝났다 */ } } }

  function build(spec) {
    var card = el('div', 'calc-card gh-card' + (spec.danger ? ' ff-danger' : '')), body = el('div', 'cc-sec');
    head(card, spec.title, spec.tag || '', spec.danger);
    function out(text, bad) { var p = el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    body.appendChild(dl(spec.rows || []));
    if (spec.type === 'info') { card.appendChild(body); return { el: card, focus: null }; }
    var br = el('div', 'gh-btns'), go = el('button', 'btn' + (spec.danger ? ' danger' : ' pri'), spec.label || '확인'), no = el('button', 'btn', '취소');
    go.type = no.type = 'button'; br.appendChild(go); br.appendChild(no); body.appendChild(br);
    no.addEventListener('click', function () { br.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = '하는 중…';
      Promise.resolve(spec.run()).then(function (r) {
        br.remove(); out((r && r.msg) || '했어요.');
        bump();
        if (r && r.record) record(r.record);
        if (r && r.afterRun) r.afterRun();
      }, function (e) { br.remove(); out(errText(e), true); });
    });
    card.appendChild(body);
    return { el: card, focus: spec.danger || spec.focusCancel ? no : null };   // 되돌릴 수 없는 일은 처음 포커스가 「취소」
  }
  function bump() {   // 쓰기 한 번을 센다(관리자는 세지 않는다)
    sb().then(uidOf).then(function (u) { if (u && !(adminCache && adminCache.uid === u && adminCache.v)) useOne(u); }, function () { /* 세지 못해도 일은 끝났다 */ });
  }
  function attach(node, spec) {
    if (!node || !spec) return null;
    var b = build(spec), bubble = node.querySelector(':scope > .bubble');
    if (bubble && bubble.nextSibling) node.insertBefore(b.el, bubble.nextSibling); else node.appendChild(b.el);
    if (b.focus) { try { b.focus.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    return b.el;
  }

  // 답 아래 단추 하나. action: 'login'(로그인 안 함) | 'link'(Google 등 FF777 계정이 아닌 계정으로 들어와 있음: FF777 계정으로 바꿔 들어간다)
  var ACT_LABEL = { login: '로그인', link: 'FF777 계정 연결' };
  var resumeFn = null;
  function attachAction(node, action, again) {
    if (!node || !ACT_LABEL[action] || node.querySelector(':scope > .coach-act')) return null;
    var row = el('div', 'coach-act'), btn = el('button', 'btn', ACT_LABEL[action]); btn.type = 'button';
    row.appendChild(btn);
    btn.addEventListener('click', function () {
      resumeFn = again || null;
      var Lg = root.TaloricLogin, a = A();
      var open = function () { if (Lg && Lg.open) Lg.open({ resume: 'ff777', reason: 'FF777 계정으로 로그인하면 쓸 수 있어요.' }); };
      if (action === 'link' && a && a.logout) a.logout().then(open, open); else open();
    });
    node.appendChild(row);
    return row;
  }
  if (root.TaloricLogin && root.TaloricLogin.onResume) root.TaloricLogin.onResume('ff777', function () { var f = resumeFn; resumeFn = null; if (f) f(); });

  // ---------- 활동 기록의 되돌리기 ----------
  (function reg() {
    var Act = root.TaloricActions; if (!Act || !Act.register) return;
    function withDb(fn) { return sb().then(function (c) { return uidOf(c).then(function (me) { return fn(c, me); }); }); }
    function chk(r) { if (r && r.error) throw new Error(errText(r.error)); return r; }
    function need(e, k) { var a = e && e.after; if (!a || a[k] == null) throw new Error('되돌릴 내용이 없어요.'); return a; }
    Act.register('ffsite.chat_send', { undo: function (e) { var a = need(e, 'mid'); return withDb(function (c) { return c.rpc('ffc_unsend', { mid: a.mid }).then(chk); }); } });
    Act.register('ffsite.friend_request', { undo: function (e) { var a = need(e, 'id'); return withDb(function (c, me) { return c.from('friendships').delete().eq('id', a.id).eq('requester_id', me).eq('status', 'pending').then(chk); }); } });
    Act.register('ffsite.post_create', { undo: function (e) { var a = need(e, 'id'); return withDb(function (c, me) { return c.from('ff_posts').delete().eq('id', a.id).eq('user_id', me).then(chk); }); } });
    Act.register('ffsite.nick', { undo: function (e) { var a = need(e, 'after'); return withDb(function (c, me) { return c.from('profiles').update({ display_name: a.before || null }).eq('id', me).then(chk).then(refreshProfile); }); } });
    Act.register('ffsite.mute', { undo: function (e) { var a = need(e, 'room'); return withDb(function (c, me) { return c.from('ffc_members').update({ muted: !!a.was }).eq('room_id', a.room).eq('user_id', me).then(chk); }); } });
  })();

  var api = { classify: classify, wants: wants, answer: answer, attach: attach, build: build, attachAction: attachAction, status: status, calc: calc, bestPlan: bestPlan, daysToReach: daysToReach, dailyTotal: dailyTotal, nextStreak: nextStreak,
    _reset: function () { adminCache = null; pending = null; }, readRooms: readRooms, withMe: withMe, sendSlots: sendSlots, postSlots: postSlots, nickSlot: nickSlot, matchName: matchName, quotes: quotes, errText: errText, today: today, DAY_LIMIT: DAY_LIMIT };
  root.TaloricFF777 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
