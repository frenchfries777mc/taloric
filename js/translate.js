/* 번역 말로 시키기 (TaloricTranslate): "이 글 영어로 번역해 줘 「안녕하세요」", "파파고로 일본어 번역: …". 사용자가 연결한 DeepL 또는 Papago 키로 번역한다(둘 다 있으면 DeepL, 말하면 그것).
   번역은 읽기라서 확인 카드가 없다. 글은 번역 서비스에만 가고(5000자까지), 키는 서버에만 있다. js/ops.js 에 서비스(id deepl)로 등록한다. 서버: worker/knowledge/translateconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var TR = /번역|translate/i;
  var INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|가격|요금|키\s*발급|어떻게|왜\s/;
  var LANGS = [[/영어|english/i, 'en'], [/일본어|일어|japanese/i, 'ja'], [/번체|traditional/i, 'zh-TW'], [/중국어|중문|chinese/i, 'zh-CN'], [/한국어|한글|우리말|korean/i, 'ko'], [/프랑스어|불어|french/i, 'fr'], [/스페인어|spanish/i, 'es'], [/독일어|german/i, 'de'], [/러시아어|russian/i, 'ru'], [/이탈리아어|italian/i, 'it'], [/베트남어|vietnamese/i, 'vi'], [/태국어|thai/i, 'th'], [/인도네시아어|indonesian/i, 'id']];
  var FENCE = /```[^\n]*\n([\s\S]*?)```/, QUOTE = /[「"“]([^」"”]{1,5000})[」"”]/;
  function langOf(s) { for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0].test(s)) return LANGS[i][1]; return ''; }
  function guess(t) {   // 원문 언어: Papago 에는 auto 가 있어서 쓰지 않는다. 한글이 있으면 ko, 아니면 auto
    return /[가-힣]/.test(t) ? 'ko' : 'auto';
  }
  function textOf(q) {
    var f = FENCE.exec(q); if (f) return f[1].replace(/\n$/, '');
    var m = QUOTE.exec(q); if (m) return m[1];
    var i = q.search(/[:：\n]/); return i >= 0 ? q.slice(i + 1).trim() : '';
  }
  function rule(q) {   // AI 가 안 될 때만 쓰는 옛 글자 규칙
    q = String(q || '');
    if (!q.trim() || q.length > 5400 || !TR.test(q)) return null;
    var head = q.replace(FENCE, ' ').replace(new RegExp(QUOTE.source, 'g'), ' ').split(/[:：\n]/)[0];
    if (INFO_STRONG.test(head)) return null;
    var engine = /파파고|papago/i.test(head) ? 'papago' : /딥엘|디플|deepl/i.test(head) ? 'deepl' : '';
    var target = langOf(head) || '';
    return { kind: 'translate', engine: engine, target: target, text: textOf(q) };
  }
  // 번역 낱말이 있으면 일단 후보로 하고, 번역을 시키는 말인지와 어느 말로·어느 글을 옮길지는 하이쿠가 정한다.
  // 따옴표·코드 블록·「:」 뒤의 글은 AI 를 거치지 않고 글자 그대로 쓴다(길어도 바뀌지 않게). 그런 표시가 없는 짧은 말은 AI 가 번역할 글을 골라낸다.
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 5400 || !TR.test(q) ? null : { kind: 'ask' }; }
  var CODES = ['ko', 'en', 'ja', 'zh-CN', 'zh-TW', 'vi', 'th', 'id', 'fr', 'es', 'ru', 'de', 'it'];
  function fixed(q) { var f = FENCE.exec(q); if (f) return f[1].replace(/\n$/, ''); var m = QUOTE.exec(q); return m ? m[1] : ''; }
  function prompt(q, hasText) {
    var body = hasText ? String(q).replace(FENCE, /*i18n-skip*/' [글] ').replace(new RegExp(QUOTE.source, 'g'), /*i18n-skip*/' [글] ').slice(0, 600) : String(q).slice(0, 1500);
    return '사용자가 번역을 시키는 말인지 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"translate 또는 none","target":"","engine":"","text":""}\n'
      + /*i18n-skip*/'- translate: 어떤 글을 다른 말로 옮겨 달라는 말. none: 그 밖의 말(번역 방법·가격·API 키 질문, 낱말 뜻 묻기, 번역 서비스 설명).\n'
      + /*i18n-skip*/'- target: 옮길 말의 코드 하나(' + CODES.join(', ') + /*i18n-skip*/'). 말에 없으면 빈 글. engine: deepl 또는 papago 를 골라서 말했을 때만, 아니면 빈 글.\n'
      + '- text: ' + (hasText ? /*i18n-skip*/'번역할 글은 [글] 로 가려져 있으니 빈 글로 두세요.' : '번역할 글만 사용자가 쓴 글자 그대로(부탁 말투는 빼고). 말에 번역할 글이 없으면 빈 글.') + /*i18n-skip*/'\n말: ' + body;
  }
  function fromAi(o, q) {
    if (!o) return undefined;
    if (o.intent !== 'translate') return null;
    var t = typeof o.target === 'string' ? o.target.trim() : '', code = CODES.filter(function (x) { return x.toLowerCase() === t.toLowerCase(); })[0] || langOf(t) || langOf(q) || '';
    var fx = fixed(q), e = typeof o.engine === 'string' ? o.engine.toLowerCase() : '';
    return { kind: 'translate', engine: e === 'deepl' || e === 'papago' ? e : /파파고|papago/i.test(q) ? 'papago' : /딥엘|디플|deepl/i.test(q) ? 'deepl' : '', target: code, text: fx || textOf(q) || (typeof o.text === 'string' ? o.text.trim() : '') };
  }
  function flow(q, c, item, signal) {
    var hasText = !!fixed(String(q || ''));
    return Ops.ai(prompt(q, hasText), signal).then(function (t) { var x = fromAi(Ops.jsonOf(t), String(q || '')); return x === undefined ? rule(q) : x; }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return rule(q); }).then(function (cc) { return cc ? act(cc, signal) : null; });
  }
  function act(c, signal) {
    if (!c.target) return Promise.resolve({ lead: '어느 말로 번역할지 알려 주세요. (예: 영어로 번역해 줘 「안녕」)' });
    if (!c.text.trim()) return Promise.resolve({ lead: '번역할 글을 「」 안이나 코드 블록, 또는 「:」 뒤에 적어 주세요.' });
    if (c.text.length > 5000) return Promise.resolve({ lead: '한 번에 5000자까지 번역해요. 나눠서 보내 주세요.' });
    return Ops.post('translate', { text: c.text, target: c.target, source: guess(c.text) === 'ko' && c.target !== 'ko' ? 'ko' : 'auto', engine: c.engine }, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.error === 'unlinked') return { lead: (c.engine === 'papago' ? 'Papago' : 'DeepL 이나 Papago') + ' 키를 연결해 주세요.', action: 'connect:' + (c.engine === 'papago' ? 'papago' : 'deepl') };
      if (j.error === 'denied') return { lead: '번역 키가 맞지 않거나 권한이 없어요. 연결 페이지에서 다시 연결해 주세요.' };
      if (j.error === 'limit') return { lead: '번역 서비스의 이용 한도를 다 썼어요.' };
      if (r.s !== 200 || !j.ok) return { lead: Ops.lineFor(j.error === 'net' ? 'net' : 'fail') };
      return { lead: (j.engine === 'papago' ? 'Papago' : 'DeepL') + ' 번역이에요.', card: { svc: 'deepl', type: 'trres', engine: j.engine, text: j.text } };
    });
  }
  function build(spec, O) {
    if (spec.type !== 'trres') return null;
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    O.head(card, spec.engine === 'papago' ? 'Papago' : 'DeepL', '번역');
    body.appendChild(O.el('pre', 'gh-prompt', spec.text));
    var btns = O.el('div', 'gh-btns'), cp = O.mkBtn('복사'); btns.appendChild(cp); body.appendChild(btns);
    cp.addEventListener('click', function () { O.copy(spec.text, cp); });
    card.appendChild(body); return { el: card, focus: null };
  }
  Ops.register({ id: 'deepl', name: 'DeepL', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  Ops.register({ id: 'papago', name: 'Papago', classify: function () { return null; }, flow: function () { return Promise.resolve(null); } });   // 「Papago 연결」 단추 이름용
  var api = { classify: classify, rule: rule, prompt: prompt, fromAi: fromAi, flow: flow };
  root.TaloricTranslate = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
