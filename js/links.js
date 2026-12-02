/* 링크로 열어 주기 (TaloricLinks): Google 지도 검색·길찾기와 KHInsider 검색. 연결도 키도 필요 없고 설정 스위치도 없다.
   이 기기에서 링크만 만든다(AI 도, 서버도 거치지 않는다). 지도는 Google 이 문서로 정한 Maps URLs(https://www.google.com/maps/…?api=1, 키 필요 없음)만 쓴다.
   KHInsider 는 공식 API 가 없고 게임 음원 저작권 문제가 있어서 사이트의 검색 결과 링크를 여는 데서 멈춘다. 파일을 대신 받거나 다시 올리지 않는다. 설계: /taloric-connectors/design.md. */
(function (root) {
  'use strict';
  var enc = function (s) { return encodeURIComponent(String(s)).replace(/%20/g, '+').replace(/[()!'*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); };
  var KH = /khinsider|kh\s*insider|케이에이치\s*인사이더/i, KH_DO = /찾|검색|받|다운|듣|링크|열어|있어|줘|주세요/;
  var MAPS = /구글\s*(?:맵|지도|맵스)|google\s*maps?|길\s*찾기|가는\s*(?:길|법|방법)|지도\s*(?:로|에서|에)?\s*(?:보여|열어|찾아|띄워|링크)/i, ROUTE = /경로/, FROMTO = /\S+\s*에서\s*\S+\s*(?:까지|으로|로)/;
  var INFO = /설명|api|키\s*(?:발급|받)|발급|요금|가격|뭐야|이란|무엇|무료야|차이|설정\s*(?:방법|법)/i;
  var NOISE = /구글\s*(?:맵스|맵|지도)|google\s*maps?|지도\s*(?:로|에서|에)?|길\s*찾기|가는\s*(?:길|법|방법)|경로|링크|(?:을|를|좀)?\s*(?:보여|열어|찾아|띄워|알려|검색해?)\s*(?:줘|주세요|줄래|봐)?|해\s*줘|주세요|줘|어디야|어딨어|어디에\s*있어/gi;
  var MODES = [[/대중교통|지하철|버스|기차|transit/i, 'transit'], [/걸어|도보|걷|walking/i, 'walking'], [/자전거|따릉이|bicycl/i, 'bicycling'], [/오토바이|이륜|two-?wheel/i, 'two-wheeler'], [/자동차|운전|차로|드라이브|driving/i, 'driving']];
  var HERE = /^(?:내\s*위치|현재\s*위치|여기|지금\s*위치|내\s*현재\s*위치)$/;

  function clean(s) { return String(s || '').replace(NOISE, ' ').replace(/[「」"'“”\[\]()<>]/g, ' ').replace(/\s*(?:으로|로|까지|에서|을|를|이|가|은|는|의)\s*$/, '').replace(/\s+/g, ' ').trim().slice(0, 100); }
  function mdLink(text, url) { return '[' + String(text).replace(/[\[\]]/g, '') + '](' + url + ')'; }

  // ---------- Google 지도 ----------
  function mapsWanted(q) { q = String(q || ''); return q.length > 0 && q.length <= 300 && (MAPS.test(q) || (ROUTE.test(q) && FROMTO.test(q))) && !INFO.test(q); }
  function mapsLead(q) {
    q = String(q || '');
    var mode = ''; MODES.forEach(function (m) { if (!mode && m[0].test(q)) mode = m[1]; });
    var body = q.replace(/^\s*(?:구글\s*(?:맵스|맵|지도)|google\s*maps?)\s*(?:에서|로|에)?\s*/i, ''), d = /(.+?)\s*에서\s*(.+?)\s*(?:까지|으로|로)(?:\s|$)/.exec(body);
    if (d) {
      var from = clean(d[1].replace(MODES.map(function (m) { return m[0].source; }).join('|'), ' ')), to = clean(d[2].replace(MODES.map(function (m) { return m[0].source; }).join('|'), ' '));
      if (to) {
        var url = 'https://www.google.com/maps/dir/?api=1' + (from && !HERE.test(from) ? '&origin=' + enc(from) : '') + '&destination=' + enc(to) + (mode ? '&travelmode=' + mode : '');
        if (url.length > 2000) return '';
        return mdLink('Google 지도에서 「' + (from && !HERE.test(from) ? from + ' → ' : '') + to + '」 길찾기 열기', url);
      }
    }
    var t = clean(body);
    if (!t) return /구글|google/i.test(q) ? mdLink('Google 지도 열기', 'https://www.google.com/maps') : '';
    return mdLink('Google 지도에서 「' + t + '」 열기', 'https://www.google.com/maps/search/?api=1&query=' + enc(t));
  }

  // ---------- KHInsider ----------
  function khWanted(q) { q = String(q || ''); return q.length > 0 && q.length <= 300 && KH.test(q) && KH_DO.test(q); }
  function khLead(q) {
    var t = String(q || '').replace(KH, ' ').replace(/(?:에서|에서의|으로|로)\s*/g, ' ').replace(/(?:을|를|좀)?\s*(?:찾아|검색|다운로드|다운|받아|들을\s*수|듣고\s*싶|들어|링크|열어|보여|알려)[^\s]*/g, ' ').replace(/(?:있어|있나|줘|주세요|줄래|해\s*줘).*$/, ' ').replace(/[「」"'“”\[\]()<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    return t ? mdLink('KHInsider에서 「' + t + '」 검색 열기', 'https://downloads.khinsider.com/search?search=' + enc(t)) : mdLink('KHInsider 열기', 'https://downloads.khinsider.com/');
  }

  // ---------- 족보닷컴 ----------
  // 족보닷컴(zocbo.com)은 자료 저작권이 있는 사이트라서 링크만 연다(자료를 가져오거나 저장하거나 우회해서 받지 않는다). 사이트 안 검색 주소는 확인하지 못해서 Google 의 site: 검색 링크를 쓴다.
  var JB = /족보\s*닷컴|jokbo(?:\.com)?|zocbo(?:\.com)?/i, JB_DO = /찾|검색|링크|열어|있어|줘|주세요|보여/;
  function jokboWanted(q) { q = String(q || ''); return q.length > 0 && q.length <= 300 && JB.test(q) && JB_DO.test(q) && !INFO.test(q); }
  function jokboLead(q) {
    var t = String(q || '').replace(JB, ' ').replace(/(?:에서|에서의|으로|로)\s*/g, ' ').replace(/(?:을|를|좀)?\s*(?:찾아|검색|링크|열어|보여|알려)[^\s]*/g, ' ').replace(/(?:있어|있나|줘|주세요|줄래|해\s*줘)[?？.!]*/g, ' ').replace(/[「」"'“”?？]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    return t ? mdLink('족보닷컴에서 「' + t + '」 찾아보기', 'https://www.google.com/search?q=' + enc('site:zocbo.com ' + t)) : mdLink('족보닷컴 열기', 'https://www.zocbo.com/');
  }

  // 대화에서 부른다: 해당하면 마크다운 한 줄, 아니면 ''
  function direct(q) { q = String(q || ''); return Promise.resolve(khWanted(q) ? khLead(q) : jokboWanted(q) ? jokboLead(q) : mapsWanted(q) ? mapsLead(q) : ''); }

  var api = { mapsWanted: mapsWanted, mapsLead: mapsLead, khWanted: khWanted, khLead: khLead, jokboWanted: jokboWanted, jokboLead: jokboLead, direct: direct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricLinks = api;
})(typeof window !== 'undefined' ? window : globalThis);
