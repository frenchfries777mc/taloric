#!/usr/bin/env node
/* 세상 그림 표 모으기: 한국어 위키백과에서 많이 읽히는 글의 대표 사진을 위키미디어 공용(Commons)에서 찾아 assets/art/world/xx.json 에 넣는다.
   사진은 내려받아 저장하지 않는다(화면이 upload.wikimedia.org 의 500px 작은 그림 주소를 만든다). 표에는 글 제목, 이름, 파일 경로, 출처·라이선스만 든다.
   그림은 이름으로 검색해서 찾지 않는다. 글 → Wikidata 항목(QID) → 그 항목이 가진 대표 이미지(P18) → 공용 파일 정보 순으로만 이어진다.
   뺀다: 사람(얼굴 사진), 동음이의·목록 글, 성인 글, 대표 이미지가 없는 글, 허용 라이선스(CC BY, CC BY-SA, CC0, 공개 도메인)가 아닌 사진(NC·ND 포함),
         사용 제한 표시가 있는 사진, 너무 작은 사진(가로 500px 미만), jpg·png 가 아닌 파일(svg 지도·로고 등).
   네트워크는 GitHub Actions(.github/workflows/world-art-collect.yml)에서만 쓴다. 시험은 가짜 api 로 돈다(test/world-collect.test.js).
   실행: node tools/art/world-collect.js [--top 1500] [--months 12] [--max 800] [--titles 글제목파일(줄마다 하나)] [--out assets/art/world] */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const L = require('../../knowledge/wikiextra/lib');
const W = require('../../knowledge/wikipedia/lib');
const ART = require('../../js/art.js');

const KO = 'https://ko.wikipedia.org/w/api.php', WD = 'https://www.wikidata.org/w/api.php', CM = 'https://commons.wikimedia.org/w/api.php';
// Wikidata "무엇의 하나(P31)" 가 이 중 하나면 뺀다: 사람, 가상 인물, 동음이의, 목록, 틀, 위키 안내 글, 성·이름
const BLOCK = new Set(['Q5', 'Q15632617', 'Q4167410', 'Q13406463', 'Q11266439', 'Q14204246', 'Q4167836', 'Q101352', 'Q202444', 'Q12308941', 'Q11879590']);
const LICENSE_OK = /^(?:CC BY(?:-SA)? [0-9.]+(?: [A-Za-z-]{2,8})?|CC0(?: 1\.0)?|Public domain)$/i;
const MIN_WIDTH = 500;

