'use strict';
// 실행: node test/pdfmake.test.js   (PDF 만들기 js/pdfmake.js 와 대화 내용 고르기 js/pdfexport.js. 브라우저 없이)
// 만든 PDF 를 직접 풀어서(xref 자리, 압축 흐름, ToUnicode 표) 한글 글이 그대로 들어 있는지 본다.
const assert = require('assert'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const P = require('../js/pdfmake.js'), X = require('../js/pdfexport.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const FONT = fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', 'NanumGothic-Regular.ttf'));
const latin = (b) => Buffer.from(b).toString('latin1');

// PDF 를 객체별로 풀기: { num: { dict, data(풀린 흐름) } }
function objects(bytes) {
  const s = latin(bytes), out = {}, re = /(\d+) 0 obj\n([\s\S]*?)\nendobj\n/g; let m;
  while ((m = re.exec(s))) {
    const body = m[2], k = body.indexOf('stream\n');
    if (k < 0) { out[m[1]] = { dict: body, at: m.index }; continue; }
    const dict = body.slice(0, k), raw = Buffer.from(body.slice(k + 7, body.lastIndexOf('\nendstream')), 'latin1');
    out[m[1]] = { dict, at: m.index, data: /FlateDecode/.test(dict) ? zlib.inflateSync(raw) : raw };
  }
  return out;
}
function cmapOf(tu) { const map = {}; latin(tu).replace(/<([0-9A-F]{4})> <([0-9A-F]+)>/g, (_, g, u) => { const cps = u.match(/.{4}/g).map((h) => parseInt(h, 16)); map[parseInt(g, 16)] = String.fromCharCode(...cps); }); return map; }
function textOf(content, cmap) { let t = ''; latin(content).replace(/<([0-9a-f]+)> Tj/g, (_, h) => { for (const g of h.match(/.{4}/g)) t += cmap[parseInt(g, 16)] || '□'; t += '\n'; }); return t; }

