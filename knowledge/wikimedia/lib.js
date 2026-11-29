// 위키미디어 자매 사이트(한국어 위키책·위키배움터·위키문헌)에서 위키백과와 겹치지 않는 글을 골라 서고에 넣을 계획을 만든다. 검색 전용, 학습에는 쓰지 않는다.
// 라이선스: 글 CC BY-SA 4.0(저작자 표시 + 같은 조건). 위키문헌 원문은 대부분 저작권이 끝난 글이다. 카드에는 "프로젝트, CC BY-SA 4.0" 으로 적는다.
'use strict';
const crypto = require('crypto');
const W = require('../wikipedia/lib');
const CD = require('../codedocs/lib');

const CATEGORY = 'wikimedia';
const PROJECTS = {
  wikibooks: { name: '위키책', host: 'ko.wikibooks.org', license: 'Wikibooks, CC BY-SA 4.0', cap: 1500 },
  wikiversity: { name: '위키배움터', host: 'ko.wikiversity.org', license: 'Wikiversity, CC BY-SA 4.0', cap: 800 },
  wikisource: { name: '위키문헌', host: 'ko.wikisource.org', license: 'Wikisource, CC BY-SA 4.0', cap: 1500 }
};
const MIN_TEXT = 200;
const apiUrl = (host) => 'https://' + host + '/w/api.php';
const pageUrl = (host, title) => 'https://' + host + '/wiki/' + encodeURIComponent(String(title).replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':');
const norm = (t) => String(t).toLowerCase().replace(/[\s_]+/g, '').normalize('NFC');

// 이름공간 0(본문)의 리다이렉트가 아닌 쪽 이름. max 로 상한을 둔다
async function allTitles(api, host, max) {
  const out = []; let cont = null;
  for (let i = 0; i < 400 && out.length < max; i++) {
    const j = await api(apiUrl(host), { action: 'query', list: 'allpages', apnamespace: '0', apfilterredir: 'nonredirects', aplimit: '500', ...(cont || {}) });
    ((j.query && j.query.allpages) || []).forEach((p) => out.push(p.title));
    if (!j.continue) break;
    cont = j.continue;
  }
  return out.slice(0, max);
}

// 최근 60일 조회수 합. 못 읽으면 0
async function views(api, host, titles) {
  const m = new Map(titles.map((t) => [t, 0]));
  for (let i = 0; i < titles.length; i += 50) {
    const part = titles.slice(i, i + 50);
    try {
      const j = await api(apiUrl(host), { action: 'query', prop: 'pageviews', pvipdays: '60', titles: part.join('|') });
      ((j.query && j.query.pages) || []).forEach((p) => { if (p.pageviews) m.set(p.title, Object.values(p.pageviews).reduce((a, n) => a + (n || 0), 0)); });
    } catch (e) { /* 조회수를 못 읽어도 계속(순서만 덜 정확) */ }
  }
  return m;
}

const headings = (t) => String(t).replace(/^={2,}\s*(.*?)\s*={2,}\s*$/gm, (m, h) => h ? '## ' + h : '');

// 본문(평문)은 한 번에 한 쪽씩만 받을 수 있다(전체 본문은 exlimit 1)
async function extract(api, host, title) {
  const j = await api(apiUrl(host), { action: 'query', prop: 'extracts', explaintext: '1', exsectionformat: 'wiki', redirects: '1', titles: title });
  const p = ((j.query && j.query.pages) || [])[0];
  return p && p.extract ? headings(p.extract) : '';
}

function cut(text) { return CD.cutDoc(String(text).replace(/\n{3,}/g, '\n\n'), 4000); }

function planHash(items, chunk) {
  return crypto.createHash('sha256').update(JSON.stringify({ chunk: chunk || 500, items: items.map((x) => [x.id, x.title, x.text]) })).digest('hex');
}

module.exports = { CATEGORY, PROJECTS, MIN_TEXT, apiUrl, pageUrl, norm, allTitles, views, extract, cut, planHash, estimate: CD.estimate };