const norm = (s) => String(s || '').replace(/_/g, ' ').trim();
const stripTags = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '').replace(/&gt;/g, '').replace(/&nbsp;/g, ' ').replace(/&#\d+;|&[a-z]+;/g, ' ').replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim();

// "파리 (프랑스)" → "파리". 너무 짧거나 길면 ''.
function displayName(title) {
  const n = String(title).replace(/\s*\([^)]*\)\s*$/, '').trim();
  return n.length >= 2 && n.length <= 30 ? n : '';
}
// 파일 이름 → 작은 그림 경로 조각 "a/ab/이름.jpg" (공용 저장 규칙: 밑줄 이름의 md5 앞 한 글자/두 글자). 화면의 worldSrc 가 받는 모양이어야 한다.
function filePath(name) {
  const f = norm(name).replace(/ /g, '_'), h = crypto.createHash('md5').update(f).digest('hex');
  const u = h[0] + '/' + h.slice(0, 2) + '/' + encodeURIComponent(f).replace(/'/g, '%27');
  return ART.worldSrc(u) ? u : '';
}
function claimsOf(ent, prop) {
  const arr = (ent && ent.claims && ent.claims[prop]) || [];
  const pref = arr.filter((c) => c.rank === 'preferred'), use = (pref.length ? pref : arr.filter((c) => c.rank !== 'deprecated'));
  return use.map((c) => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter((v) => v != null);
}
// 대상 한 개를 고른다. 이유와 함께 { ok, why } / { ok, entry }.
function judge(title, ent, info) {
  if (L.isAdult(title, '')) return { ok: false, why: 'adult' };
  const kinds = claimsOf(ent, 'P31').map((v) => v && v.id);
  if (kinds.some((k) => BLOCK.has(k))) return { ok: false, why: 'kind' };
  const imgs = claimsOf(ent, 'P18').filter((v) => typeof v === 'string');
  if (!imgs.length) return { ok: false, why: 'noimage' };
  const name = norm(imgs[0]), n = displayName(title);
  if (!n) return { ok: false, why: 'name' };
  if (!info) return { ok: false, why: 'noinfo' };
  const f = fileCheck(name, info); if (!f.ok) return f;
  return { ok: true, entry: { t: title, n, u: f.u, c: f.c } };
}
// 공용 파일 한 개를 쓸 수 있는지: 허용 라이선스(CC BY, CC BY-SA, CC0, 공개 도메인, NC·ND 제외), 사용 제한 없음, jpg·png, 가로 500px 이상. 쓸 수 있으면 화면이 받는 경로 u 와 출처 글 c 를 함께 돌려준다.
function fileCheck(name, info) {
  const m = info.extmetadata || {}, val = (k) => stripTags(m[k] && m[k].value);
  const lic = val('LicenseShortName');
  if (!LICENSE_OK.test(lic) || /(?:^|[ -])N[CD](?:[ -]|$)/.test(lic)) return { ok: false, why: 'license' };
  if (val('NonFree') || val('Restrictions')) return { ok: false, why: 'restricted' };
  if (!/^image\/(?:jpeg|png)$/.test(info.mime || '') || !(info.width >= MIN_WIDTH)) return { ok: false, why: 'size' };
  const u = filePath(name); if (!u) return { ok: false, why: 'path' };
  let artist = val('Artist').slice(0, 50).replace(/\s*[,;].*$/, '').trim();
  if (!artist || /^(?:unknown|anonymous|not provided|uploaded by)/i.test(artist)) artist = '위키미디어 공용';
  const lic2 = /^public domain$/i.test(lic) ? '공개 도메인' : lic.replace(/^cc0.*/i, 'CC0');
  return { ok: true, u, c: artist + ', ' + lic2 };
}

// 표 파일 읽기·쓰기: 글 제목으로 256칸(shardOf)에 나눈다.
function readShards(dir) {
  const all = new Map();
  if (!fs.existsSync(dir)) return all;
  fs.readdirSync(dir).filter((f) => /^[0-9a-f]{2}\.json$/.test(f)).forEach((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    (j.e || []).forEach((e) => all.set(e.t, e));
  });
  return all;
}
function writeShards(dir, all) {
  fs.mkdirSync(dir, { recursive: true });
  const by = {};
  all.forEach((e) => { (by[ART.shardOf(e.t)] = by[ART.shardOf(e.t)] || []).push(e); });
  Object.keys(by).forEach((s) => fs.writeFileSync(path.join(dir, s + '.json'), JSON.stringify({ v: 1, e: by[s].sort((a, b) => (a.t < b.t ? -1 : 1)) })));
  return Object.keys(by).length;
}

async function run(opt, deps) {
  deps = deps || {};
  const api = deps.api || W.apiClient({ fetch: deps.fetch, gap: opt.gap == null ? 300 : opt.gap, wait: opt.wait });
  const getJson = deps.getJson || (async (u) => { const r = await fetch(u, { headers: { 'user-agent': W.UA } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const log = deps.log || ((s) => console.log(s));
  const have = readShards(opt.out), stat = { cand: 0, dup: 0, noqid: 0, added: 0 };
  const why = {};
  let titles;
  if (opt.titles) titles = opt.titles.map(norm);
  else titles = (await L.topViews(getJson, L.lastMonths(deps.now || new Date(), opt.months || 12))).map((x) => x[0]).slice(0, opt.top || 1500);
  titles = titles.filter((t) => { if (have.has(t)) { stat.dup++; return false; } return true; });
  stat.cand = titles.length;
  const added = [];
  let stopped = '';
  for (let i = 0; i < titles.length && added.length < (opt.max || 800); i += 50) {
    try {
    const part = titles.slice(i, i + 50);
    const kj = await api(KO, { action: 'query', titles: part.join('|'), redirects: '1', prop: 'pageprops', ppprop: 'wikibase_item' });
    const pages = (kj.query && kj.query.pages) || [], q2t = {}, qids = [];
    pages.forEach((p) => { const q = p.pageprops && p.pageprops.wikibase_item; if (!q || p.missing) { stat.noqid++; return; } q2t[q] = p.title; qids.push(q); });
    if (!qids.length) continue;
    const wj = await api(WD, { action: 'wbgetentities', ids: qids.join('|'), props: 'claims' });
    const ents = wj.entities || {}, files = {};
    qids.forEach((q) => { const im = claimsOf(ents[q], 'P18').filter((v) => typeof v === 'string')[0]; if (im) files[norm(im)] = 1; });
    const infos = {};
    const fl = Object.keys(files);
    for (let k = 0; k < fl.length; k += 50) {
      const cj = await api(CM, { action: 'query', titles: fl.slice(k, k + 50).map((f) => 'File:' + f).join('|'), prop: 'imageinfo', iiprop: 'extmetadata|size|mime', iiextmetadatafilter: 'LicenseShortName|Artist|Restrictions|NonFree' });
      ((cj.query && cj.query.pages) || []).forEach((p) => { const ii = p.imageinfo && p.imageinfo[0]; if (ii) infos[norm(String(p.title).replace(/^File:/, ''))] = { extmetadata: ii.extmetadata, width: ii.width, mime: ii.mime }; });
    }
    qids.forEach((q) => {
      const title = q2t[q], ent = ents[q], im = claimsOf(ent, 'P18').filter((v) => typeof v === 'string')[0];
      if (have.has(title)) { stat.dup++; return; }
      const r = judge(title, ent, im ? infos[norm(im)] : null);
      if (!r.ok) { why[r.why] = (why[r.why] || 0) + 1; return; }
      r.entry.q = q;
      have.set(title, r.entry); added.push(r.entry); stat.added++;
    });
    log('…' + Math.min(i + 50, titles.length) + '/' + titles.length + ' 글 확인, 지금까지 ' + added.length + '개 추가');
    } catch (e) { stopped = String(e && e.message || e); log('위키 응답 오류로 여기서 멈추고 지금까지 모은 것만 저장해요: ' + stopped); break; }   // 서버가 바쁘면(maxlag) 중간까지 모은 것은 버리지 않는다
  }
  const shards = opt.dry ? 0 : writeShards(opt.out, have);
  return { stat, why, added, total: have.size, shards, stopped };
}

function args(argv) {
  const o = { out: path.join(__dirname, '..', '..', 'assets', 'art', 'world') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--top') { o.top = +v; i++; } else if (a === '--months') { o.months = +v; i++; } else if (a === '--max') { o.max = +v; i++; }
    else if (a === '--out') { o.out = v; i++; } else if (a === '--titles') { o.titles = fs.readFileSync(v, 'utf8').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); i++; } else if (a === '--dry') o.dry = true;
  }
  return o;
}

if (require.main === module) {
  run(args(process.argv.slice(2))).then((r) => {
    const md = ['## 세상 그림 표', '', '- 새 글 후보 ' + r.stat.cand + '개(이미 표에 있어 뺀 ' + r.stat.dup + '개), 위키데이터 항목 없음 ' + r.stat.noqid + '개', (r.stopped ? '- 위키 서버가 바빠 중간에 멈췄어요(' + r.stopped + '). 다시 실행하면 이어서 모아요.\n' : '') + '- **추가 ' + r.stat.added + '개**, 표 전체 ' + r.total + '개(' + r.shards + '칸)',
      '- 뺀 이유: ' + (Object.keys(r.why).length ? Object.keys(r.why).map((k) => ({ adult: '성인 글', kind: '사람·목록·동음이의', noimage: '대표 사진 없음', name: '이름 모양', noinfo: '파일 정보 없음', license: '허용 안 되는 라이선스', restricted: '사용 제한 표시', size: '작거나 jpg·png 아님', path: '파일 이름' }[k] || k) + ' ' + r.why[k]).join(', ') : '없음')].join('\n');
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  }).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { run, judge, fileCheck, BLOCK, KO, WD, CM, norm, stripTags, filePath, displayName, claimsOf, readShards, writeShards, LICENSE_OK };
