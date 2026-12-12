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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function topDays(getJson, days, o) {
  const gap = o && o.gap != null ? o.gap : 300, wait = o && o.wait != null ? o.wait : 3000;
  const total = new Map(); let ok = 0, tried = 0, e429 = 0;
  const t0 = Date.now(), log = (o && o.log) || (() => {}), deadline = o && o.deadlineMs ? t0 + o.deadlineMs : Infinity;
  const p2 = (n) => String(n).padStart(2, '0');
  for (const { y, m, d } of days) {
    if (Date.now() > deadline) { log('  시간이 다 돼서 ' + tried + '일까지만 읽었어요'); break; }
    tried++; if (tried % 30 === 0) log('  조회수 ' + tried + '/' + days.length + '일 읽음(성공 ' + ok + ', 429 ' + e429 + '번, ' + Math.round((Date.now() - t0) / 1000) + '초)');
    let j;
    // 위키미디어는 빠르게 부르면 429 를 준다: 간격을 두고, 429·5xx 는 늘려 가며 다시 시도한다. 404(그날 자료 없음)는 건너뛴다
    for (let a = 0; a < 6; a++) {
      if (gap) await sleep(gap);
      try { j = await getJson('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/ko.wikipedia/all-access/' + y + '/' + p2(m) + '/' + p2(d)); break; }
      catch (e) { j = null; if (!/HTTP (429|5\d\d)/.test(String(e.message))) break; e429++; await sleep(wait * Math.pow(2, a)); }
    }
    if (!j) continue;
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

// 위키백과 덤프(stub-meta-current: 글마다 본문 바이트 수만 있고 본문은 없다)에서 "충분히 긴 본문 글" 후보를 고른다.
// 조회수 순위는 하루 상위 1,000개 x 1년으로도 2만 5천 제목뿐이라 대량 수집에는 모자란다. 길이를 품질 대리로 쓴다(짧은 토막 글이 많아서).
// chunks: 풀린 XML 조각들(문자열 또는 Buffer)을 내놓는 비동기 반복자. 한 글씩 잘라 읽어서 메모리는 작게 쓴다.
const LIST_LIKE = /(목록|연표|동음이의|둘러보기| 일람|분류)$|^(.*의 )?(목록|역사 연표)/;
async function dumpCandidates(chunks, o) {
  const min = (o && o.minBytes) || 6000, out = []; let buf = '', pages = 0, redirects = 0, other = 0, short = 0, listy = 0;
  const take = (page) => {
    pages++;
    const ns = /<ns>(-?\d+)<\/ns>/.exec(page), ti = /<title>([^<]*)<\/title>/.exec(page);
    if (!ns || !ti || ns[1] !== '0') { other++; return; }
    if (/<redirect\b/.test(page)) { redirects++; return; }
    const by = /<text\b[^>]*\bbytes="(\d+)"/.exec(page);
    if (!by || Number(by[1]) < min) { short++; return; }
    const title = ti[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;/g, "'");
    if (X.NOT_ARTICLE.test(title)) { other++; return; }
    if (LIST_LIKE.test(title)) { listy++; return; }
    out.push([title, Number(by[1])]);
  };
  for await (const c of chunks) {
    buf += typeof c === 'string' ? c : c.toString('utf8');
    let i;
    while ((i = buf.indexOf('</page>')) >= 0) { const start = buf.lastIndexOf('<page>', i); if (start >= 0) take(buf.slice(start, i)); buf = buf.slice(i + 7); }
    if (buf.length > 5e6) buf = buf.slice(-1e6);   // 깨진 조각이 쌓이지 않게
  }
  return { pages, redirects, other, short, listy, items: out };
}

// 덤프에서 고른 후보를 제목 해시 순으로 늘어놓는다(같은 입력이면 같은 순서, 길이·주제에 치우치지 않음)
const byHash = (items) => items.map(([t]) => [crypto.createHash('sha1').update(t).digest('hex'), t]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]);

const titlesHash = (titles) => crypto.createHash('sha256').update(JSON.stringify({ kind: 'wikibulk', titles })).digest('hex');
const idOf = (t) => 'wikipedia/ko/' + t.replace(/ /g, '_');

module.exports = { dumpCandidates, byHash, lastDays, topDays, titlesHash, idOf };
