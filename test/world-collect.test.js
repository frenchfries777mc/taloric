'use strict';
// 실행: node test/world-collect.test.js   (tools/art/world-collect.js: 글 → 위키데이터 → 대표 이미지 → 공용 파일 정보 순으로만 잇고, 사람·허용 안 되는 라이선스·작은 사진은 뺀다. 가짜 api 로, 네트워크 없이)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../tools/art/world-collect.js'), A = require('../js/art.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const P31 = (id) => ({ P31: [{ rank: 'normal', mainsnak: { datavalue: { value: { id } } } }] });
const P18 = (f) => ({ P18: [{ rank: 'normal', mainsnak: { datavalue: { value: f } } }] });
const meta = (lic, extra) => Object.assign({ LicenseShortName: { value: lic }, Artist: { value: '<a href="x">Benh Lieu Song</a>' } }, extra || {});
const DB = {
  '에펠탑': { q: 'Q243', claims: Object.assign(P31('Q570116'), P18('Tour Eiffel Wikimedia Commons.jpg')), info: { extmetadata: meta('CC BY-SA 4.0'), width: 3000, mime: 'image/jpeg' } },
  '아이유': { q: 'Q1', claims: Object.assign(P31('Q5'), P18('IU.jpg')), info: { extmetadata: meta('CC BY 3.0'), width: 2000, mime: 'image/jpeg' } },
  '파리 (프랑스)': { q: 'Q90', claims: Object.assign(P31('Q484170'), P18('Paris.jpg')), info: { extmetadata: meta('Public domain', { Artist: { value: 'Unknown' } }), width: 800, mime: 'image/png' } },
  '비상업 사진': { q: 'Q3', claims: Object.assign(P31('Q1'), P18('NC.jpg')), info: { extmetadata: meta('CC BY-NC 4.0'), width: 2000, mime: 'image/jpeg' } },
  '작은 사진': { q: 'Q4', claims: Object.assign(P31('Q1'), P18('Small.jpg')), info: { extmetadata: meta('CC0'), width: 300, mime: 'image/jpeg' } },
  '지도': { q: 'Q5', claims: Object.assign(P31('Q1'), P18('Map.svg')), info: { extmetadata: meta('CC BY 4.0'), width: 2000, mime: 'image/svg+xml' } },
  '제한 사진': { q: 'Q6', claims: Object.assign(P31('Q1'), P18('R.jpg')), info: { extmetadata: meta('CC BY 4.0', { Restrictions: { value: 'personality' } }), width: 2000, mime: 'image/jpeg' } },
  '사진 없는 글': { q: 'Q7', claims: P31('Q1'), info: null },
  '목록': { q: 'Q8', claims: Object.assign(P31('Q13406463'), P18('L.jpg')), info: { extmetadata: meta('CC0'), width: 2000, mime: 'image/jpeg' } }
};
const calls = [];
async function api(base, p) {
  calls.push(base.split('/')[2]);
  if (base.includes('ko.wikipedia')) return { query: { pages: p.titles.split('|').map((t) => DB[t] ? { title: t, pageprops: { wikibase_item: DB[t].q } } : { title: t, missing: true }) } };
  if (base.includes('wikidata')) { const e = {}; p.ids.split('|').forEach((q) => { const t = Object.keys(DB).find((k) => DB[k].q === q); e[q] = { claims: DB[t].claims }; }); return { entities: e }; }
  const pages = p.titles.split('|').map((f) => { const t = Object.keys(DB).find((k) => DB[k].claims.P18 && DB[k].claims.P18[0].mainsnak.datavalue.value === f.replace(/^File:/, '')); return DB[t] && DB[t].info ? { title: f, imageinfo: [DB[t].info] } : { title: f, missing: true }; });
  return { query: { pages } };
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-'));
  const titles = Object.keys(DB).concat(['없는 글']);
  const r = await C.run({ titles, out: dir, max: 100 }, { api, log: () => {} });
  ok(r.stat.added === 2 && r.total === 2, '허용된 두 글만 들어감: ' + JSON.stringify(r.stat) + JSON.stringify(r.why));
  ok(r.why.kind === 2 && r.why.license === 1 && r.why.size === 2 && r.why.restricted === 1 && r.why.noimage === 1, '뺀 이유(사람·목록 2, NC 1, 작음·svg 2, 제한 1, 사진 없음 1): ' + JSON.stringify(r.why));
  ok(r.stat.noqid === 1, '위키데이터 항목 없는 글');
  ok(calls.every((h) => /ko\.wikipedia\.org|www\.wikidata\.org|commons\.wikimedia\.org/.test(h)), '위키 쪽 세 곳만 접속');
  const m = C.readShards(dir), e = m.get('에펠탑'), p = m.get('파리 (프랑스)');
  ok(e.q === 'Q243' && e.n === '에펠탑' && e.u === 'a/a8/Tour_Eiffel_Wikimedia_Commons.jpg' && e.c === 'Benh Lieu Song, CC BY-SA 4.0', '에펠탑 항목: ' + JSON.stringify(e));
  ok(p.n === '파리' && p.c === '위키미디어 공용, 공개 도메인' && A.worldSrc(p.u), '파리: 괄호 뺀 이름, 작가 모름, 공개 도메인');
  ok(fs.readdirSync(dir).every((f) => /^[0-9a-f]{2}\.json$/.test(f)) && fs.existsSync(path.join(dir, A.shardOf('에펠탑') + '.json')), '칸 파일 이름이 화면 계산(shardOf)과 같음');
  // 다시 돌리면 이미 있는 글은 건너뜀
  calls.length = 0;
  const r2 = await C.run({ titles, out: dir, max: 100 }, { api, log: () => {} });
  ok(r2.stat.added === 0 && r2.total === 2 && r2.stat.dup === 2, '두 번째는 새로 넣는 게 없음: ' + JSON.stringify(r2.stat));
  // 화면 쪽이 이 표로 그림을 고르는지: 에펠탑 글을 읽고 에펠탑을 말하면 그림
  const idx = { v: 2, g: { world: [{ n: e.n, f: 'world/' + e.t, t: e.t, u: e.u, c: e.c }] } };
  const ev = { state: 'ok', items: [{ id: 'x', title: '에펠탑', url: 'https://ko.wikipedia.org/wiki/%EC%97%90%ED%8E%A0%ED%83%91', sent: true }] };
  ok(A.choose(['에펠탑은 철탑이에요. 높이가 330미터예요.'], A.termsFor(idx, ['world']), '에펠탑이 뭐야?', ev), '표 → 화면 규칙 연결');
  ok(C.displayName('가') === '' && C.displayName('가나다 (동음)') === '가나다' && C.displayName('가'.repeat(40)) === '', '이름 모양');
  // 중간에 위키가 응답하지 않으면 그때까지 모은 것은 저장하고 멈춘다
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'world2-')); let k = 0;
  const flaky = async (b, p) => { if (b.includes('ko.wikipedia') && ++k > 1) throw new Error('maxlag'); return api(b, p); };
  const many = ['에펠탑'].concat(Array.from({ length: 60 }, (_, i) => '없는 글 ' + i));
  const r3 = await C.run({ titles: many, out: dir2, max: 100 }, { api: flaky, log: () => {} });
  ok(r3.stopped === 'maxlag' && r3.stat.added === 1 && C.readShards(dir2).has('에펠탑'), '두 번째 묶음에서 멈춰도 첫 묶음 결과는 저장: ' + JSON.stringify(r3.stat));
  console.log('world-collect: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
