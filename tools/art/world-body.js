#!/usr/bin/env node
/* 세상 그림 표(본문 사진): 한국어 위키백과 글 안에 실린 사진(공용 파일과 사진 설명)을 글별로 모아 assets/art/wbody/xx.json 에 넣는다.
   대표 사진 한 장(tools/art/world-collect.js)만으로는 글에 나온 다른 대상(예: 네팔 글 속 에베레스트 산, 보드나트)의 알맞은 사진이 모자라서다.
   사진은 내려받아 저장하지 않는다. 표에는 글 제목(t), 사진 속 대상 이름(n), 공용 파일 경로(u), 출처·라이선스(c)만 든다. 글 하나에 사진이 여러 장이다.
   대상 이름은 사진 설명이 위키 링크로 시작할 때 그 링크의 글 제목이다(링크로 시작하지 않는 설명은 뺀다). 이름으로 사진을 검색하지 않는다.
   뺀다: 대상이 사람·동음이의·목록이거나 성인 글인 것, 허용 라이선스(CC BY, CC BY-SA, CC0, 공개 도메인)가 아닌 사진(NC·ND 포함), 사용 제한 표시가 있는 사진, 가로 500px 미만, jpg·png 가 아닌 파일.
   쓰는 쪽(js/art.js)은 대표 사진과 같은 규칙이다: 이 답이 읽은 자료가 그 위키백과 글이고, 답에 대상 이름이 낱말로 나오고, 그 대상이 답의 중심일 때만 붙인다.
   네트워크는 GitHub Actions(.github/workflows/world-body-collect.yml)에서만 쓴다. 시험은 가짜 api 로 돈다(test/world-body.test.js).
   실행: node tools/art/world-body.js [--top 1500] [--months 12] [--max 600] [--per 6] [--titles 파일] [--out assets/art/wbody] */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('../../knowledge/wikiextra/lib');
const W = require('../../knowledge/wikipedia/lib');
const ART = require('../../js/art.js');
const C = require('./world-collect.js');
const { KO, WD, CM, BLOCK, norm, claimsOf, fileCheck, displayName } = C;

// 성·신체 부위 글은 사진 대상에서 뺀다(L.isAdult 가 글 제목만으로 못 거른 「대음순」「음문」 같은 해부 글이 첫 수집에 들어왔다)
const BODY = /음순|음문|음경|음낭|음핵|고환|성기|생식기|유방|유두|젖꼭지|자위|성교|성행위|항문|질염|월경|포경|누드|나체|섹스|성욕|오르가슴|정자|난자|임신 중절|낙태/;
const FILE_NS = /^(?:파일|File|그림|Image|사진)\s*:/i;
const OPT = /^(?:섬네일|썸네일|thumb|thumbnail|frame|framed|frameless|border|upright(?:=[\d.]+)?|right|left|center|centre|none|baseline|sub|super|top|text-top|middle|bottom|text-bottom|\d+(?:x\d+)?\s*px|x\d+px|(?:alt|link|lang|page|class|style|오른쪽|왼쪽|가운데|없음|위치|크기|설명|대체)\s*=.*)$/i;

