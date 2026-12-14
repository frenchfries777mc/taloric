/* 사이트 안 동작 명령 (TaloricBrowserActions)
   "다크 모드로 바꿔 줘", "이 링크 새 탭에서 열어 줘", "답 복사해 줘"처럼 웹 페이지가 스스로 할 수 있는 동작만 한다.
   - 정해 둔 목록(ACTIONS)에 있는 동작만 한다. 말에서 뽑는 것은 목록의 이름과 값(다크/라이트, 글자 단계, 주소)뿐이고, 글을 코드나 주소 그대로 실행하지 않는다.
   - 판단은 전부 이 기기에서 하는 간단한 규칙이다. AI를 부르지 않아서 돈이 들지 않는다.
   - 동작은 반드시 카드의 [실행]을 눌러야 시작한다(누른 그 순간 바로 실행해서, 새 탭 열기 같은 "클릭이 있어야 하는 일"도 브라우저가 막지 않는다).
     예외는 읽기 멈추기뿐이다(멈추는 일은 위험이 없다).
   - 주소는 http, https 만 열고(아이디·비밀번호가 들어간 주소, javascript: 같은 것은 버린다), 열리는 곳이 어디인지 카드에 먼저 보여 준다.
   - 화면 모양(테마, 글자 크기)은 활동 기록(js/actions.js)에 남겨서 "되돌리기"가 된다. 나머지는 되돌릴 것이 없다.
   - 못 하는 일(다른 탭 닫기, 탭 목록 보기, 다른 사이트 조작, 클릭 없는 팝업)은 하는 척하지 않고 못 한다고 답한다.
   화면에 넣는 글은 전부 textContent 로만 넣는다. 순수 함수(parse, prepare, safeLink 등)는 Node 에서도 돌아간다(test/browser-actions.test.js). */
