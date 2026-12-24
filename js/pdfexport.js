/* 대화 내용을 PDF 로 (TaloricPdfExport): 「그거 PDF로 만들어 줘」, 「방금 답 PDF 파일로 줘」처럼 이 대화에 이미 있는 글을 PDF 로 만들어 달라는 말.
   - 무엇을 PDF 로 만들지는 코드가 정한다(AI 를 부르지 않는다): 바로 앞 AI 답. 그 답에 파일 카드(문서)가 있으면 그 문서 글,
     「노션 원문」, 「페이지 그대로」처럼 노션 원문을 말했고 바로 앞 답이 노션 답이면 방금 읽은 노션 페이지 글(js/notion.js recent, 이 탭의 메모리).
   - 답은 파일 카드 하나(<taloric-file name="….pdf">)다. 받기를 누르면 이 브라우저에서 진짜 PDF 를 만든다(js/pdfmake.js, 한글 글꼴 포함). 서버를 거치지 않는다.
   - 기능 고르기(js/router.js)는 wanted 가 맞을 때 'makepdf' 를 후보로 넣고, 하이쿠가 고른다. 하이쿠가 못 고르거나 실패해도 insist 가 맞으면(분명한 PDF 만들기 말) 이 길로 온다.
   순수 함수라 Node 에서도 돈다(test/pdfexport.test.js). */
(function (root) {
  'use strict';
  var PDF = /pdf|피디에프|피디애프/i;
  var MAKE = /만들|만들어|바꿔|바꾸|변환|저장|내보내|뽑아|출력|받을\s*수|내려\s*받|다운|줘|주세요|줄래|부탁/;
  // 첨부한 PDF 를 읽거나 묻는 말(「이 PDF 요약해 줘」, 「붙인 pdf 에서 찾아 줘」)은 아니다
  var READ = /(?:이|그|붙인|올린|첨부한|보낸)\s*(?:pdf|피디에프)\s*(?:에서|의|를|을|는|은|가|이)?\s*[^,.\n]{0,20}(?:요약|읽어|찾아|설명|번역|알려|뭐라고|몇\s*쪽|내용)/i;
  var STRONG = /(?:pdf|피디에프|피디애프)\s*(?:로|으로|파일로|문서로|형식으로|버전으로)\s*(?:좀\s*)?(?:만들|바꿔|바꾸|변환|저장|내보내|뽑아|줘|주세요|줄래|받)|(?:pdf|피디에프|피디애프)\s*(?:파일|문서)?\s*(?:을|를|좀)?\s*(?:만들어|뽑아|내보내)|(?:pdf|피디에프|피디애프)\s*(?:로|으로)?\s*(?:변환|저장|다운|내려\s*받)/i;
  var NOTION_RAW = /(?:노션|notion)\s*(?:페이지\s*)?(?:원문|글\s*그대로|내용\s*그대로|페이지\s*그대로|전체\s*글)|(?:원문|페이지\s*(?:원문|그대로|전체|글\s*그대로))/i;
  var MAXCH = 30000;

  function wanted(text) { var t = String(text || ''); return t.length <= 400 && PDF.test(t) && MAKE.test(t) && !READ.test(t); }
  function insist(text) { var t = String(text || ''); return t.length <= 120 && STRONG.test(t) && !READ.test(t); }

  function squash(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  // 파일 이름에 쓸 짧은 제목: 앞 질문에서 부탁 말을 뗀다(「내 노션 분석해줘」 → 「내 노션 분석」)
  function titleOf(q) {
    var t = squash(q).replace(/[「」"“”'`*#<>|\\/:?]/g, ' ').replace(/\s*(?:좀\s*)?(?:해\s*줘|해줘|해\s*주세요|줘|주세요|줄래|해\s*봐|부탁해?)\s*[.!?~]*$/, '').replace(/\s+/g, ' ').trim();
    return t.slice(0, 40).trim();
  }
  function stripFiles(text) { return String(text || '').replace(/<taloric-file\b[\s\S]*?(?:<\/taloric-file>|$)/gi, '').trim(); }

  // messages: 대화(마지막이 방금 보낸 말). notion: TaloricNotion(없어도 됨). → { title, body, from } 또는 null(만들 내용이 없음)
  function source(q, messages, notion) {
    var ms = Array.isArray(messages) ? messages : [], bot = null, bi = -1;
    for (var i = ms.length - 2; i >= 0; i--) {
      var m = ms[i];
      if (!m || m.role !== 'bot') continue;
      if (squash(stripFiles(m.text)).length >= 2 || (m.docs && m.docs.length)) { bot = m; bi = i; break; }
    }
    if (!bot) return null;
    var askQ = ''; for (var j = bi - 1; j >= 0; j--) if (ms[j] && ms[j].role === 'user' && squash(ms[j].text)) { askQ = ms[j].text; break; }
    var nt = notion && notion.recent ? notion.recent(bot.text) : null;
    if (nt && nt.pages && nt.pages.some(function (p) { return squash(p.text); }) && (NOTION_RAW.test(q) || /페이지예요\.?$/.test(squash(bot.text)))) {
      var many = nt.pages.length > 1;
      return { title: many ? titleOf(askQ) || nt.pages[0].title : nt.pages[0].title, body: nt.pages.map(function (p) { return (many ? '# ' + p.title + '\n\n' : '') + p.text; }).join('\n\n---\n\n').slice(0, MAXCH), from: 'notion' };
    }
    var doc = (bot.docs || []).filter(function (d) { return d && typeof d.text === 'string' && d.text.trim() && /\.(?:md|txt|docx|pdf)$/i.test(d.name || ''); })[0];
    if (doc) return { title: String(doc.name).replace(/\.[^.]+$/, ''), body: doc.text.slice(0, MAXCH), from: 'doc' };
    var body = stripFiles(bot.text);
    if (!body) return null;
    return { title: (nt && nt.pages[0] ? nt.pages[0].title + /*i18n-skip*/' 분석' : titleOf(askQ)) || /*i18n-skip*/'Taloric 답', body: body.slice(0, MAXCH), from: 'answer' };
  }

  function fileName(title) { return (squash(title).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Taloric') + '.pdf'; }
  // 답 글: 한 줄 설명 + 파일 카드. 만들 내용이 없으면 { text, none: true }
  function answer(q, messages, notion) {
    var s = source(q, messages, notion);
    if (!s) return { text: 'PDF로 만들 글이 이 대화에 아직 없어요. 만들 내용을 먼저 보내거나 물어봐 주세요.', none: true };
    var lead = s.from === 'notion' ? '방금 읽은 노션 페이지를 PDF로 만들었어요. 「받기」를 누르면 내려받아요.' : s.from === 'doc' ? '앞에서 만든 문서를 PDF로 만들었어요. 「받기」를 누르면 내려받아요.' : '바로 앞 답을 PDF로 만들었어요. 「받기」를 누르면 내려받아요.';
    return { text: lead + '\n\n<taloric-file name="' + fileName(s.title) + '">\n' + s.body.replace(/<\/taloric-file>/gi, '<\\/taloric-file>') + '\n</taloric-file>', from: s.from };
  }

  var api = { wanted: wanted, insist: insist, source: source, answer: answer, titleOf: titleOf, fileName: fileName };
  root.TaloricPdfExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
