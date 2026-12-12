// 위키백과 대량 수집: 하루 단위 조회수 상위(하루 1,000개)를 오래 모아서 후보 제목을 크게 늘린다. 검색 전용, 학습에는 쓰지 않는다.
// 라이선스: 위키백과 글 CC BY-SA 4.0. 글 본문은 계획에 싣지 않고(제목만) 넣는 순간에 받아 온다. 계획 파일이 작아야 저장소에 올릴 수 있다.
'use strict';
const crypto = require('crypto');
const X = require('../wikiextra/lib');

// 최근 n 일(어제부터 거꾸로, 위키미디어 집계는 하루쯤 늦다)
function lastDays(now, n) {
  const out = [], d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let i = 0; i < n; i++) { d.setUTCDate(d.getUTCDate() - 1); out.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }); }
  return out;
}

// 하루 상위 목록을 날마다 합친다. 못 읽는 날(404 등)은 건너뛴다. 합계 조회수 큰 순
async function topDays(getJson, days) {
  const total = new Map(); let ok = 0;
  const p2 = (n) => String(n).padStart(2, '0');
  for (const { y, m, d } of days) {
    let j;
    try { j = await getJson('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/ko.wikipedia/all-access/' + y + '/' + p2(m) + '/' + p2(d)); } catch (e) { continue; }
    const arts = j && j.items && j.items[0] && j.items[0].articles || [];
    if (arts.length) ok++;
    arts.forEach((a) => {
      const t = String(a.article || '').replace(/_/g, ' ');
      if (!t || X.NOT_ARTICLE.test(t)) return;
      total.set(t, (total.get(t) || 0) + (Number(a.views) || 0));
    });
  }
  return { ok, ranked: Array.from(total.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)) };
}

const titlesHash = (titles) => crypto.createHash('sha256').update(JSON.stringify({ kind: 'wikibulk', titles })).digest('hex');
const idOf = (t) => 'wikipedia/ko/' + t.replace(/ /g, '_');

module.exports = { lastDays, topDays, titlesHash, idOf };