// wikitext 에서 [[파일:이름|옵션|설명]] 을 꺼낸다(안쪽 [[링크]], {{틀}} 은 한 덩어리로 본다). <gallery> 줄("파일:이름|설명")도 읽는다. → [{ file, caption }]
function fileLinks(text) {
  const t = String(text || ''), out = [];
  let i = 0;
  while ((i = t.indexOf('[[', i)) >= 0) {
    const head = t.slice(i + 2, i + 14);
    if (!FILE_NS.test(head)) { i += 2; continue; }
    let depth = 0, j = i;
    for (; j < t.length - 1; j++) {
      const two = t.slice(j, j + 2);
      if (two === '[[' || two === '{{') { depth++; j++; } else if (two === ']]' || two === '}}') { depth--; j++; if (depth === 0) break; }
    }
    if (depth !== 0) break;
    const inner = t.slice(i + 2, j - 1);
    const parts = splitTop(inner);
    const file = norm(parts[0].replace(FILE_NS, ''));
    const rest = parts.slice(1).filter((x) => !OPT.test(x.trim()));
    out.push({ file, caption: rest.length ? rest[rest.length - 1].trim() : '' });
    i = j + 1;
  }
  const g = /<gallery[^>]*>([\s\S]*?)<\/gallery>/gi;
  let m;
  while ((m = g.exec(t))) m[1].split(/\r?\n/).forEach((ln) => {
    const k = ln.trim(); if (!FILE_NS.test(k)) return;
    const p = splitTop(k);
    out.push({ file: norm(p[0].replace(FILE_NS, '')), caption: p.slice(1).join('|').trim() });
  });
  return out;
}
// 가장 바깥의 | 로만 나눈다.
function splitTop(s) {
  const parts = []; let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === '[[' || two === '{{') { depth++; cur += two; i++; continue; }
    if (two === ']]' || two === '}}') { depth--; cur += two; i++; continue; }
    if (s[i] === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  parts.push(cur);
  return parts;
}
// 사진 설명에서 대상 글 제목: 설명이 위키 링크로 시작할 때만 그 링크의 글(예: "[[에펠탑]]의 야경" → 에펠탑). 설명 중간의 링크("카트만두의 [[보드나트]]", "[[1917년]]에 찍은 …")는
// 사진 속 대상이 아니라 장소·날짜·수식어인 경우가 많아서 쓰지 않는다(첫 실행에서 태국 글의 「1917년」, 익룡 글의 「사우스뱅크」처럼 엉뚱한 이름이 들어왔다).
// 이름 공간 링크·날짜·연도·너무 짧거나 긴 것은 뺀다.
function subjectOf(caption) {
  const c = String(caption || '').replace(/^[\s'"“‘「『(\[]*(?=\[\[)/, '').replace(/^[\s'"“‘「『(]+/, '');
  const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/.exec(c);
  if (!m) return '';
  const t = norm(m[1]);
  if (/:/.test(t) || /^(?:\d{1,4}년?|\d{1,2}월(?: \d{1,2}일)?|\d{1,2}일|\d{1,4}년 \d{1,2}월(?: \d{1,2}일)?|\d{1,2}세기)$/.test(t)) return '';
  return displayName(t) ? t : '';
}

async function run(opt, deps) {
  deps = deps || {};
  const api = deps.api || W.apiClient({ fetch: deps.fetch, gap: opt.gap == null ? 300 : opt.gap, wait: opt.wait });
  const getJson = deps.getJson || (async (u) => { const r = await fetch(u, { headers: { 'user-agent': W.UA } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const log = deps.log || ((s) => console.log(s));
  const per = opt.per || 6, max = opt.max || 600;
  const have = readBody(opt.out), stat = { cand: 0, seen: 0, files: 0, added: 0 }, why = {};
  let titles;
  if (opt.titles) titles = opt.titles.map(norm);
  else {
    const top = (await L.topViews(getJson, L.lastMonths(deps.now || new Date(), opt.months || 12))).map((x) => x[0]).slice(0, opt.top || 1500);
    titles = (opt.worldTitles || []).concat(top);   // 대표 사진 표에 있는 글을 먼저 본다
  }
  titles = Array.from(new Set(titles)).filter((t) => { if (have.seen.has(t)) { stat.seen++; return false; } return true; });
  stat.cand = titles.length;
  let added = 0, stopped = '';
  for (let i = 0; i < titles.length && added < max; i += 20) {
    try {
      const part = titles.slice(i, i + 20);
      const kj = await api(KO, { action: 'query', titles: part.join('|'), redirects: '1', prop: 'revisions', rvprop: 'content', rvslots: 'main' });
      const pages = (kj.query && kj.query.pages) || [], cands = [];
      pages.forEach((p) => {
        if (p.missing) return;
        have.seen.add(p.title); have.seen.add(part.find((x) => norm(x) === p.title) || p.title);
        const text = p.revisions && p.revisions[0] && ((p.revisions[0].slots && p.revisions[0].slots.main && (p.revisions[0].slots.main.content || p.revisions[0].slots.main['*'])) || p.revisions[0].content) || '';
        if (L.isAdult(p.title, '') || BODY.test(p.title)) { why.adult = (why.adult || 0) + 1; return; }
        const seenFile = new Set();
        fileLinks(text).forEach((f) => {
          const sub = subjectOf(f.caption);
          if (!sub) { why.nolink = (why.nolink || 0) + 1; return; }
          if (L.isAdult(sub, '') || BODY.test(sub)) { why.adult = (why.adult || 0) + 1; return; }
          if (seenFile.has(f.file) || !/\.(?:jpe?g|png)$/i.test(f.file)) return;
          seenFile.add(f.file); cands.push({ t: p.title, file: f.file, sub });
        });
      });
      stat.files += cands.length;
      if (cands.length) {
        // 대상 글 → 위키데이터 항목 → 종류(사람·목록·동음이의 제외)
        const subs = Array.from(new Set(cands.map((c) => c.sub))), q = {};
        for (let k = 0; k < subs.length; k += 50) {
          const sj = await api(KO, { action: 'query', titles: subs.slice(k, k + 50).join('|'), redirects: '1', prop: 'pageprops', ppprop: 'wikibase_item' });
          ((sj.query && sj.query.pages) || []).forEach((p) => { const w = p.pageprops && p.pageprops.wikibase_item; if (w && !p.missing) q[p.title] = w; });
          ((sj.query && sj.query.redirects) || []).forEach((r) => { if (q[r.to]) q[r.from] = q[r.to]; });
        }
        const qids = Array.from(new Set(Object.keys(q).map((k) => q[k]))), kinds = {};
        for (let k = 0; k < qids.length; k += 50) {
          const wj = await api(WD, { action: 'wbgetentities', ids: qids.slice(k, k + 50).join('|'), props: 'claims' });
          Object.keys(wj.entities || {}).forEach((id) => { kinds[id] = claimsOf(wj.entities[id], 'P31').map((v) => v && v.id); });
        }
        const files = Array.from(new Set(cands.map((c) => c.file))), infos = {};
        for (let k = 0; k < files.length; k += 50) {
          const cj = await api(CM, { action: 'query', titles: files.slice(k, k + 50).map((f) => 'File:' + f).join('|'), prop: 'imageinfo', iiprop: 'extmetadata|size|mime', iiextmetadatafilter: 'LicenseShortName|Artist|Restrictions|NonFree' });
          ((cj.query && cj.query.pages) || []).forEach((p) => { const ii = p.imageinfo && p.imageinfo[0]; if (ii) infos[norm(String(p.title).replace(/^File:/, ''))] = { extmetadata: ii.extmetadata, width: ii.width, mime: ii.mime }; });
        }
        cands.forEach((c) => {
          const wid = q[c.sub];
          if (!wid) { why.noqid = (why.noqid || 0) + 1; return; }   // 위키데이터에 없는 대상은 사람인지 알 수 없어 뺀다
          if ((kinds[wid] || []).some((k) => BLOCK.has(k))) { why.kind = (why.kind || 0) + 1; return; }
          const info = infos[norm(c.file)]; if (!info) { why.noinfo = (why.noinfo || 0) + 1; return; }
          const f = fileCheck(c.file, info); if (!f.ok) { why[f.why] = (why[f.why] || 0) + 1; return; }
          const arr = have.by.get(c.t) || []; have.by.set(c.t, arr);
          if (arr.length >= per || arr.some((e) => e.u === f.u || e.n === displayName(c.sub))) return;
          arr.push({ t: c.t, n: displayName(c.sub), u: f.u, c: f.c });
          added++; stat.added++;
        });
      }
      log('…' + Math.min(i + 20, titles.length) + '/' + titles.length + ' 글 확인, 지금까지 ' + added + '장 추가');
    } catch (e) { stopped = String(e && e.message || e); log('위키 응답 오류로 여기서 멈추고 지금까지 모은 것만 저장해요: ' + stopped); break; }
  }
  const shards = opt.dry ? 0 : writeBody(opt.out, have);
  return { stat, why, added, total: Array.from(have.by.values()).reduce((n, a) => n + a.length, 0), shards, stopped };
}

// 표 읽기·쓰기: 글 제목으로 256칸(shardOf). 칸마다 { v:1, e:[사진...], s:[살펴본 글 제목...] } (사진이 없는 글도 s 에 적어 다음에 또 보지 않는다)
function readBody(dir) {
  const by = new Map(), seen = new Set();
  if (!fs.existsSync(dir)) return { by, seen };
  fs.readdirSync(dir).filter((f) => /^[0-9a-f]{2}\.json$/.test(f)).forEach((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    (j.e || []).forEach((e) => { (by.get(e.t) || by.set(e.t, []).get(e.t)).push(e); });
    (j.s || []).forEach((t) => seen.add(t));
  });
  return { by, seen };
}
function writeBody(dir, st) {
  fs.mkdirSync(dir, { recursive: true });
  const sh = {};
  const slot = (t) => sh[ART.shardOf(t)] || (sh[ART.shardOf(t)] = { e: [], s: new Set() });
  st.by.forEach((arr) => arr.forEach((e) => slot(e.t).e.push(e)));
  st.seen.forEach((t) => slot(t).s.add(t));
  // 칸 256개를 모두 쓴다(빈 칸도): 화면이 없는 칸을 받으려다 404 를 내지 않게
  for (let x = 0; x < 256; x++) { const k = ('0' + x.toString(16)).slice(-2); if (!sh[k]) sh[k] = { e: [], s: new Set() }; }
  Object.keys(sh).forEach((k) => fs.writeFileSync(path.join(dir, k + '.json'), JSON.stringify({ v: 1, e: sh[k].e.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.n < b.n ? -1 : 1)), s: Array.from(sh[k].s).sort() })));
  return Object.keys(sh).length;
}

function args(argv) {
  const o = { out: path.join(__dirname, '..', '..', 'assets', 'art', 'wbody') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--top') { o.top = +v; i++; } else if (a === '--months') { o.months = +v; i++; } else if (a === '--max') { o.max = +v; i++; } else if (a === '--per') { o.per = +v; i++; }
    else if (a === '--out') { o.out = v; i++; } else if (a === '--titles') { o.titles = fs.readFileSync(v, 'utf8').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); i++; } else if (a === '--dry') o.dry = true;
  }
  if (!o.titles) o.worldTitles = Array.from(C.readShards(path.join(__dirname, '..', '..', 'assets', 'art', 'world')).keys());
  return o;
}

if (require.main === module) {
  run(args(process.argv.slice(2))).then((r) => {
    const nm = { adult: '성인 글', nolink: '설명에 링크 없음', noqid: '위키데이터 항목 없음', kind: '사람·목록·동음이의', noinfo: '파일 정보 없음', license: '허용 안 되는 라이선스', restricted: '사용 제한 표시', size: '작은 사진·형식', path: '파일 경로' };
    const md = ['## 세상 그림 표(본문 사진)', '', '- 새 글 후보 ' + r.stat.cand + '개(이미 본 ' + r.stat.seen + '개 뺌), 설명 달린 사진 후보 ' + r.stat.files + '장', (r.stopped ? '- 위키 서버가 바빠 중간에 멈췄어요(' + r.stopped + '). 다시 실행하면 이어서 해요.' : '- 끝까지 봤어요.'),
      '- 뺀 이유: ' + (Object.keys(r.why).length ? Object.keys(r.why).map((k) => (nm[k] || k) + ' ' + r.why[k]).join(', ') : '없음'),
      '- 이번에 ' + r.added + '장 추가, 표 전체 ' + r.total + '장, 파일 ' + r.shards + '개'].join('\n');
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  }).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { BODY, run, fileLinks, subjectOf, splitTop, readBody, writeBody };
