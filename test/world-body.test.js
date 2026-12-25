'use strict';
// 실행: node test/world-body.test.js   (tools/art/world-body.js: 위키백과 글 속 사진 설명을 읽어 본문 사진 표를 만든다. 가짜 위키 응답으로 돌고 바깥에 접속하지 않는다)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = require('../tools/art/world-body.js'), A = require('../js/art.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 글 모양 읽기
const t1 = '앞 [[파일:Boudhanath.jpg|섬네일|300px|오른쪽|[[보드나트]] 사원]] 뒤 [[File:Nepal_flag.svg|thumb|국기]] <gallery>\n파일:Everest.jpg|[[에베레스트 산]]\n</gallery> [[파일:X.jpg|섬네일|{{틀|a}} [[파일:안쪽.jpg]] 설명]]';
const fl = B.fileLinks(t1);
ok(fl.length === 4 && fl[0].file === 'Boudhanath.jpg' && fl[0].caption === '[[보드나트]] 사원', '파일 링크와 설명(옵션 건너뜀, 안쪽 링크 유지): ' + JSON.stringify(fl[0]));
ok(fl.some((f) => f.file === 'Everest.jpg' && f.caption === '[[에베레스트 산]]'), 'gallery 줄');
ok(B.subjectOf("'''[[보드나트|보드나트 사원]]'''의 야경") === '보드나트' && B.subjectOf('[[에펠탑]]') === '에펠탑' && B.subjectOf('설명만 있음') === '' && B.subjectOf('[[분류:a]]') === '' && B.subjectOf('[[네팔#역사|역사]]') === '네팔', '대상 이름은 설명이 링크로 시작할 때의 그 글');
ok(B.subjectOf('카트만두의 [[보드나트]]') === '' && B.subjectOf('[[1917년]]에 찍은 거리') === '' && B.subjectOf('[[3월 5일]]의 모습') === '', '설명 중간의 링크, 날짜·연도 링크는 대상이 아님');

ok(B.BODY.test('음순') && B.BODY.test('항문 성교') && !B.BODY.test('에펠탑') && !B.BODY.test('네팔'), '성·신체 부위 글은 거름');
const meta = (lic, extra) => Object.assign({ LicenseShortName: { value: lic }, Artist: { value: 'Someone' } }, extra || {});
const WIKI = {
  '네팔': '[[파일:Boudhanath.jpg|섬네일|[[보드나트]] 사원]]\n[[파일:Everest.jpg|thumb|[[에베레스트 산]]]]\n[[파일:Nepal_flag.svg|thumb|[[네팔의 국기]]]]\n[[파일:NC.jpg|thumb|[[비상업 사진]]]]\n[[파일:Person.jpg|thumb|[[아무개]]]]\n[[파일:Nolink.jpg|thumb|링크 없는 설명]]\n[[파일:Small.jpg|thumb|[[작은 사진]]]]',
  '사진 없는 글': '본문만 있어요.',
  '성인 글': ''
};
const SUBJ = { '보드나트': 'Q1', '에베레스트 산': 'Q2', '네팔의 국기': 'Q3', '비상업 사진': 'Q4', '아무개': 'Q5', '작은 사진': 'Q6' };
const KIND = { Q1: 'Q570116', Q2: 'Q8502', Q3: 'Q14660', Q4: 'Q570116', Q5: 'Q5', Q6: 'Q570116' };
const FILE = {
  'Boudhanath.jpg': { extmetadata: meta('CC BY-SA 4.0'), width: 2000, mime: 'image/jpeg' },
  'Everest.jpg': { extmetadata: meta('Public domain', { Artist: { value: 'Unknown' } }), width: 800, mime: 'image/png' },
  'NC.jpg': { extmetadata: meta('CC BY-NC 4.0'), width: 2000, mime: 'image/jpeg' },
  'Person.jpg': { extmetadata: meta('CC BY 4.0'), width: 2000, mime: 'image/jpeg' },
  'Small.jpg': { extmetadata: meta('CC0'), width: 300, mime: 'image/jpeg' }
};
const hosts = [];
async function api(base, p) {
  hosts.push(base.split('/')[2]);
  if (base.includes('ko.wikipedia')) {
    if (p.prop === 'revisions') return { query: { pages: p.titles.split('|').map((t) => (t in WIKI ? { title: t, revisions: [{ slots: { main: { content: WIKI[t] } } }] } : { title: t, missing: true })) } };
    return { query: { pages: p.titles.split('|').map((t) => (SUBJ[t] ? { title: t, pageprops: { wikibase_item: SUBJ[t] } } : { title: t, missing: true })) } };
  }
  if (base.includes('wikidata')) { const e = {}; p.ids.split('|').forEach((q) => { e[q] = { claims: { P31: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: KIND[q] } } } }] } }; }); return { entities: e }; }
  return { query: { pages: p.titles.split('|').map((f) => { const i = FILE[f.replace(/^File:/, '')]; return i ? { title: f, imageinfo: [i] } : { title: f }; }) } };
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbody-'));
  const r = await B.run({ titles: ['네팔', '사진 없는 글', '없는 글'], out: dir, max: 50 }, { api, log: () => {} });
  ok(r.added === 2 && r.total === 2, '허용된 두 장만 들어감: ' + JSON.stringify(r.stat) + JSON.stringify(r.why));
  ok(r.why.license === 1 && r.why.kind === 1 && r.why.nolink === 1 && r.why.size === 1, '뺀 이유(NC 1, 사람 1, 링크 없음 1, 작음 1): ' + JSON.stringify(r.why));
  ok(hosts.every((h) => /ko\.wikipedia\.org|www\.wikidata\.org|commons\.wikimedia\.org/.test(h)), '위키 쪽 세 곳만 접속');
  const st = B.readBody(dir), arr = st.by.get('네팔');
  ok(arr.length === 2 && arr[0].n === '보드나트' && arr[0].c === 'Someone, CC BY-SA 4.0' && arr[1].n === '에베레스트 산' && arr[1].c === '위키미디어 공용, 공개 도메인' && arr.every((e) => A.worldSrc(e.u)), '두 장의 이름·출처: ' + JSON.stringify(arr));
  ok(st.seen.has('네팔') && st.seen.has('사진 없는 글'), '사진이 없는 글도 본 글로 적어 둠');
  ok(fs.readdirSync(dir).length === 256 && fs.existsSync(path.join(dir, A.shardOf('네팔') + '.json')), '칸 256개 모두 씀(화면이 404 를 만나지 않게)');
  // 다시 돌리면 본 글은 건너뛰고 새 글만
  hosts.length = 0;
  const r2 = await B.run({ titles: ['네팔', '사진 없는 글'], out: dir, max: 50 }, { api, log: () => {} });
  ok(r2.stat.cand === 0 && hosts.length === 0 && r2.total === 2, '이미 본 글은 다시 묻지 않음');
  // 한 글에 per 장까지
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'wbody-'));
  const r3 = await B.run({ titles: ['네팔'], out: dir2, per: 1 }, { api, log: () => {} });
  ok(r3.total === 1, '글당 장 수 제한');
  console.log('world-body: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
