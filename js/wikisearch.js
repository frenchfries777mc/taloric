/* 위키백과 실시간 검색과 나무위키 열기 (TaloricWikiSearch). 대화 안에 내장돼 있고 설정 스위치는 없다.
   - "서울 위키백과에서 찾아 줘": knowledge Worker 의 /wiki 가 한국어 위키백과에서 찾은 짧은 요약을 [자료]로 만들어 주면, 평소 답 길로 AI 가 그 글만 보고 답한다. 출처 칩은 제목과 링크, CC BY-SA 4.0.
   - "서울 나무위키에서 찾아 줘": 링크 하나만 보여 준다. Taloric 이 나무위키에 요청을 보내거나 글을 가져오지 않는다(브라우저가 새 탭으로 연다).
   서고에 이미 있는 위키백과 글은 평소처럼 검색된다. 이 파일은 사용자가 위키백과·나무위키를 말했을 때만 움직인다. */
(function (root) {
  'use strict';
  var TIMEOUT = 8000;
  var WP = /위키\s*백과|위키\s*피디아|wikipedia/i, NAMU = /나무\s*위키|namu\s*wiki|namuwiki/i;
  var DO = /찾|검색|알려|말해|설명|열어|보여|링크|궁금|누구|뭐야|뭔지|무엇|어디|언제|왜|어떻게|search|find|look\s*up|tell\s*me|what|who|about/i;
  var ABOUT_SITE = /(?:위키\s*백과|위키\s*피디아|wikipedia|나무\s*위키|namu\s*wiki|namuwiki)\s*(?:가|는|이란|란|이)\s*(?:뭐|무엇|뭔)|what\s+is\s+(?:wikipedia|namu)/i;
  var SITE_WORD = /(?:위키\s*백과|위키\s*피디아|wikipedia|나무\s*위키|namu\s*wiki|namuwiki)\s*(?:에서|에\s*대해(?:서)?|에\s*관해(?:서)?|에는|에|의|로|를|을|는|은|좀|도)?/gi;
  var TAIL = /\s*(?:에\s*대해(?:서)?|에\s*관해(?:서)?|좀|한번|한\s*번)?\s*(?:찾아\s*(?:봐|줘|주세요|줄래|주라)?|검색(?:해)?\s*(?:봐|줘|주세요|줄래)?|알려\s*(?:줘|주세요|줄래)?|말해\s*(?:줘|주세요)?|설명(?:해)?\s*(?:줘|주세요)?|열어\s*(?:줘|주세요)?|보여\s*(?:줘|주세요)?|링크(?:\s*(?:줘|주세요))?|궁금(?:해|합니다)?|search|find|look\s*up|tell\s*me\s*about)?\s*[.?!~]*\s*$/i;

  function cfg() { return root.TALORIC_CONFIG || {}; }
  function base() { return String(cfg().knowledgeUrl || '').replace(/\/+$/, ''); }

  // 문장에서 찾을 말만 남긴다: "위키백과에서 이순신 찾아 줘" → "이순신"
  function term(q) {
    var t = String(q || '').replace(SITE_WORD, ' ').replace(/[\u0000-\u001f]+/g, ' ').replace(/[\[\]<>{}|]/g, ' ').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < 3; i++) { var n = t.replace(TAIL, '').trim(); if (n === t) break; t = n; }
    return t.replace(/^[\s"'“”‘’「」『』]+|[\s"'“”‘’「」『』]+$/g, '').slice(0, 100);
  }
  function ok(q) { q = String(q || ''); return q.length > 0 && q.length <= 300 && !ABOUT_SITE.test(q) && DO.test(q); }
  function wanted(q) { return ok(q) && WP.test(String(q)); }
  function namuWanted(q) { return ok(q) && NAMU.test(String(q)) && !WP.test(String(q)); }

  function enc(s) { return encodeURIComponent(s).replace(/[()'!*~]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); }
  // 나무위키 열기: 마크다운 링크 한 줄. 검색어가 없으면 첫 화면.
  function namuLead(q) {
    var t = term(q);
    return t ? '[나무위키에서 「' + t.replace(/[\]「」]/g, '') + '」 열기](https://namu.wiki/Search?q=' + enc(t) + ')' : '[나무위키 열기](https://namu.wiki/)';
  }

  // 위키백과에서 찾는다. 성공하면 평소 답 길이 쓰는 모양 {block, sources, …}, 못 찾거나 안 되면 null(평소 서고 검색으로 간다).
  function lookup(q, signal) {
    var K = root.TaloricKnowledge, u = base(), t = term(q);
    if (!K || !u || !t) return Promise.resolve(null);
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    if (signal) signal.addEventListener('abort', function () { ctl.abort(); });
    return root.fetch(u + '/wiki', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify({ q: t }) })
      .then(function (res) { if (!res.ok) throw new Error('http'); return res.json(); })
      .then(function (j) {
        var list = j && j.status === 'ok' && Array.isArray(j.results) ? j.results.filter(function (r) { return r && K.safeUrl(r.url) && typeof r.text === 'string'; }).slice(0, 3) : [];
        if (!list.length) return null;
        var pk = K.pack(list);
        return { block: pk.text, sources: K.sources(list), results: null, memories: 0, failed: false, sent: pk.n, top: null, min: null, activity: 0, live: true };
      })
      .catch(function () { return null; })
      .then(function (r) { clearTimeout(timer); return r; });
  }

  // 말풍선 하나로 끝나는 답(나무위키 링크). 해당 없으면 빈 글.
  function direct(q) { return Promise.resolve(namuWanted(q) ? namuLead(q) : ''); }

  var api = { term: term, wanted: wanted, namuWanted: namuWanted, namuLead: namuLead, lookup: lookup, direct: direct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricWikiSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