(function (root) {
  'use strict';

  var KEY = 'taloric.v1.browseract';

  // ---- 설정(기본은 켜짐: 카드를 눌러야만 실행되므로 켜 두어도 안전하다) ----
  function enabled() { try { return root.localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
  function setEnabled(v) { try { root.localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }

  // ---- 말 다듬기와 명령인지 가리기 ----
  function squash(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  var URL_RE = /https?:\/\/[^\s)'"<>]+/ig;
  var REQ = /(줘|주세요|주라|줄래|줄 수 있|해라|하자|해\s*봐|부탁|할래|하세요|해요|해주)/;
  var QUEST = /([?？]\s*$)|(어떻게|뭐야|뭔가요|무엇|왜\s|인가요|있나요|되나요|돼요|할까|일까|인지|건가요)/;
  var BARE_END = /(바꿔|바꿔라|바꾸자|전환|변경|켜|켜라|해|해라|열어|보여|가|으로|로|모드|테마|탭|창|복사|멈춰|그만)$/;
  // 명령으로 볼지: 부탁하는 말투가 있거나, 아주 짧게 동작만 말한 경우. 물음("어떻게 해?")은 AI 에게 맡긴다.
  function isCmd(t) {
    if (/(방법|하는\s*법|어떻게|이유|원리|뭐가|차이)/.test(t)) return false;   // "바꾸는 방법 알려줘"는 동작이 아니라 설명을 바라는 말
    var req = REQ.test(t);
    if (QUEST.test(t) && !req) return false;
    return req || (t.length <= 24 && BARE_END.test(t.replace(/[.!~]+$/, '')));
  }

  // ---- 주소 검사: http, https 만. 아이디·비밀번호, 공백, 제어문자, 너무 긴 주소는 버린다 ----
  function safeLink(u) {
    var s = String(u == null ? '' : u).trim();
    if (!s || s.length > 2000 || /[\u0000- \u007f"<>\\^`{|}]/.test(s)) return '';
    if (!/^https?:\/\//i.test(s)) return '';
    var p; try { p = new URL(s); } catch (e) { return ''; }
    if ((p.protocol !== 'http:' && p.protocol !== 'https:') || !p.hostname || p.username || p.password) return '';
    return p.href;
  }
  function sameSite(href, origin) {
    var p; try { p = new URL(href); } catch (e) { return false; }
    return (!!origin && p.origin === origin) || (p.protocol === 'https:' && /^(www\.)?frenchfries777\.com$/i.test(p.hostname));
  }
  function showUrl(href) {
    var p; try { p = new URL(href); } catch (e) { return String(href).slice(0, 80); }
    var s = p.host + (p.pathname === '/' ? '' : p.pathname) + p.search;
    return s.length > 80 ? s.slice(0, 79) + '…' : s;
  }
  function urlsIn(text) {
    var out = [], m, seen = {};
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(String(text || ''))) && out.length < 20) {
      var u = safeLink(m[0].replace(/[.,;:!?]+$/, ''));
      if (u && !seen[u]) { seen[u] = 1; out.push(u); }
    }
    return out;
  }

  // ---- 규칙 ----
  var THEME_WORD = /(모드|테마|화면|배경|색상?|dark|light)/i;
  var DARK = /(다크|어둡게|어두운|어둠|검은|검정|야간|밤\s*(모드|화면)|dark)/i;
  var LIGHT = /(라이트|밝게|밝은|밝히|밝고|환하|환한|하얀|흰\s*(배경|화면)|주간|light)/i;
  var SYSTEM = /(시스템|기기|운영체제|자동)\s*(설정|모드|테마)?\s*(에|으로|따라|맞춰)/;
  var TOGGLE = /(반대로|뒤집|토글|다른\s*(모드|테마)로)/;
  var FONT_WORD = /(글자|글씨|폰트|font|텍스트\s*크기)/i;
  var LINK_VERB = /(열어|열기|열래|띄워|이동|가\s*줘|가줘|가봐|가자|들어가|방문|보여\s*줘|보여줘)/;
  var NOT_LINK = /(요약|분석|설명|번역|읽고|읽어|정리|감시|지켜|알림|알려|내용|뭐야|무슨)/;
  var QUOTED = /["“”'‘’「『]([^"“”'‘’」』]{1,2000})["“”'‘’」』]/;
  var FILE_WORD = /(파일|폴더|문서|\.[A-Za-z0-9]{1,5}\b)/;
  var OPEN_V = /(열어|열기|띄워|보여|켜\s*줘|켜줘|들어가|가\s*줘|가줘|이동)/;

  var HELP = '사이트 안에서 이런 동작을 할 수 있어요. 말씀하시면 먼저 카드로 무엇을 할지 보여 드리고, [실행]을 눌러야 실행돼요.\n\n' +
    '- 화면: 다크·라이트 모드 바꾸기, 글자 크기 바꾸기 (되돌리기 가능)\n' +
    '- 링크를 새 탭에서 열기 (http, https 주소만), 이 사이트 안에서 이동\n' +
    '- 설정, 내 기억, 감시와 예약, 폴더, 활동 기록 창 열기, 새 대화 시작\n' +
    '- 맨 위나 맨 아래로 스크롤, 전체 화면 켜기·끄기\n' +
    '- 답 복사하기, 답이나 대화를 파일로 내려받기, 공유 창 열기\n' +
    '- 답을 소리 내어 읽기 ("읽기 멈춰"로 멈춤), 알림 허용하고 테스트 알림 보내기\n\n' +
    '브라우저 규칙상 웹 페이지가 못 하는 일: 다른 탭 닫기나 탭 목록 보기, 다른 사이트 조작, 클릭 없이 팝업 열기. 이런 건 시도하지 않아요.';
  var NOPE = '그건 웹 페이지가 할 수 없는 일이에요. 브라우저가 개인정보를 지키려고, 사이트가 다른 탭을 닫거나 탭 목록을 보거나 다른 사이트를 조작하거나 클릭 없이 팝업을 띄우는 것을 막아 놓았어요.\n\n' +
    '대신 이 사이트 안에서는 링크를 새 탭으로 열기, 설정·기억·감시 창 열기, 다크 모드와 글자 크기 바꾸기, 복사, 내려받기 같은 일을 할 수 있어요. "브라우저에서 뭐 할 수 있어?"라고 물어보세요.';

  // 말 한 줄 → 동작. 해당이 없으면 null. 돌려주는 값: {kind:'act', type, ...값} 또는 {kind:'info', text}
  function parse(text) {
    var raw = String(text == null ? '' : text), t = squash(raw);
    var bare = t.replace(URL_RE, ' ').replace(/\s+/g, ' ').trim();
    if (!t || bare.length > 120 || t.length > 2200) return null;
    var cmd = isCmd(bare), urls = urlsIn(t);
    var m;

    // 웹 페이지가 못 하는 일은 못 한다고 알려 준다(명령일 때만. "탭 닫는 방법이 뭐야?" 같은 물음은 AI 가 답한다)
    if (cmd && (/(다른|모든|열린|나머지|전체|이)\s*(탭|창)/.test(bare) && /(닫|종료|끄|꺼|목록|몇\s*개|알려|보여)/.test(bare)
      || /(탭|창|브라우저)\s*(을|를)?\s*(다|전부|모두)?\s*(닫|종료)/.test(bare) || /탭\s*목록/.test(bare) || /브라우저\s*(종료|꺼|끄)/.test(bare)
      || /(다른|외부)\s*(사이트|웹사이트)[^.]*(조작|제어|클릭|로그인|입력)/.test(bare)
      || /(자동으로|알아서|몰래|클릭\s*없이)[^.]*(팝업|새\s*탭)/.test(bare))) return { kind: 'info', text: NOPE };

    // 읽기 멈추기: 멈추는 일은 위험이 없어서 카드 없이 바로
    if (/(읽기|읽는\s*(거|것)|낭독|음성|소리)[^.]{0,6}(멈춰|중지|그만|꺼|끄)|그만\s*읽/.test(bare) && !FILE_WORD.test(bare)) return { kind: 'act', type: 'stop' };

    // 글자 크기
    if (cmd && FONT_WORD.test(bare)) {
      var up = /(크게|키워|키우|커지게|확대|더\s*크|늘려|bigger|larger)/i.test(bare), down = /(작게|줄여|줄이|작아지게|축소|더\s*작|smaller)/i.test(bare);
      if (/(제일|가장|최대|아주|엄청|매우)\s*(크게|키워)/.test(bare)) return { kind: 'act', type: 'font', mode: 'max' };
      if (/(제일|가장|최소|아주|엄청|매우)\s*(작게|줄여)/.test(bare)) return { kind: 'act', type: 'font', mode: 'min' };
      if (up && !down) return { kind: 'act', type: 'font', mode: 'up' };
      if (down && !up) return { kind: 'act', type: 'font', mode: 'down' };
      if (/(기본|보통|원래|디폴트|표준)/.test(bare)) return { kind: 'act', type: 'font', mode: 'reset' };
    }

    // 다크·라이트 모드
    if (cmd && THEME_WORD.test(bare) && !FONT_WORD.test(bare)) {
      var d = DARK.test(bare), l = LIGHT.test(bare), changeV = /(바꿔|바꾸|전환|변경|해\s*줘|해줘|해주|하고\s*싶|으로|로\s*해|켜|설정|맞춰|돌려|쓸래|보고\s*싶|보여|모드$|테마$)/.test(bare);
      if (changeV && d !== l) return { kind: 'act', type: 'theme', value: d ? 'dark' : 'light' };
      if (changeV && !d && !l && SYSTEM.test(bare)) return { kind: 'act', type: 'theme', value: 'system' };
      if (changeV && !d && !l && TOGGLE.test(bare)) return { kind: 'act', type: 'theme', value: 'toggle' };
    }

    // 복사
    if (cmd && /복사/.test(bare) && !/붙여\s*넣/.test(bare) && !FILE_WORD.test(bare.replace(URL_RE, ''))) {
      if (urls.length) return { kind: 'act', type: 'copy', target: 'text', text: urls[0] };
      var q = QUOTED.exec(bare);
      if (q) return { kind: 'act', type: 'copy', target: 'text', text: q[1].trim() };
      if (/(링크|주소)/.test(bare)) return { kind: 'act', type: 'copy', target: 'link' };
      if (/(내|제)\s*(질문|말|메시지)/.test(bare)) return { kind: 'act', type: 'copy', target: 'question' };
      return { kind: 'act', type: 'copy', target: 'answer' };
    }

    // 내려받기: 파일을 "만들어 달라"는 부탁은 큰 작업 확인과 AI 가 맡는다
    if (cmd && /(다운로드|내려\s*받|다운\s*받)/.test(bare) && !/(만들|작성|써\s*줘|써줘|생성)/.test(bare)) {
      return { kind: 'act', type: 'download', scope: /(대화|전체|지금까지)/.test(bare) ? 'chat' : 'answer', ext: /(\.?txt|텍스트)/i.test(bare) ? 'txt' : 'md' };
    }

    // 링크 열기
    if (cmd && !NOT_LINK.test(bare)) {
      var self = /(이\s*탭|현재\s*탭|지금\s*탭|여기서|이\s*창)/.test(bare), where = self ? 'self' : 'tab';
      if (urls.length && LINK_VERB.test(bare)) return { kind: 'act', type: 'link', url: urls[0], where: where, from: 'text' };
      if (!urls.length && /(링크|주소|출처|사이트|페이지|위키)/.test(bare) && (LINK_VERB.test(bare) || /새\s*탭/.test(bare))) return { kind: 'act', type: 'link', url: null, where: where, from: 'answer' };
      if (!urls.length && /새\s*탭|새\s*창/.test(bare) && /(열어|띄워|만들|줘)/.test(bare)) return { kind: 'act', type: 'link', url: null, where: 'tab', from: 'site' };
    }

    // 스크롤
    if (cmd && (m = /(맨|제일|가장|끝|꼭대기|바닥|처음)/.exec(bare)) && /(스크롤|올려|내려|가\s*줘|가줘|이동|올라|내려가|보여)/.test(bare)) {
      if (/(위|꼭대기|처음|top)/i.test(bare)) return { kind: 'act', type: 'scroll', to: 'top' };
      if (/(아래|밑|바닥|끝|bottom)/i.test(bare)) return { kind: 'act', type: 'scroll', to: 'bottom' };
    }

    // 소리 내어 읽기: 파일이나 폴더를 읽어 달라는 부탁(폴더 도구)과 겹치지 않게, 소리·음성·낭독이나 "답을 읽어"처럼 분명할 때만
    if (cmd && !FILE_WORD.test(bare) && (/(소리|음성|낭독|tts)/i.test(bare) && /(읽|내줘|내어|들려|말해)/.test(bare) || /(답변?|대답|응답|방금|위\s*(내용|글|답)|이\s*(답|내용|글))\s*(을|를|좀)?\s*읽어/.test(bare))) {
      return { kind: 'act', type: 'speak' };
    }

    // 알림 허용·시험(감시를 만드는 말은 큰 작업 확인이 맡는다)
    if (cmd && /알림/.test(bare) && /(허용|권한|테스트|시험|띄워|보내\s*봐|확인해)/.test(bare) && !urls.length && !/(감시|지켜)/.test(bare)) return { kind: 'act', type: 'notify' };

    // 전체 화면
    if (cmd && /(전체\s*화면|풀\s*스크린|fullscreen)/i.test(bare) && /(켜|해|으로|들어|가|나가|끄|꺼|종료|해제|벗어|열어|보여|바꿔|원래|닫)/.test(bare)) {
      return { kind: 'act', type: 'fullscreen', mode: /(나가|끄|꺼|종료|해제|벗어|원래|닫)/.test(bare) ? 'exit' : 'enter' };
    }

    // 공유 창
    if (cmd && /공유/.test(bare) && !FILE_WORD.test(bare) && /(해\s*줘|해줘|해주|하고\s*싶|할래|창|시트|보내)/.test(bare)) return { kind: 'act', type: 'share' };

    // 새 대화
    if (cmd && /(새\s*대화|새로운\s*대화|대화\s*새로)/.test(bare) && /(시작|열어|만들|해\s*줘|해줘|줘|하자)/.test(bare)) return { kind: 'act', type: 'newchat' };

    // 이 사이트 안의 창 열기
    if (cmd && OPEN_V.test(bare)) {
      if (/활동\s*기록/.test(bare)) return { kind: 'act', type: 'panel', target: 'activity' };
      if (/(화면|테마|글자)\s*설정/.test(bare)) return { kind: 'act', type: 'panel', target: 'look' };
      if (/설정/.test(bare)) return { kind: 'act', type: 'panel', target: 'settings' };
      if (/(내\s*기억|기억\s*(창|화면|목록|관리|패널)|메모리\s*(창|화면))/.test(bare)) return { kind: 'act', type: 'panel', target: 'memory' };
      if (/감시\s*(창|화면|패널|목록)/.test(bare)) return { kind: 'act', type: 'panel', target: 'watch' };
      if (/폴더\s*(연결\s*)?(창|화면|패널)/.test(bare)) return { kind: 'act', type: 'panel', target: 'folder' };
      if (/(팝업|창|윈도우)/.test(bare) && /(열어|띄워)/.test(bare)) return { kind: 'info', text: '어떤 창을 열까요? 설정, 내 기억, 감시와 예약, 폴더, 활동 기록 창을 열 수 있어요. 예: "설정 열어 줘". 클릭 없이 저절로 뜨는 팝업은 브라우저가 막아서 만들지 않아요.' };
    }

    // 무엇을 할 수 있는지 묻는 말
    if (/(할\s*수\s*있(어|나|니|을까)|가능(해|한가|할까)|되나요|돼\?|돼요\?|될까)/.test(bare) &&
        /(탭|팝업|브라우저|새\s*창|전체\s*화면|스크롤|다크\s*모드|사이트\s*안)/.test(bare)) return { kind: 'info', text: HELP };
    return null;
  }

  // ---- 대화에서 이전 답, 질문, 링크를 뽑는다 ----
  function contextOf(messages, current) {
    var ms = (messages || []).filter(function (m) { return m && m !== current; });
    var bots = ms.filter(function (m) { return m.role === 'bot' && !m.ba && m.text; });
    var users = ms.filter(function (m) { return m.role === 'user' && m.text; });
    var lb = bots[bots.length - 1] || null, lu = users[users.length - 1] || null, urls = [], seen = {};
    function add(u) { u = safeLink(u); if (u && !seen[u] && urls.length < 8) { seen[u] = 1; urls.push(u); } }
    if (lb) { (lb.sources || []).forEach(function (s) { add(s && s.url); }); urlsIn(lb.text).forEach(add); }
    return { answer: lb ? String(lb.text) : '', question: lu ? String(lu.text) : '', urls: urls,
      chat: ms.filter(function (m) { return !m.ba && m.text; }).map(function (m) { return { role: m.role, text: String(m.text) }; }) };
  }

  // ---- 카드로 보여 줄 내용 ----
  var THEME_L = { dark: '어둡게', light: '밝게', system: '기기 설정 따라' };
  var SIZES = ['s', 'm', 'l', 'xl'], SIZE_L = { s: '작게', m: '보통', l: '크게', xl: '아주 크게' };
  var PANEL_L = { settings: '설정 창', activity: '설정의 활동 기록', look: '설정의 화면(테마, 글자 크기)', memory: '내 기억', watch: '감시와 예약', folder: '폴더 연결' };
  var SPEAK_MAX = 3000, COPY_MAX = 20000, SHARE_MAX = 4000;

  // 말 속 글(마크다운)에서 읽을 글만
  function plain(s) {
    return String(s || '').replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, ' ')
      .replace(/^\s*[-+*]\s+/gm, '').replace(/[*_`#>|~]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function clipText(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) : s; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function stamp(d) { d = d || new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()); }
  function chatText(chat) { return (chat || []).map(function (m) { return (m.role === 'user' ? '## 나\n' : '## Taloric\n') + m.text; }).join('\n\n'); }

  // 동작 → {info} 또는 {card, plan}. env: {theme:{theme,resolved}, size, supports, origin, selfUrl, ctx}
  function prepare(a, env) {
    env = env || {}; var sup = env.supports || {}, ctx = env.ctx || { answer: '', question: '', urls: [], chat: [] };
    var T = env.theme || { theme: 'dark', resolved: 'dark' }, size = SIZES.indexOf(env.size) >= 0 ? env.size : 'm';
    if (!a) return null;
    if (a.kind === 'info') return { info: a.text };
    function card(title, quote, desc, okLabel, more) { var c = { title: title, quote: quote, desc: desc, okLabel: okLabel || '실행' }; if (more) for (var k in more) c[k] = more[k]; return c; }
    var UNDO = ' 하고 나면 "되돌리기"를 누를 수 있어요.';
    switch (a.type) {
      case 'theme': {
        var to = a.value === 'toggle' ? (T.resolved === 'dark' ? 'light' : 'dark') : a.value;
        if (T.theme === to) return { info: '이미 "' + THEME_L[to] + '" 화면이에요.' };
        return { card: card('화면 모양 바꾸기', '테마를 "' + THEME_L[to] + '"로 바꿔요', '이 브라우저에만 저장돼요.' + UNDO, '바꾸기'), plan: { type: 'theme', value: to, from: T.theme } };
      }
      case 'font': {
        var i = SIZES.indexOf(size), j = a.mode === 'up' ? Math.min(3, i + 1) : a.mode === 'down' ? Math.max(0, i - 1) : a.mode === 'max' ? 3 : a.mode === 'min' ? 0 : 1;
        if (j === i) return { info: a.mode === 'up' || a.mode === 'max' ? '이미 가장 큰 글자 크기예요.' : a.mode === 'down' || a.mode === 'min' ? '이미 가장 작은 글자 크기예요.' : '이미 보통 글자 크기예요.' };
        return { card: card('글자 크기 바꾸기', '글자 크기를 "' + SIZE_L[SIZES[i]] + '"에서 "' + SIZE_L[SIZES[j]] + '"(으)로 바꿔요', '이 브라우저에만 저장돼요.' + UNDO, '바꾸기'), plan: { type: 'font', value: SIZES[j], from: SIZES[i] } };
      }
      case 'link': {
        var cands = [], note = '';
        if (a.from === 'site') {
          var me = safeLink(env.selfUrl);
          if (!me) return { info: '이 사이트의 주소를 알 수 없어서 새 탭을 열 수 없어요.' };
          return { card: card('새 탭 열기', '새 탭에서 Taloric을 열어요: ' + showUrl(me), '지금 대화는 이 탭에 그대로 있어요. 브라우저가 팝업을 막고 있으면 열리지 않을 수 있어요.', '새 탭 열기'), plan: { type: 'link', url: me, where: 'tab' } };
        }
        if (a.from === 'text') cands = [safeLink(a.url)].filter(Boolean);
        else { cands = (ctx.urls || []).filter(Boolean); note = '직전 답에 있던 링크예요. '; }
        if (!cands.length) return { info: a.from === 'text' ? '열 수 없는 주소예요. http:// 나 https:// 로 시작하는 주소만 열 수 있어요.' : '직전 대화에서 열 링크를 찾지 못했어요. 주소를 붙여 넣어서 다시 말씀해 주세요.' };
        var where = a.where === 'self' && sameSite(cands[0], env.origin) ? 'self' : 'tab';
        if (a.where === 'self' && where === 'tab') note += '이 탭에서는 이 사이트 안의 주소만 열 수 있어서 새 탭으로 열어요. ';
        var warn = /xn--/i.test(cands[0]) ? '주소에 특수 문자 도메인(xn--)이 들어 있으니 잘 확인해 주세요. ' : '';
        var d = (where === 'self' ? '이 탭이 그 주소로 바뀌어요(대화는 저장돼 있어요). ' : '새 탭에서 열려요. Taloric이 아닌 다른 사이트일 수 있어요. ') + note + warn;
        var more = cands.length > 1 ? { choices: cands.slice(0, 5).map(function (u) { return { value: u, label: showUrl(u) }; }) } : null;
        return { card: card(where === 'self' ? '이 탭에서 이동' : '새 탭에서 열기', (where === 'self' ? '이동: ' : '새 탭: ') + showUrl(cands[0]) + (cands.length > 1 ? ' 외 ' + (cands.length - 1) + '개' : ''), d.trim(), '열기', more), plan: { type: 'link', url: cands[0], where: where, cands: cands.slice(0, 5) } };
      }
      case 'scroll': return { card: card('스크롤', a.to === 'top' ? '대화의 맨 위로 올라가요' : '대화의 맨 아래로 내려가요', '', '이동'), plan: { type: 'scroll', to: a.to } };
      case 'copy': {
        var txt = a.target === 'text' ? a.text : a.target === 'question' ? ctx.question : a.target === 'link' ? (ctx.urls || [])[0] : ctx.answer;
        txt = clipText(String(txt || '').trim(), COPY_MAX);
        if (!txt) return { info: a.target === 'link' ? '복사할 링크가 직전 답에 없어요.' : '복사할 내용이 아직 없어요. 먼저 질문을 해 주세요.' };
        var pv = squash(txt).slice(0, 60) + (squash(txt).length > 60 ? '…' : '');
        return { card: card('클립보드에 복사', '복사할 내용: ' + pv, (a.target === 'answer' ? '직전 답 전체(' + txt.length + '자)를 복사해요.' : a.target === 'question' ? '직전에 보낸 내 말을 복사해요.' : '') , '복사'), plan: { type: 'copy', text: txt } };
      }
      case 'download': {
        var body = a.scope === 'chat' ? chatText(ctx.chat) : String(ctx.answer || '').trim();
        if (!body) return { info: '내려받을 내용이 아직 없어요.' };
        var fname = 'taloric-' + (a.scope === 'chat' ? 'chat-' : 'answer-') + stamp(env.now) + '.' + a.ext;
        return { card: card('파일로 내려받기', fname + ' (' + body.length + '자)', '이 기기의 다운로드 폴더에 저장돼요. 서버로는 보내지 않아요.', '내려받기'), plan: { type: 'download', name: fname, text: clipText(body, 400000) } };
      }
      case 'speak': {
        if (!sup.speech) return { info: '이 브라우저는 읽어 주기(음성 합성)를 지원하지 않아요.' };
        var sp = plain(ctx.answer); if (!sp) return { info: '읽어 줄 답이 아직 없어요.' };
        return { card: card('소리 내어 읽기', '직전 답을 읽어요' + (sp.length > SPEAK_MAX ? ' (앞 ' + SPEAK_MAX + '자까지)' : ''), '소리가 나니 주변을 확인해 주세요. 멈추려면 "읽기 멈춰"라고 말씀해 주세요.', '읽기'), plan: { type: 'speak', text: clipText(sp, SPEAK_MAX) } };
      }
      case 'stop': return { immediate: true, plan: { type: 'stop' } };
      case 'notify': {
        if (!sup.notify) return { info: '이 브라우저는 알림을 지원하지 않아요.' };
        if (env.notifyPerm === 'denied') return { info: '이 사이트의 알림이 브라우저에서 차단돼 있어요. 주소창 왼쪽의 자물쇠(사이트 설정)에서 알림을 "허용"으로 바꾼 뒤 다시 말씀해 주세요.' };
        return { card: card('알림 허용하고 시험하기', env.notifyPerm === 'granted' ? '시험 알림을 한 번 보내요' : '브라우저가 알림 허용을 물어봐요. 허용하면 시험 알림을 한 번 보내요', '이 사이트가 알림을 보낼 수 있게 돼요. 언제든 브라우저의 사이트 설정에서 끌 수 있어요.', '진행'), plan: { type: 'notify' } };
      }
      case 'fullscreen': {
        if (!sup.fullscreen) return { info: '이 브라우저는 전체 화면 켜기를 지원하지 않아요. 아이폰 사파리가 그래요.' };
        if (a.mode === 'exit' && !env.isFull) return { info: '지금은 전체 화면이 아니에요.' };
        if (a.mode === 'enter' && env.isFull) return { info: '이미 전체 화면이에요. 끄려면 "전체 화면 꺼 줘"라고 말씀해 주세요.' };
        return { card: card('전체 화면', a.mode === 'exit' ? '전체 화면을 끝내요' : '전체 화면으로 바꿔요', a.mode === 'exit' ? '' : 'Esc 키로 언제든 나올 수 있어요.', a.mode === 'exit' ? '끝내기' : '전체 화면'), plan: { type: 'fullscreen', mode: a.mode } };
      }
      case 'share': {
        if (!sup.share) return { info: '이 브라우저는 공유 창을 지원하지 않아요. 대신 "답 복사해 줘"라고 하면 복사해 드려요.' };
        var sh = clipText(String(ctx.answer || '').trim(), SHARE_MAX);
        if (!sh) return { info: '공유할 답이 아직 없어요.' };
        return { card: card('공유 창 열기', '직전 답(' + sh.length + '자)을 공유해요', '기기의 공유 창이 열리고, 보낼 곳은 직접 고르게 돼요.', '공유'), plan: { type: 'share', text: sh } };
      }
      case 'newchat': return { card: card('새 대화', '새 대화를 시작해요', '지금 대화는 왼쪽 목록에 그대로 남아요.', '시작'), plan: { type: 'newchat' } };
      case 'panel': return { card: card('창 열기', PANEL_L[a.target] + ' 창을 열어요', '', '열기'), plan: { type: 'panel', target: a.target } };
    }
    return null;
  }

  var pure = { parse: parse, prepare: prepare, contextOf: contextOf, safeLink: safeLink, sameSite: sameSite, showUrl: showUrl, urlsIn: urlsIn, isCmd: isCmd, plain: plain, chatText: chatText,
    enabled: enabled, setEnabled: setEnabled, KEY: KEY, HELP: HELP, NOPE: NOPE, SIZES: SIZES };
  if (!root.document) { if (typeof module !== 'undefined' && module.exports) module.exports = pure; return; }

  // ======================= 브라우저 쪽 =======================
  var doc = root.document, Act = root.TaloricActions, Theme = root.TaloricTheme;
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function supports() {
    var nav = root.navigator || {}, de = doc.documentElement;
    return { speech: !!(root.speechSynthesis && root.SpeechSynthesisUtterance), notify: typeof root.Notification !== 'undefined', share: typeof nav.share === 'function',
      fullscreen: !!(doc.fullscreenEnabled && de && de.requestFullscreen) };
  }
  function isFull() { return !!doc.fullscreenElement; }
  function env(ctx) {
    var loc = root.location || {};
    return { theme: Theme ? Theme.state() : null, size: Theme ? Theme.state().size : 'm', supports: supports(), origin: loc.origin, selfUrl: loc.origin && loc.pathname ? loc.origin + loc.pathname : '',
      notifyPerm: typeof root.Notification !== 'undefined' ? root.Notification.permission : 'denied', isFull: isFull(), ctx: ctx, now: new Date() };
  }

  // ---- 실행: 카드의 [실행]을 누른 그 순간(클릭 안)에 불린다. 돌려주는 값은 Promise<{ok, text}> ----
  function copyText(s) {
    var nav = root.navigator;
    function legacy() {
      var ta = el('textarea'); ta.value = s; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      doc.body.appendChild(ta); ta.select();
      var ok = false; try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      return ok ? Promise.resolve() : Promise.reject(new Error('copy'));
    }
    if (nav && nav.clipboard && nav.clipboard.writeText) return nav.clipboard.writeText(s).catch(legacy);
    return legacy();
  }
  function viaAction(kind, label, before, after, fn) {
    if (Act && Act.run) return Act.run({ kind: kind, label: label, before: before, after: after, act: fn }).then(function (r) { return !r || !r.cancelled; });
    fn(); return Promise.resolve(true);
  }

  function exec(plan, opts, host) {
    opts = opts || {}; host = host || {};
    var p = plan || {};
    try {
      switch (p.type) {
        case 'theme': {
          if (!Theme || Theme.THEMES.indexOf(p.value) < 0) return Promise.resolve({ ok: false, text: '화면을 바꾸지 못했어요.' });
          return viaAction('ui.theme', '화면 테마를 "' + THEME_L[p.value] + '"로 바꿈', { v: p.from }, { v: p.value }, function () { Theme.setTheme(p.value); })
            .then(function () { return { ok: true, text: '화면을 "' + THEME_L[p.value] + '"로 바꿨어요. 아래 알림의 "되돌리기"로 돌릴 수 있어요.' }; });
        }
        case 'font': {
          if (!Theme || SIZES.indexOf(p.value) < 0) return Promise.resolve({ ok: false, text: '글자 크기를 바꾸지 못했어요.' });
          return viaAction('ui.fontsize', '글자 크기를 "' + SIZE_L[p.value] + '"(으)로 바꿈', { v: p.from }, { v: p.value }, function () { Theme.setSize(p.value); })
            .then(function () { return { ok: true, text: '글자 크기를 "' + SIZE_L[p.value] + '"(으)로 바꿨어요. 아래 알림의 "되돌리기"로 돌릴 수 있어요.' }; });
        }
        case 'link': {
          var u = safeLink(opts.choice || p.url);   // 한 번 더 검사한다(카드의 선택값도 목록 안에 있어야 한다)
          if (opts.choice && (p.cands || []).indexOf(u) < 0) u = '';
          if (!u) return Promise.resolve({ ok: false, text: '열 수 없는 주소예요.' });
          var origin = root.location && root.location.origin;
          if (p.where === 'self' && sameSite(u, origin)) { root.location.assign(u); return Promise.resolve({ ok: true, text: '이 탭을 그 주소로 옮겼어요: ' + showUrl(u) }); }
          var a = el('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.hidden = true;
          doc.body.appendChild(a); a.click(); a.remove();
          return Promise.resolve({ ok: true, text: '새 탭에서 열도록 했어요: ' + showUrl(u) + ' 열리지 않으면 브라우저의 팝업 차단을 확인해 주세요.' });
        }
        case 'scroll': if (host.scroll) host.scroll(p.to); return Promise.resolve({ ok: true, text: p.to === 'top' ? '맨 위로 올라갔어요.' : '맨 아래로 내려갔어요.' });
        case 'copy': return copyText(p.text).then(function () { return { ok: true, text: '복사했어요.' }; }, function () { return { ok: false, text: '복사하지 못했어요. 브라우저가 클립보드 쓰기를 막았을 수 있어요.' }; });
        case 'download': {
          var blob = new Blob([p.text], { type: 'text/plain;charset=utf-8' }), url = root.URL.createObjectURL(blob), x = el('a');
          x.href = url; x.download = String(p.name || 'taloric.txt').replace(/[^A-Za-z0-9._-]/g, '_'); x.rel = 'noopener'; x.hidden = true;
          doc.body.appendChild(x); x.click(); x.remove();
          root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 4000);
          return Promise.resolve({ ok: true, text: '내려받기를 시작했어요: ' + x.download });
        }
        case 'speak': {
          var ss = root.speechSynthesis; ss.cancel();
          var ut = new root.SpeechSynthesisUtterance(p.text); ut.lang = 'ko-KR';
          try { var vs = ss.getVoices() || []; for (var i = 0; i < vs.length; i++) if (/^ko/i.test(vs[i].lang)) { ut.voice = vs[i]; break; } } catch (e) { /* 목소리를 못 고르면 기본값 */ }
          ss.speak(ut);
          return Promise.resolve({ ok: true, text: '읽기 시작했어요. 멈추려면 "읽기 멈춰"라고 말씀해 주세요.' });
        }
        case 'stop': {
          var had = !!(root.speechSynthesis && (root.speechSynthesis.speaking || root.speechSynthesis.pending));
          if (root.speechSynthesis) root.speechSynthesis.cancel();
          return Promise.resolve({ ok: true, text: had ? '읽기를 멈췄어요.' : '지금 읽고 있는 것은 없어요.' });
        }
        case 'notify': {
          var N = root.Notification;
          var show = function () {
            try { new N('Taloric', { body: '알림이 잘 켜졌어요. 이 알림은 시험용이에요.', tag: 'taloric-test' }); return { ok: true, text: '시험 알림을 보냈어요. 안 보이면 기기의 방해 금지 모드나 브라우저 알림 설정을 확인해 주세요.' }; }
            catch (e) { return { ok: false, text: '이 기기의 브라우저에서는 이 방식의 알림을 띄울 수 없어요.' }; }
          };
          if (N.permission === 'granted') return Promise.resolve(show());
          if (N.permission === 'denied') return Promise.resolve({ ok: false, text: '알림이 차단돼 있어요. 브라우저의 사이트 설정에서 허용으로 바꿔 주세요.' });
          return Promise.resolve(N.requestPermission()).then(function (perm) { return perm === 'granted' ? show() : { ok: false, text: '알림을 허용하지 않아서 아무것도 보내지 않았어요.' }; });
        }
        case 'fullscreen': {
          var de = doc.documentElement;
          if (p.mode === 'exit') return Promise.resolve(doc.exitFullscreen()).then(function () { return { ok: true, text: '전체 화면을 끝냈어요.' }; }, function () { return { ok: false, text: '전체 화면을 끝내지 못했어요.' }; });
          return Promise.resolve(de.requestFullscreen()).then(function () { return { ok: true, text: '전체 화면으로 바꿨어요. Esc 키로 나올 수 있어요.' }; }, function () { return { ok: false, text: '브라우저가 전체 화면을 허락하지 않았어요.' }; });
        }
        case 'share': return Promise.resolve(root.navigator.share({ title: 'Taloric', text: p.text })).then(function () { return { ok: true, text: '공유 창을 열었어요.' }; },
          function (e) { return { ok: false, text: e && e.name === 'AbortError' ? '공유를 취소했어요.' : '공유하지 못했어요.' }; });
        case 'newchat': if (host.newChat) host.newChat(); return Promise.resolve({ ok: true, text: '새 대화를 열었어요.' });
        case 'panel': {
          var r = host.panel ? host.panel(p.target) : false;
          return Promise.resolve(r ? { ok: true, text: PANEL_L[p.target] + ' 창을 열었어요.' } : { ok: false, text: PANEL_L[p.target] + ' 창은 지금 열 수 없어요.' });
        }
      }
    } catch (e) { return Promise.resolve({ ok: false, text: '하지 못했어요. 브라우저가 허락하지 않았을 수 있어요.' }); }
    return Promise.resolve({ ok: false, text: '알 수 없는 동작이라 하지 않았어요.' });
  }

  // ---- 확인 카드 ----
  // host: {thread, scroll}. card: prepare 가 돌려준 card. run(choice): [실행]을 누른 순간 불리고 Promise<{ok,text}> 를 돌려준다.
  // 돌려주는 값: {promise, cancel, node}. promise 는 {res:'ok', result} | {res:'no'} | {res:'cancel'} 중 하나로 한 번만 풀린다.
  function ask(host, c, run) {
    var node = el('div', 'msg bot'), b = el('div', 'bubble intent');
    b.setAttribute('role', 'group'); b.setAttribute('aria-label', '동작 확인');
    b.appendChild(el('div', 'in-head', c.title || '이렇게 할게요'));
    b.appendChild(el('p', 'in-quote', c.quote));
    if (c.desc) b.appendChild(el('p', 'in-desc', c.desc));
    var sel = null;
    if (c.choices && c.choices.length > 1) {
      sel = el('select', 'ba-pick'); sel.setAttribute('aria-label', '열 링크 고르기');
      c.choices.forEach(function (o) { var op = el('option', null, o.label); op.value = o.value; sel.appendChild(op); });
      b.appendChild(sel);
    }
    var row = el('div', 'ap-btns'), ok = el('button', 'fp-btn pri', c.okLabel || '실행'), no = el('button', 'fp-btn', '취소');
    ok.type = no.type = 'button';
    row.appendChild(ok); row.appendChild(no); b.appendChild(row);
    var status = el('div', 'ap-status'); status.setAttribute('role', 'status'); b.appendChild(status);
    node.appendChild(b);
    var done = false, resolveFn, promise = new Promise(function (r) { resolveFn = r; });
    ok.addEventListener('click', function () {
      if (done) return;
      done = true; ok.disabled = no.disabled = true;
      var pr; try { pr = Promise.resolve(run(sel ? sel.value : null)); } catch (e) { pr = Promise.reject(e); }   // 클릭 안에서 바로 실행한다
      pr.then(function (r) { return r || { ok: false, text: '하지 못했어요.' }; }, function () { return { ok: false, text: '하지 못했어요.' }; }).then(function (r) {
        row.remove(); b.dataset.state = r.ok ? 'ok' : 'bad';
        status.className = 'ap-status ' + (r.ok ? 'ok' : 'bad'); status.textContent = (r.ok ? '✓ ' : '✗ ') + r.text;
        resolveFn({ res: 'ok', result: r });
      });
    });
    no.addEventListener('click', function () {
      if (done) return;
      done = true; row.remove(); b.dataset.state = 'no';
      status.textContent = '취소했어요. 아무것도 하지 않았어요.';
      resolveFn({ res: 'no' });
    });
    host.thread.appendChild(node);
    if (host.scroll) host.scroll();
    ok.focus({ preventScroll: true });
    return { promise: promise, cancel: function () { if (done) return; done = true; node.remove(); resolveFn({ res: 'cancel' }); }, node: node };
  }

  // ---- 되돌리기 등록(화면 모양만) ----
  if (Act && Act.register && Theme) {
    Act.register('ui.theme', { undo: function (e) { var v = e && e.before && e.before.v; if (Theme.THEMES.indexOf(v) < 0) throw new Error('이전 값을 알 수 없어요.'); Theme.setTheme(v); } });
    Act.register('ui.fontsize', { undo: function (e) { var v = e && e.before && e.before.v; if (SIZES.indexOf(v) < 0) throw new Error('이전 값을 알 수 없어요.'); Theme.setSize(v); } });
  }

  // ---- 설정 창 스위치(index.html 의 #baSw) ----
  function mount() {
    var sw = doc.getElementById('baSw'), note = doc.getElementById('baNote');
    if (!sw) return;
    function paint() {
      var on = enabled();
      sw.setAttribute('aria-checked', String(on));
      if (note) note.textContent = on ? '켜져 있어요. "다크 모드로 바꿔 줘" 같은 말에 카드가 나오고, [실행]을 눌러야만 해요.' : '꺼져 있어요. 이런 말도 보통 질문처럼 AI가 답해요.';
    }
    sw.addEventListener('click', function () { setEnabled(!enabled()); paint(); });
    paint();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount); else mount();

  root.TaloricBrowserActions = { parse: parse, prepare: prepare, contextOf: contextOf, env: env, exec: exec, ask: ask, enabled: enabled, setEnabled: setEnabled, safeLink: safeLink, KEY: KEY };
})(typeof window !== 'undefined' ? window : globalThis);
