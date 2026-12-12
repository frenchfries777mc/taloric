// 위키백과 추가분(조회수 상위 + 무작위)을 Oracle 서고에 넣을 계획을 만든다. 검색 전용, 학습에는 쓰지 않는다.
// 라이선스: 위키백과 글 CC BY-SA 4.0(저작자 표시 + 같은 조건). 카드에는 "위키백과, CC BY-SA 4.0" 으로 적는다.
// 이미 서고에 있는 글(위키백과, 위키 자매 사이트)과 제목이 겹치는 글은 뺀다.
'use strict';
const crypto = require('crypto');
const WM = require('../wikimedia/lib');
const CD = require('../codedocs/lib');

const CATEGORY = 'wikipedia';
const HOST = 'ko.wikipedia.org';
const LICENSE = 'Wikipedia, CC BY-SA 4.0';
const MIN_TEXT = 300;
const norm = WM.norm;
const pageUrl = (title) => WM.pageUrl(HOST, title);

// 사이트 전체가 아닌 쪽(대문, 특수 쪽, 이름공간 쪽)은 후보가 아니다.
const NOT_ARTICLE = /^(대문|위키백과:|특수:|틀:|분류:|파일:|도움말:|포털:|사용자:)|:/;
// 성인·음란 글은 뺀다(제목 또는 본문 앞부분에 이 낱말이 있으면)
const ADULT = /포르노|야동|에로|음란|성행위|성관계|자위|섹스|AV\s?배우|성인\s?(?:영화|비디오|배우|사이트)|누드/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 조회수 상위 (월별 상위 1,000개). getJson(url) → JSON
async function topViews(getJson, months) {
  const total = new Map();
  for (const { y, m } of months) {
    const mm = String(m).padStart(2, '0');
    let j;
    try { j = await getJson('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/ko.wikipedia/all-access/' + y + '/' + mm + '/all-days'); } catch (e) { continue; }
    const arts = j && j.items && j.items[0] && j.items[0].articles || [];
    arts.forEach((a) => {
      const t = String(a.article || '').replace(/_/g, ' ');
      if (!t || NOT_ARTICLE.test(t)) return;
      total.set(t, (total.get(t) || 0) + (Number(a.views) || 0));
    });
  }
  return Array.from(total.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

// 가장 최근 완료된 달부터 거꾸로 n 개월
function lastMonths(now, n) {
  const out = []; let y = now.getUTCFullYear(), m = now.getUTCMonth();   // m: 0부터, 지난달 = m(1부터 셀 때)
  if (m === 0) { y--; m = 12; }
  for (let i = 0; i < n; i++) { out.push({ y, m }); m--; if (m === 0) { y--; m = 12; } }
  return out;
}

// 무작위 본문 쪽 후보(리다이렉트 아님). 한 번에 최대 500개
async function randomTitles(api, n) {
  const out = new Set();
  for (let i = 0; i < 20 && out.size < n; i++) {
    const j = await api('https://' + HOST + '/w/api.php', { action: 'query', list: 'random', rnnamespace: '0', rnfilterredir: 'nonredirects', rnlimit: '500' });
    ((j.query && j.query.random) || []).forEach((p) => { if (p.title && !NOT_ARTICLE.test(p.title)) out.add(p.title); });
  }
  return Array.from(out);
}

const isAdult = (title, text) => ADULT.test(title) || ADULT.test(String(text || '').slice(0, 400));

function planHash(items) { return crypto.createHash('sha256').update(JSON.stringify({ chunk: 500, items: items.map((x) => [x.id, x.title, x.text]) })).digest('hex'); }

module.exports = { CATEGORY, HOST, LICENSE, MIN_TEXT, norm, pageUrl, NOT_ARTICLE, ADULT, topViews, lastMonths, randomTitles, isAdult, planHash, extract: (api, t) => WM.extract(api, HOST, t), cut: WM.cut, estimate: CD.estimate };
