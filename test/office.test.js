'use strict';
// 실행: node test/office.test.js   (워드·엑셀·파워포인트 읽기와 만들기. 브라우저 없이)
const assert = require('assert');
const C = require('../js/office.js'); require('../js/office-make.js');
const U = require('../js/office-ui.js');
const A = require('../js/attach.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  // zip 쓰기 → 읽기
  const z = C.openZip(C.makeZip([['a.txt', '안녕 zip'], ['dir/b.xml', '<x/>']]));
  ok((await z.text('a.txt')) === '안녕 zip' && (await z.text('dir/b.xml')) === '<x/>' && (await z.text('없음')) === null, 'zip 왕복');
  ok(C.crc32(new TextEncoder().encode('123456789')) === 0xcbf43926, 'crc32 표준값');

  // 엑셀 만들기 → 읽기: 숫자, 쉼표 숫자, 원, 퍼센트, 날짜, 수식(값까지), 시트 나누기
  const csv = '품목,수량,단가,금액,날짜,비율\n사과,3,"1,200",=B2*C2,2024-03-05,12%\n배,10,3500원,=B3*C3,2024-03-06 14:30,5.5%\n"합계, 총",=SUM(B2:B3),,=SUM(D2:D3),,\n007,x,=HYPERLINK("http://e.com"),=A9,,\n=== 시트: 요약\n항목,값\n"평균","=AVERAGE(1,2,3,4)"\n반올림,"=ROUND(2.345,2)"\n조건,"=IF(2>1,""크다"",""작다"")"';
  const xb = C.build('xlsx', csv, '시험');
  ok(xb[0] === 0x50 && xb[1] === 0x4b, 'xlsx 는 zip');
  const sheet1 = await C.openZip(xb).text('xl/worksheets/sheet1.xml');
  ok(/<c r="B2"><v>3<\/v><\/c>/.test(sheet1) && /<c r="C2" s="2"><v>1200<\/v><\/c>/.test(sheet1), '숫자와 쉼표 숫자는 숫자 칸');
  ok(/<c r="D2"><f>B2\*C2<\/f><v>3600<\/v><\/c>/.test(sheet1) && /<f>SUM\(D2:D3\)<\/f><v>38600<\/v>/.test(sheet1), '수식은 계산한 값과 함께: ' + sheet1.slice(sheet1.indexOf('<row r="2"'), sheet1.indexOf('<row r="2"') + 400));
  ok(/<c r="F2" s="4"><v>0.12<\/v><\/c>/.test(sheet1) && /<c r="C3" s="6"><v>3500<\/v>/.test(sheet1), '퍼센트와 원 서식');
  ok(/<c r="E2" s="7"><v>45356<\/v><\/c>/.test(sheet1), '날짜는 날짜 칸(2024-03-05=45356): ' + /<c r="E2"[^>]*>.*?<\/c>/.exec(sheet1)[0]);
  ok(!/HYPERLINK/.test(sheet1.replace(/t="s"/g, '')) || !/<f>HYPERLINK/.test(sheet1), '허용하지 않은 함수는 수식이 되지 않는다');
  const sst = await C.openZip(xb).text('xl/sharedStrings.xml');
  ok(sst.indexOf('007') > 0 && sst.indexOf('=HYPERLINK') > 0, '앞에 0 이 있는 값과 허용 안 된 수식은 글자로 남는다');
  const sh2 = await C.openZip(xb).text('xl/worksheets/sheet2.xml');
  ok(/<f>AVERAGE\(1,2,3,4\)<\/f><v>2.5<\/v>/.test(sh2) && /<f>ROUND\(2.345,2\)<\/f><v>2.35<\/v>/.test(sh2) && /<f>IF\(2&gt;1,&quot;크다&quot;,&quot;작다&quot;\)<\/f>.*<v>크다<\/v>/.test(sh2), '함수 계산: ' + sh2.slice(sh2.indexOf('<sheetData>'), sh2.indexOf('</sheetData>')));
  ok(/name="요약"/.test(await C.openZip(xb).text('xl/workbook.xml')), '시트 이름');
  const back = await C.read('시험.xlsx', xb);
  ok(back.text.indexOf('[시트 1/2: 시트1] 5행 × 6열') === 0, '읽기 머리: ' + back.text.slice(0, 40));
  ok(/사과,3,1200,3600,2024-03-05,0\.12/.test(back.text) && /배,10,3500,35000,2024-03-06 14:30,0\.055/.test(back.text), '읽으면 값과 날짜가 글로: ' + back.text);
  ok(/^"합계, 총",13,,38600/m.test(back.text), '합계 수식 값');
  ok(back.info === '시트 2개' && back.full.startsWith('품목,수량'), '표 계산용 전체 CSV');

  // 수식 안전: 시트 참조·이름·긴 식은 수식이 아니다
  ok(C.formulaTokens('=Sheet1!A1') === null && C.formulaTokens('=cmd|"/c calc"!A1') === null && C.formulaTokens('=INDIRECT("A1")') === null && C.formulaTokens('=' + '1+'.repeat(200) + '1') === null, '허용 밖 수식 거절');
  ok(C.formulaTokens('=sum(a1:a3)').f === 'SUM(A1:A3)', '소문자는 대문자로');
  let bad = null; try { C.evalTokens(C.formulaTokens('=1/0').tk, () => null); } catch (e) { bad = e; } ok(bad, '0 으로 나누면 값 없음(엑셀이 계산)');

  // 워드: 마크다운 → docx → 읽기
  const md = '# 보고서\n\n본문 **굵게** [링크](https://example.com) <script>&\n\n- 하나\n  - 둘\n1. 첫째\n2. 둘째\n\n| 이름 | 금액 |\n| --- | ---: |\n| 사과 | 1,200원 |\n\n```\ncode\n```';
  const db = C.build('docx', md);
  const doc = await C.openZip(db).text('word/document.xml');
  ok(/<w:pStyle w:val="Heading1"\/>/.test(doc) && /<w:tbl>/.test(doc) && /w:hyperlink/.test(doc) && /&lt;script&gt;&amp;/.test(doc) && !/<script>/.test(doc), '제목, 표, 링크, 이스케이프');
  ok(/Target="https:\/\/example.com" TargetMode="External"/.test(await C.openZip(db).text('word/_rels/document.xml.rels')), '링크 관계');
  const dback = await C.read('a.docx', db);
  ok(/^# 보고서/.test(dback.text) && /- 하나/.test(dback.text) && /1\. 첫째/.test(dback.text) && /2\. 둘째/.test(dback.text) && /\| 사과 \| 1,200원 \|/.test(dback.text), '워드 읽기: ' + dback.text);
  ok(!/javascript:/i.test(C.build('docx', '[x](javascript:alert(1))').toString()) && !/Target="javascript/.test(await C.openZip(C.build('docx', '[x](javascript:alert(1))')).text('word/_rels/document.xml.rels')), 'http(s) 아닌 링크는 링크가 아니다');

  // 파워포인트
  const pb = C.build('pptx', '# 제목\n부제\n---\n## 둘째\n- a\n  - b\n- **c**\n---\n## 표\n| x | y |\n| --- | --- |\n| 1 | 2 |');
  ok(C.slidesOf('# a\n---\n## b\n---\n').length === 2, '슬라이드 나누기');
  const pback = await C.read('a.pptx', pb);
  ok(/\[슬라이드 1\/3: 제목\]\n- 부제/.test(pback.text) && /\[슬라이드 2\/3: 둘째\]\n- a\n {2}- b\n- c/.test(pback.text) && /\| x \| y \|/.test(pback.text), '발표 읽기: ' + pback.text);
  ok(pb.length > 5000 && (await C.openZip(pb).text('ppt/slideLayouts/slideLayout1.xml')).includes('showMasterSp="0"'), '틀 파일이 들어 있다');

  // 한도와 안전
  let e1 = null; try { C.openZip(new Uint8Array(100)); } catch (e) { e1 = e; } ok(e1 && /올바른/.test(e1.message), '깨진 파일');
  const evil = C.makeZip([['x', 'a']]); const dv = new DataView(evil.buffer); // 중앙 디렉터리의 풀린 크기를 61MB 로 거짓말
  let cd = 0; for (let i = evil.length - 22; i >= 0; i--) if (evil[i] === 0x50 && evil[i + 1] === 0x4b && evil[i + 2] === 5 && evil[i + 3] === 6) { cd = dv.getUint32(i + 16, true); break; }
  dv.setUint32(cd + 24, 64 * 1024 * 1024, true);
  let e2 = null; try { C.openZip(evil); } catch (e) { e2 = e; } ok(e2 && /너무 커/.test(e2.message), 'zip 폭탄(크기 거짓말)은 풀기 전에 거절');
  const enc = C.makeZip([['x', 'a']]); const dv2 = new DataView(enc.buffer); for (let i = enc.length - 22; i >= 0; i--) if (enc[i] === 0x50 && enc[i + 2] === 5) { const c0 = dv2.getUint32(i + 16, true); dv2.setUint16(c0 + 8, 1, true); break; }
  let e3 = null; try { C.openZip(enc); } catch (e) { e3 = e; } ok(e3 && /암호/.test(e3.message), '암호 파일 거절');
  let e4 = null; try { await C.read('a.xls', Buffer.from('D0CF11E0A1B11AE1')); } catch (e) { e4 = e; } ok(e4 && /옛 형식/.test(e4.message), '옛 형식 안내');
  let e5 = null; try { await C.read('a.xlsx', C.makeZip([['x', 'y']])); } catch (e) { e5 = e; } ok(e5 && /엑셀 파일이 아닌/.test(e5.message), '엑셀이 아닌 zip');
  ok(C.esc('a\u0000b\u0008c\ud800d') === 'abcd' && C.esc('<&">') === '&lt;&amp;&quot;&gt;', 'XML 에 못 쓰는 글자 제거');

  // 표 → 엑셀, 판별
  const tc = C.tablesToSheets('앞글\n\n| a | **b** |\n| --- | --- |\n| 1 | 2 |\n\n중간\n\n| c | d |\n| - | - |\n| 3 | 4 |');
  ok(tc === '=== 시트: 표 1\na,b\n1,2\n=== 시트: 표 2\nc,d\n3,4', '답 속 표 둘은 시트 둘: ' + JSON.stringify(tc));
  ok(U.hasTable('| a | b |\n| --- | --- |\n| 1 | 2 |') && !U.hasTable('그냥 글 | 가운데\n둘째 줄') && U.hasTable('앞\n\n|a|b|\n|:-:|-:|\n|1|2|'), '표 있는지');
  ok(U.kind('a.XLSX') === 'office' && U.kind('a.xls') === 'legacy' && U.kind('a.txt') === null && /\.xlsx/.test(U.legacyHint('a.xls')), '종류 판별');
  ok(A.classify('매출.xlsx', '') === 'office' && A.classify('a.pptx', '') === 'office' && A.classify('a.docx', '') === 'office' && A.classify('a.doc', '') === 'legacy' && A.classify('a.exe', '') === null, '첨부 판별');
  ok(C.info('xlsx', csv) === '시트 2개 · 9행' && C.info('pptx', '# a\n---\n## b') === '슬라이드 2장', '카드 설명');
  console.log('office: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