(async () => {
  // 글꼴 읽기
  const F = P.parseFont(FONT);
  ok(F.upm === 1000 && F.ng > 10000, '나눔고딕 읽기');
  ok(F.cmap.get('가'.charCodeAt(0)) > 0 && F.cmap.get('A'.charCodeAt(0)) > 0, '한글·영문 글리프');
  ok(!F.cmap.has(0x2705), '이모지는 글꼴에 없다');

  // 줄 나누기: 띄어쓰기에서 끊고, 긴 낱말은 글자 단위
  const M = new P.Meter(F);
  const lines = P.wrap(M, [{ t: '가나다 라마바 사아자 차카타 파하' }], 10, M.width('가나다 라마바', 10) + 1);
  ok(lines.length === 3 && lines[0].segs.map((s) => s.t).join('') === '가나다 라마바', '띄어쓰기에서 줄을 나눈다');
  const long = P.wrap(M, [{ t: '가'.repeat(80) }], 10, 100);
  ok(long.length > 5 && long.every((l) => l.w <= 100.01), '긴 낱말은 글자 단위로 끊는다');
  eq(P.charWrap(M, 'a  b', 10, 1000), ['a  b'], '코드 줄은 띄어쓰기를 그대로 둔다');

  // PDF 만들기
  const md = '# 레시피 정리\n\n노션 페이지를 분석해 드릴게요. ✅\n\n## 핵심\n\n- **당근케익** 항목은 비어 있어요.\n- 우엉잡채는 *재료*와 `양념`이 있어요.\n  1. 하위 번호\n\n| 레시피 | 상태 |\n|---|---|\n| 황태콩나물 해장국 | 상세함 |\n\n> 인용문이에요.\n\n```\nreturn "(괄호) \\\\ 역슬래시";\n```\n\n---\n\nEnglish (parens) and \\ backslash ) BT ET';
  const pdf = await P.build(md, '내 노션 분석', FONT);
  const s = latin(pdf);
  ok(s.startsWith('%PDF-1.7') && s.trimEnd().endsWith('%%EOF'), 'PDF 머리와 끝');
  const objs = objects(pdf);
  // xref 표의 자리가 객체 위치와 맞는지
  const xi = s.lastIndexOf('\nxref\n') + 1, xr = s.slice(xi), rows = xr.split('\n').slice(3).filter((l) => / 00000 n $/.test(l));
  ok(rows.length >= 9 && rows.every((l, i) => Number(l.slice(0, 10)) === objs[i + 1].at), 'xref 자리');
  ok(Number(s.slice(s.lastIndexOf('startxref\n') + 10).split('\n')[0]) === xi, 'startxref');
  ok(/\/Subtype \/Type0/.test(objs[3].dict) && /Identity-H/.test(objs[3].dict) && /CIDFontType2/.test(objs[4].dict), 'Type0 + CIDFontType2 글꼴');
  ok(/<FEFF/.test(s) && /\/Title <FEFFB0B4/.test(s), '제목(UTF-16)');
  // 넣은 부분 글꼴: 글에 나온 글자만 남아 작다
  const sub = P.parseFont(objs[6].data);
  ok(objs[6].data.length < 200000 && Number(/\/Length1 (\d+)/.exec(objs[6].dict)[1]) === objs[6].data.length, '부분 글꼴이 작고 Length1 이 맞다');
  const gDang = F.cmap.get('당'.charCodeAt(0)), gZz = F.cmap.get('짜'.charCodeAt(0));
  ok(sub.loca[gDang + 1] > sub.loca[gDang], '쓴 글자(당)는 글리프가 있다');
  ok(sub.loca[gZz + 1] === sub.loca[gZz], '안 쓴 글자(짜)는 비어 있다');
  // ToUnicode 로 풀면 원래 글이 나온다
  const cmap = cmapOf(objs[7].data);
  const pages = Object.keys(objs).filter((k) => /\/Type \/Page\b/.test(objs[k].dict)), content = pages.map((k) => objs[Number(k) + 1].data).map((d) => textOf(d, cmap)).join('');
  ['레시피 정리', '노션 페이지를 분석해 드릴게요.', '당근케익', '황태콩나물 해장국', '인용문이에요.', '(괄호)', 'English (parens) and \\ backslash ) BT ET', '1 / 1'].forEach((w) => ok(content.replace(/\s+/g, '').includes(w.replace(/\s+/g, '')), '글이 들어 있다: ' + w));   // 낱말마다 따로 그려서 띄어쓰기는 글자로 들어가지 않는다
  ok(!content.includes('□') && !/✅/.test(content), '이모지는 빼고 빈 네모가 없다');
  ok(!/\(괄호\)|backslash/.test(pages.map((k) => latin(objs[Number(k) + 1].data)).join('')), '글은 글리프 번호로만 들어가 PDF 문법을 깨지 않는다');
  ok(/2 Tr/.test(latin(objs[Number(pages[0]) + 1].data)), '굵게는 테두리 칠하기');

  // 길면 쪽이 나뉜다
  const big = await P.build(Array.from({ length: 120 }, (_, i) => '- ' + (i + 1) + '번째 줄이에요. 한글 문장이 길게 이어집니다.').join('\n'), '', FONT);
  const bo = objects(big), bp = Object.keys(bo).filter((k) => /\/Type \/Page\b/.test(bo[k].dict));
  ok(bp.length >= 3 && new RegExp('/Count ' + bp.length).test(bo[2].dict), '여러 쪽: ' + bp.length);
  ok(textOf(bo[Number(bp[bp.length - 1]) + 1].data, cmapOf(bo[7].data)).includes(bp.length + ' / ' + bp.length), '마지막 쪽 번호');
  ok((await P.build('', '', FONT)).length > 500, '빈 글도 한 쪽짜리 PDF');

  // ---- 대화에서 PDF 로 만들 글 고르기(js/pdfexport.js) ----
  ['그거 pdf로 만들어줘', '방금 답 PDF 파일로 줘', 'pdf로 변환해 줘', '이거 PDF로 저장', 'PDF 만들어 줘', '노션 원문 피디에프로 뽑아 줘'].forEach((q) => { ok(X.wanted(q), '후보: ' + q); ok(X.insist(q), '분명한 말: ' + q); });
  ['pdf가 뭐야', '이 pdf 요약해 줘', '붙인 pdf에서 3쪽 내용 알려줘', 'pdf 파일 용량 줄이는 법'].forEach((q) => ok(!X.insist(q), '아님: ' + q));
  ok(!X.wanted('이 pdf 요약해 줘') && !X.wanted('오늘 날씨 알려줘'), '읽는 말과 상관없는 말은 후보가 아니다');
  const ana = '노션 페이지를 분석해 드릴게요.\n\n핵심\n\n이 페이지에는 요리 레시피 3가지가 적혀 있어요.';
  const conv = [{ role: 'user', text: '내 노션 분석해줘' }, { role: 'bot', text: ana }, { role: 'user', text: '그거 pdf로 만들어줘' }];
  const a1 = X.answer('그거 pdf로 만들어줘', conv, null);
  ok(/^바로 앞 답을 PDF로 만들었어요/.test(a1.text) && a1.text.includes('<taloric-file name="내 노션 분석.pdf">\n' + ana + '\n</taloric-file>'), '바로 앞 답이 PDF 파일 카드로');
  const notion = { recent: (t) => (t === ana ? { pages: [{ title: '레시피', text: '당근케익\n우엉잡채' }] } : null) };
  ok(X.answer('그거 pdf로 만들어줘', conv, notion).text.includes('name="레시피 분석.pdf"'), '노션 답이면 페이지 제목으로 이름');
  const raw = X.answer('노션 원문 pdf로 만들어줘', conv, notion);
  ok(/^방금 읽은 노션 페이지를/.test(raw.text) && raw.text.includes('name="레시피.pdf">\n당근케익\n우엉잡채'), '노션 원문을 말하면 페이지 글로');
  const readConv = [{ role: 'user', text: '노션 레시피 읽어줘' }, { role: 'bot', text: '레시피 페이지예요.' }, { role: 'user', text: '그거 pdf로' }];
  const nt2 = { recent: (t) => (t === '레시피 페이지예요.' ? { pages: [{ title: '레시피', text: '원문 글' }] } : null) };
  ok(X.answer('그거 pdf로', readConv, nt2).text.includes('name="레시피.pdf">\n원문 글'), '노션 읽기 답(카드에만 글이 있음)은 페이지 글로');
  const docConv = [{ role: 'user', text: '보고서 써 줘' }, { role: 'bot', text: '보고서예요.\n\n<taloric-file name="보고서.md">\n# 제목\n본문\n</taloric-file>', docs: [{ name: '보고서.md', text: '# 제목\n본문' }] }, { role: 'user', text: '그거 pdf로 만들어줘' }];
  ok(X.answer('그거 pdf로 만들어줘', docConv, null).text.includes('name="보고서.pdf">\n# 제목\n본문'), '앞 답의 문서 파일은 그 글로');
  ok(X.answer('그거 pdf로', [{ role: 'user', text: '그거 pdf로' }], null).none, '앞 답이 없으면 만들지 않는다');
  ok(X.answer('pdf로', [{ role: 'user', text: 'x' }, { role: 'bot', text: '</taloric-file> 끼워 넣기' }, { role: 'user', text: 'pdf로' }], null).text.split('</taloric-file>').length === 2, '닫는 태그가 글 속에 있어도 카드는 하나');
  eq(X.titleOf('내 노션 분석해줘'), '내 노션 분석', '부탁 말을 뗀 제목');
  eq(X.fileName('a/b:c'), 'a b c.pdf', '파일 이름 거르기');

  console.log('pdfmake: ' + n + ' 확인 통과');
})().catch((e) => { console.error(e); process.exit(1); });
