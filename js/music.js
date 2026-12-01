/* 무료 배경 음악 찾기 (TaloricMusic): Incompetech(Kevin MacLeod) 곡 목록에서 분위기와 길이로 곡 3개를 골라 링크와 출처 글을 같이 보여 준다.
   곡 목록은 data/incompetech.json 에 한 번 만들어 둔 데이터다(만드는 법은 tools/incompetech-list.mjs). 사이트를 실시간으로 부르지 않고, 파일을 대신 받아 주거나 다시 올리지도 않는다.
   곡 제목 링크는 사용자 브라우저가 incompetech 곡 페이지로 가는 것뿐이다. 출처 글은 CC BY 4.0 이 정한 세 줄 그대로이고 곡마다 항상 같이 나온다.
   목록이 비어 있거나 못 읽으면 아무 일도 없었던 것처럼 평소 답으로 간다. 설정 스위치는 없다. */
(function (root) {
  'use strict';
  var WANT = /배경\s*음악|배경음|bgm|브금|무료\s*음악|저작권\s*(?:없|무료|걱정)[^\s]*\s*(?:음악|노래|곡)|로열티\s*프리|royalty[\s-]*free|incompetech|인컴피텍|케빈\s*맥(?:클라우드|리오드)|kevin\s*macleod/i;
  var DO = /찾|추천|골라|알려|줘|주세요|있어|보여|find|recommend|suggest|show/i;
  var ABOUT = /(?:incompetech|인컴피텍|케빈\s*맥(?:클라우드|리오드)|kevin\s*macleod)\s*(?:가|는|이란|란|이)\s*(?:뭐|무엇|누구|뭔)|라이선스|license|저작권\s*(?:법|침해)/i;
  // 한국어 분위기 말 → 곡 목록의 영어 분위기(feel)·악기 낱말
  var MOODS = [
    [/차분|잔잔|평화|고요|편안|힐링|명상|calm|peace|relax/i, ['calm', 'relax', 'peace', 'gentle', 'soft']],
    [/신나|신난|활기|경쾌|밝은|행복|즐거|upbeat|happy|fun|bright/i, ['bright', 'uplifting', 'bouncy', 'upbeat', 'happy', 'fun']],
    [/슬픈|슬프|우울|쓸쓸|감성|애잔|sad|melanchol|emotional/i, ['somber', 'sad', 'melanchol', 'emotional', 'sorrow']],
    [/긴장|서스펜스|스릴|불안|suspense|tense|thriller/i, ['suspense', 'mysteri', 'tense', 'unnerving', 'eerie']],
    [/웅장|장엄|영웅|에픽|영화|시네마|epic|cinematic|heroic/i, ['epic', 'heroic', 'cinematic', 'orchestra', 'trailer']],
    [/어두운|어둡|공포|무서운|호러|dark|horror|creepy/i, ['dark', 'eerie', 'unnerving', 'aggressive', 'horror', 'scary']],
    [/전투|액션|빠른|격렬|보스|추격|action|fight|battle|chase|intense/i, ['action', 'driving', 'intense', 'aggressive', 'battle', 'fight']],
    [/재즈|jazz/i, ['jazz', 'swing', 'blues', 'saxophone', 'trumpet', 'upright bass', 'lounge']],
    [/클래식|classical|오케스트라/i, ['classical', 'piano', 'violin', 'cello', 'orchestra', 'string', 'harpsichord']],
    [/일렉|전자|테크노|electro|techno|synth/i, ['electronic', 'synth', 'techno', 'grooving', 'dance']],
    [/로파이|lo-?fi|칠|chill/i, ['chill', 'lofi', 'relax', 'calm', 'downtempo']],
    [/코믹|웃긴|귀여|장난|유쾌|comic|comedy|quirky|silly/i, ['humorous', 'quirky', 'silly', 'bouncy', 'playful', 'funny', 'comic']],
    [/로맨|사랑|romantic|love/i, ['romantic', 'love', 'tender', 'gentle']],
    [/중세|판타지|medieval|fantasy|rpg/i, ['medieval', 'ren faire', 'folk', 'celtic', 'lute', 'fantasy']],
    [/8\s*비트|칩튠|레트로|8-?bit|chiptune|retro/i, ['8-bit', 'chiptune', 'retro', 'arcade', 'video game']],
    [/피아노|piano/i, ['piano']], [/기타|guitar/i, ['guitar']], [/바이올린|violin/i, ['violin']], [/플루트|flute/i, ['flute']], [/드럼|drum/i, ['drum']], [/첼로|cello/i, ['cello']],
    [/우주|sci-?fi|공상/i, ['space', 'sci-fi', 'mysteri', 'futur']]
  ];
  var DATA_URL = 'data/incompetech.json', HOME = 'https://incompetech.com/music/royalty-free/music.html', PICK = 3;
  var loaded = null;

  function wanted(q) { q = String(q || ''); return q.length > 0 && q.length <= 300 && WANT.test(q) && DO.test(q) && !ABOUT.test(q); }

  // 곡 한 줄 [제목, 악기, 분위기, 초, ISRC] 만 믿고 읽는다
  function clean(d) {
    var out = [];
    (d && Array.isArray(d.tracks) ? d.tracks : []).forEach(function (r) {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || !r[0].trim() || r[0].length > 100) return;
      var sec = Math.round(Number(r[3]) || 0);
      out.push({ t: r[0].replace(/[\u0000-\u001f\[\]()<>]+/g, ' ').replace(/\s+/g, ' ').trim(), g: String(r[1] || '').slice(0, 60), f: String(r[2] || '').slice(0, 80), s: sec > 0 && sec < 3600 ? sec : 0, i: /^[A-Za-z0-9]{8,14}$/.test(String(r[4] || '')) ? String(r[4]) : '' });
    });
    return out;
  }
  function load() {
    if (!loaded) loaded = root.fetch(DATA_URL).then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); }).then(clean).catch(function () { loaded = null; return []; });
    return loaded;
  }

  // 질문에서 분위기 낱말과 길이 조건을 읽는다
  function parse(q) {
    q = String(q || '');
    var words = [];
    MOODS.forEach(function (m) { if (m[0].test(q)) words = words.concat(m[1]); });
    var min = 0, max = 0, m = /(\d{1,2})\s*분\s*(?:이상|넘|넘는|보다\s*긴|이상의)/.exec(q);
    if (m) min = parseInt(m[1], 10) * 60;
    m = /(\d{1,2})\s*분\s*(?:이하|이내|미만|안\s*쪽|짜리\s*이하)/.exec(q);
    if (m) max = parseInt(m[1], 10) * 60;
    if (!max && /짧은|짧게|숏/.test(q)) max = 120;
    if (!min && /긴\s*곡|길게|길어/.test(q)) min = 180;
    return { words: words, min: min, max: max, loop: /루프|반복|loop/i.test(q) };
  }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h >>> 0; }
  function pick(tracks, q, p) {
    var scored = [];
    tracks.forEach(function (t) {
      if (p.min && t.s && t.s < p.min) return; if (p.max && t.s && t.s > p.max) return;
      var hay = (t.t + ' ' + t.g + ' ' + t.f).toLowerCase(), sc = 0;
      p.words.forEach(function (w) { if (hay.indexOf(w) >= 0) sc++; });
      if (p.words.length && !sc) return;
      scored.push({ t: t, sc: sc, h: hash(String(q) + '|' + t.t) });
    });
    scored.sort(function (a, b) { return b.sc - a.sc || a.h - b.h; });
    var top = scored.length ? scored[0].sc : 0, pool = scored.filter(function (x) { return x.sc >= (p.words.length ? Math.max(1, top - 1) : 0); });   // 가장 잘 맞는 곡 근처에서 질문마다 다르게(같은 질문은 같게)
    pool.sort(function (a, b) { return a.h - b.h; });
    var rest = scored.filter(function (x) { return pool.indexOf(x) < 0; });   // 가까운 곡이 모자라면 다음으로 잘 맞는 곡으로 채운다
    var ql = String(q).toLowerCase(), named = tracks.filter(function (t) { return t.t.length >= 4 && ql.indexOf(t.t.toLowerCase()) >= 0 && (!p.max || !t.s || t.s <= p.max) && (!p.min || !t.s || t.s >= p.min); });   // 곡 이름을 말했으면 그 곡을 맨 앞에
    var out = named.concat(pool.concat(rest).map(function (x) { return x.t; }).filter(function (t) { return named.indexOf(t) < 0; }));
    return out.slice(0, PICK);
  }
  function mmss(s) { return s ? Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2) : ''; }
  function link(t) { return t.i ? 'https://incompetech.com/music/royalty-free/index.html?isrc=' + t.i + '&Search=Search' : HOME; }
  function attribution(t) { return t.t + ' Kevin MacLeod (incompetech.com)\nLicensed under Creative Commons: By Attribution 4.0\nhttps://creativecommons.org/licenses/by/4.0/'; }

  // 마크다운 답 하나(곡 링크 목록 + 복사할 수 있는 출처 글). 곡을 못 고르면 ''.
  function build(tracks, q) {
    var list = pick(tracks, q, parse(q));
    if (!list.length) return '';
    var lines = list.map(function (t, n) { return (n + 1) + '. [' + t.t + '](' + link(t) + ')' + [t.g.split(', ').slice(0, 3).join(', '), t.f, mmss(t.s)].filter(Boolean).map(function (x) { return ' · ' + x; }).join(''); });
    return '곡 ' + list.length + '개를 골랐어요.\n\n' + lines.join('\n') + '\n\n출처 글\n```\n' + list.map(attribution).join('\n\n') + '\n```';
  }

  function direct(q) {
    if (!wanted(q)) return Promise.resolve('');
    return load().then(function (tracks) { return tracks.length ? build(tracks, q) : ''; });
  }

  var api = { wanted: wanted, parse: parse, clean: clean, pick: pick, build: build, direct: direct, attribution: attribution };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricMusic = api;
})(typeof window !== 'undefined' ? window : globalThis);
