'use strict';
// 실행: node test/links.test.js   (바깥에 접속하지 않는다) Google 지도 검색·길찾기 링크와 KHInsider 검색 링크(js/links.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const L = require('../js/links.js');
const lead = (q) => (L.khWanted(q) ? L.khLead(q) : L.mapsWanted(q) ? L.mapsLead(q) : '');

// 지도: 길찾기
let r = lead('서울역에서 부산역까지 대중교통으로 가는 길 알려줘');
ok(/^\[Google 지도에서 「서울역 → 부산역」 길찾기 열기\]\(https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=%EC%84%9C%EC%9A%B8%EC%97%AD&destination=%EB%B6%80%EC%82%B0%EC%97%AD&travelmode=transit\)$/.test(r), '출발·도착·이동 방법: ' + r);
ok(/travelmode=walking/.test(lead('구글 지도에서 부산역에서 서울역까지 걸어서')) && /travelmode=driving/.test(lead('제주공항에서 성산일출봉까지 자동차 경로')) && /travelmode=bicycling/.test(lead('집에서 학교까지 자전거 길찾기')), '이동 방법 말');
r = lead('내 위치에서 강남역까지 길찾기'); ok(!/origin=/.test(r) && /destination=%EA%B0%95%EB%82%A8%EC%97%AD/.test(r) && !/내 위치/.test(r), '내 위치는 출발지를 비워 지도가 현재 위치를 쓰게 한다');
// 지도: 검색
ok(/maps\/search\/\?api=1&query=%EA%B2%BD%EB%B3%B5%EA%B6%81\)$/.test(lead('구글 지도에서 경복궁 보여줘')) && /「경복궁」/.test(lead('경복궁 지도로 보여줘')), '장소 검색');
ok(/query=%EA%B7%BC%EC%B2%98\+%EC%B9%B4%ED%8E%98/.test(lead('근처 카페 구글맵 열어줘')), '공백은 +');
ok(lead('구글맵 열어줘') === '[Google 지도 열기](https://www.google.com/maps)' && lead('지도 보여줘') === '', '장소 없이 구글맵만 말하면 첫 화면, 그냥 "지도"는 평소 답');
// 지도: 관계없는 말, 정보 묻는 말
['오늘 날씨 어때', '한국 지도 그려줘', '구글 맵 API 키 발급 방법', '구글 지도 API 요금이 얼마야', '경로 최적화 알고리즘 설명해 줘'].forEach((q) => ok(lead(q) === '' || !/^\[Google 지도/.test(lead(q)) , '링크를 만들지 않는다: ' + q));
ok(lead('구글 맵 API 키 발급 방법') === '', 'API 키 이야기는 평소 답으로');
// 링크는 구글 지도 주소만, 글자 속 괄호는 빠진다
ok(/^\[[^\[\]]*\]\(https:\/\/www\.google\.com\/maps\//.test(lead('[x](http://evil.test) 구글 지도 열어줘')) || lead('[x](http://evil.test) 구글 지도 열어줘') === '', '다른 주소가 섞이지 않는다');
ok(!/evil\.test\)\]/.test(lead('[x](http://evil.test) 구글 지도 열어줘')) && !/\(http:\/\/evil/.test(lead('구글 지도에서 [a](http://evil.test) 보여줘')), '입력의 링크 글자는 링크로 살아남지 않는다');
ok(lead('구글 지도에서 ' + 'ㄱ'.repeat(280) + ' 보여줘').length < 2500, '긴 말도 링크가 너무 길어지지 않는다');
// KHInsider
r = lead('KHInsider에서 Chrono Trigger OST 찾아줘'); ok(r === '[KHInsider에서 「Chrono Trigger OST」 검색 열기](https://downloads.khinsider.com/search?search=Chrono+Trigger+OST)', 'KHInsider 검색 링크: ' + r);
ok(lead('khinsider 열어줘') === '[KHInsider 열기](https://downloads.khinsider.com/)', '검색어가 없으면 첫 화면');
ok(/search\?search=Zelda/.test(lead('KHInsider에서 Zelda 다운로드 받아줘')) && !/다운/.test(lead('KHInsider에서 Zelda 다운로드 받아줘')), '"다운로드"라고 해도 검색 링크까지만, 파일을 받지 않는다');
ok(lead('게임 OST 다운로드 사이트 알려줘') === '' && lead('KHInsider가 뭐야') === '', 'KHInsider 를 말하지 않았거나 동작이 없으면 평소 답');
// 족보닷컴: 링크만
r = L.jokboLead('족보닷컴에서 미적분학 중간고사 찾아줘'); ok(/^\[족보닷컴에서 「미적분학 중간고사」 찾아보기\]\(https:\/\/www\.google\.com\/search\?q=site%3Azocbo\.com\+/.test(r), '족보닷컴 검색 링크: ' + r);
ok(L.jokboLead('족보닷컴 열어줘').startsWith('[족보닷컴 열기](https://www.zocbo.com/)'), '검색어가 없으면 첫 화면');
ok(L.jokboWanted('족보닷컴에서 경제학원론 찾아줘') && !L.jokboWanted('족보닷컴이 뭐야') && !L.jokboWanted('족보닷컴 요금 알려줘') && !L.jokboWanted('오늘 날씨 알려줘'), '족보닷컴 말 알아보기');
// direct
L.direct('서울역에서 부산역까지 가는 길').then((x) => { ok(/dir\/\?api=1/.test(x), 'direct 는 마크다운 문자열'); return L.direct('안녕'); }).then((x) => { ok(x === '', '해당 없으면 빈 글'); console.log('links.test: ' + n + ' ok'); });
