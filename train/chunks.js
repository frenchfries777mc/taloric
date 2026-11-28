// 위키 글을 소제목(##) 단위 조각으로 자른다. 한국어 원문과 번역본(en, ja, es, fr, de)을 모두 만든다.
'use strict';
var fs = require('fs');
var path = require('path');

var WIKI_BASE = 'https://frenchfries777mc.github.io/hub/wiki/#';   // 주소는 여기 한 곳만 고치면 된다
var MAX = +process.env.MAXC || 500;                                                       // 조각 하나의 최대 글자 수

var KO_NAMES = { stickseum: 'Stickseum', crownenvoy: 'Crown Envoy', beaconfall: 'Beaconfall', isleport: 'Isleport', vowkeep: 'Vowkeep',
  dummyparty: 'Dummy Party', gatecrash: 'Gatecrash', tumblecrown: 'Tumblecrown', tools: '도구', educations: '교육', account: '계정·커뮤니티', hub: '허브' };
var EN_NAMES = { tools: 'Tools', educations: 'Educations', account: 'Community & Account', hub: 'Hub' };

var LABEL = {   // overview, contents
  ko: ['개요', '목차'], en: ['Overview', 'Contents'], ja: ['概要', '目次'], es: ['Resumen', 'Contenido'], fr: ['Aperçu', 'Sommaire'], de: ['Überblick', 'Inhalt']
};
var LANGS = ['ko', 'en', 'ja', 'es', 'fr', 'de'];

function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }

function gname(lang, game) { return lang === 'ko' ? (KO_NAMES[game] || game) : (EN_NAMES[game] || KO_NAMES[game] || game); }

function clean(s) {
  return String(s).replace(/\r/g, '').replace(/\*\*/g, '').replace(/__/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

// 긴 글은 줄 단위로, 한 줄이 너무 길면 문장 단위로 MAX 안으로 나눈다
function pieces(text) {
  var lines = [];
  text.split('\n').forEach(function (ln) {
    while (ln.length > MAX) {
      var cut = Math.max(ln.lastIndexOf('. ', MAX), ln.lastIndexOf('다. ', MAX), ln.lastIndexOf('。', MAX));
      if (cut < 80) cut = MAX; else cut += 1;
      lines.push(ln.slice(0, cut).trim()); ln = ln.slice(cut).trim();
    }
    lines.push(ln);
  });
  var out = [], cur = '';
  lines.forEach(function (ln) {
    if (cur && (cur + '\n' + ln).length > MAX) { out.push(cur.trim()); cur = ''; }
    cur += (cur ? '\n' : '') + ln;
  });
  if (cur.trim()) out.push(cur.trim());
  return out.filter(function (p) { return p.length >= 25; });
}

function pageChunks(lang, game, slug, title, body, heldOut) {
  var lines = clean(body).split('\n'), i = 0, meta = [];
  while (i < lines.length && /^::/.test(lines[i])) {
    var m = /^::\s*([^=]+?)\s*=\s*(.*)$/.exec(lines[i]);
    if (m) meta.push('- ' + m[1] + ': ' + m[2]);
    i++;
  }
  var secs = [{ h: LABEL[lang][0], t: meta.join('\n') }], cur = secs[0];
  for (; i < lines.length; i++) {
    var h = /^##\s+(.*)$/.exec(lines[i]);
    if (h) { cur = { h: h[1].trim(), t: '' }; secs.push(cur); } else cur.t += (cur.t ? '\n' : '') + lines[i];
  }
  var url = WIKI_BASE + game + '/' + slug, gn = gname(lang, game), out = [], heads = [];
  secs.forEach(function (s, si) {
    pieces(s.t.trim()).forEach(function (p, pi) {
      out.push({ id: lang + ':' + game + '/' + slug + '#' + si + '.' + pi, lang: lang, game: game, slug: slug, page: game + '/' + slug,
        title: title, heading: s.h, text: p, gname: gn, url: url, heldOut: heldOut, kind: si === 0 ? 'intro' : 'sec' });
    });
    if (si > 0 && heads.indexOf(s.h) < 0) heads.push(s.h);
  });
  if (heads.length >= 2) {
    var toc = LABEL[lang][1] + ': ' + heads.join(', ');
    if (toc.length > MAX) toc = toc.slice(0, MAX - 1).replace(/,[^,]*$/, '');
    out.push({ id: lang + ':' + game + '/' + slug + '#toc', lang: lang, game: game, slug: slug, page: game + '/' + slug, title: title,
      heading: LABEL[lang][1], text: toc, gname: gn, url: url, heldOut: heldOut, kind: 'toc' });
  }
  return out;
}

// hubDir: hub 저장소 폴더. 약 12%의 글은 평가용으로 따로 빼 둔다(heldOut).
function load(hubDir) {
  var pages = JSON.parse(fs.readFileSync(path.join(hubDir, 'wiki', 'pages.json'), 'utf8'));
  var tr = {};
  LANGS.slice(1).forEach(function (l) { tr[l] = JSON.parse(fs.readFileSync(path.join(hubDir, 'wiki', 'tr', l + '.json'), 'utf8')); });
  var all = [], stale = 0;
  pages.forEach(function (p) {
    var held = parseInt(fnv(p.game + '/' + p.slug), 16) % 100 < 12;
    all = all.concat(pageChunks('ko', p.game, p.slug, p.title, p.body, held));
    LANGS.slice(1).forEach(function (l) {
      var x = tr[l][p.game + '/' + p.slug];
      if (!x || !x.t || x.h !== fnv(p.title + '\n' + p.body)) { stale++; return; }
      all = all.concat(pageChunks(l, p.game, p.slug, x.t, x.b, held));
    });
  });
  return { chunks: all, pages: pages.length, staleTranslations: stale };
}

module.exports = { load: load, LANGS: LANGS, WIKI_BASE: WIKI_BASE };
