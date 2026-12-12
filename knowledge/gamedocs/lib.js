// 사장님이 직접 준 게임 1차 자료(공략·캐릭터·모드 언어 참고 문서)를 서고에 넣을 계획을 만든다. 검색 전용, 학습에는 쓰지 않는다.
// 파일은 저장소에 없고 폴더로 받는다(이 파일은 폴더만 읽는다). 큰 문서는 ## 제목 단위의 글로 쪼갠다.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CD = require('../codedocs/lib');

const CATEGORY = 'gamesrc';
const LICENSE = 'Frenchfries777 자체 자료';
const BASE = 'https://frenchfries777.com/';
// 파일 이름 → 게임. 같은 이름이 여러 폴더에 있으면 먼저 나온 것만 쓴다(내용이 같은 파일은 지문으로 한 번만).
const GAMES = {
  'characters-ai.md': { game: 'seumarena', name: '스움아레나(SeumArena)', url: BASE + 'seumarena/site/' },
  'seumarena-characters-ai.md': { game: 'seumarena', name: '스움아레나(SeumArena)', url: BASE + 'seumarena/site/' },
  'beaconscript-ai-reference-2026-11-29.md': { game: 'beaconscript', name: '비콘스크립트(BeaconScript .bs 모드 언어)', url: BASE + 'games/beaconfall/' },
  'beaconfall-balance.md': { game: 'beaconfall', name: '비콘폴(Beaconfall)', url: BASE + 'games/beaconfall/' },
  'crownenvoy-guide.md': { game: 'crownenvoy', name: '크라운 엔보이(Crown Envoy)', url: BASE + 'games/crownenvoy/' },
  'dummyparty-guide.md': { game: 'dummyparty', name: '더미파티(Dummy Party)', url: BASE + 'games/dummyparty/' },
  'weapons-guide.md': { game: 'gatecrash', name: '게이트크래시(Gatecrash)', url: BASE + 'games/gatecrash/' },
  'combat-guide.md': { game: 'isleport', name: '아일포트(Isleport)', url: BASE + 'games/isleport/' },
  'stickseum-1.1-character-data.md': { game: 'stickseum', name: '스틱시움(Stickseum)', url: BASE + 'games/stickseum/' },
  'vowkeep-roles-guide.md': { game: 'vowkeep', name: '바우킵(Vowkeep)', url: BASE + 'games/vowkeep/' },
  'tumblecrown-roles-b323.md': { game: 'tumblecrown', name: '텀블크라운(Tumble Crown)', url: BASE + 'games/tumblecrown/' },
  'AI_REFERENCE.md': { game: 'lodestar', name: '로드스타(Lodestar)', url: BASE + 'prototypes/' },
  'kitchendefense-guide-2026-11-29.md': { game: 'kitchendefense', name: '주방 사수대(Kitchen Defense)', url: BASE + 'prototypes/' },
  'IRONLINE_AI_REFERENCE.md': { game: 'ironline', name: '아이언라인(Ironline)', url: BASE + 'prototypes/' },
  'GAME_REFERENCE.md': { game: 'boxtown', name: '박스타운(Boxtown)', url: BASE + 'prototypes/' }
};
const MAXDOC = 8000, MINDOC = 120;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) yield* walk(p); } else yield p;
  }
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9가-힣]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x';

// 줄 목록을 제목 단계(depth)로 나눈다. ``` 안의 # 은 제목이 아니다.
function sections(md, depth) {
  const out = [{ title: '', lines: [] }]; let fence = false; const re = new RegExp('^#{' + depth + '}\\s+(.*?)\\s*#*\\s*$');
  String(md).replace(/\r/g, '').split('\n').forEach((ln) => {
    if (/^\s*```/.test(ln)) fence = !fence;
    const m = fence ? null : re.exec(ln);
    if (m) out.push({ title: m[1].trim(), lines: [] }); else out[out.length - 1].lines.push(ln);
  });
  return out;
}
// 아래 제목(###, ####)은 글 안의 소제목(##)으로 바꿔 조각 머리말로 쓴다
const subHeads = (t) => t.replace(/^#{3,6}\s+(.*?)\s*#*$/gm, '## $1');
function parts(text, cap) {
  const paras = text.split(/\n\n/); const out = []; let cur = '';
  paras.forEach((p) => { if (cur && (cur + '\n\n' + p).length > cap) { out.push(cur); cur = p; } else cur = cur ? cur + '\n\n' + p : p; });
  if (cur) out.push(cur);
  return out;
}

function fromFile(file, meta) {
  const raw = fs.readFileSync(file, 'utf8');
  const h1 = (/^#\s+(.+)$/m.exec(raw) || [])[1] || meta.name;
  const top = sections(raw, 2); const items = []; const used = new Set(); let carry = '';
  const add = (heading, body) => {
    let text = subHeads(body.replace(/\n{3,}/g, '\n\n').trim());
    if (text.length < MINDOC) {   // 너무 짧은 절은 버리지 않고 앞 글 끝(없으면 다음 글 머리)에 붙인다
      if (!text) return;
      const piece = (heading ? '## ' + heading + '\n' : '') + text;
      if (items.length) items[items.length - 1].text += '\n\n' + piece; else carry = piece;
      return;
    }
    if (carry) { text = carry + '\n\n' + text; carry = ''; }
    const pieces = text.length > MAXDOC ? parts(text, MAXDOC) : [text];
    pieces.forEach((pt, i) => {
      let id = 'gamesrc/' + meta.game + '/' + slug(heading || 'overview') + (pieces.length > 1 ? '-' + (i + 1) : ''); let n = 2; const base = id;
      while (used.has(id)) id = base + '-' + (n++);
      used.add(id);
      items.push({ id, title: meta.name + ' 자료: ' + (heading || h1) + (pieces.length > 1 ? ' (' + (i + 1) + '/' + pieces.length + ')' : ''), url: meta.url, text: pt, license: LICENSE, source: meta.game, topic: 'ref' });
    });
  };
  top.forEach((s, i) => {
    const body = s.lines.join('\n');
    if (i === 0) { add('개요', body.replace(/^#\s+.*$/m, '').trim()); return; }
    if (body.length > MAXDOC) {   // 큰 절은 ### 단위로 다시 쪼갠다
      const sub = sections(body, 3);
      sub.forEach((u, j) => add(j === 0 ? s.title : s.title + ' › ' + u.title, u.lines.join('\n')));
    } else add(s.title, body);
  });
  return items;
}

// 목록에 없는 파일 이름이라도 이름에 게임 이름이 들어 있으면 그 게임 자료로 본다(매일 올라오는 공략: seumarena-guide.md, guides/<게임>.md 등)
const squash = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
function metaFor(file) {
  const base = path.basename(file);
  if (GAMES[base]) return GAMES[base];
  if (!/\.md$/i.test(base)) return null;
  const b = squash(base.replace(/\.md$/i, ''));
  const ids = [...new Set(Object.values(GAMES).map((g) => g.game))].sort((a, c) => c.length - a.length);
  const hit = ids.find((g) => b.includes(g));
  return hit ? Object.values(GAMES).find((g) => g.game === hit) : null;
}

function fromDir(dir) {
  const items = []; const seen = new Set(); const files = [];
  for (const f of walk(dir)) {
    const meta = metaFor(f); if (!meta) continue;
    const h = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    if (seen.has(meta.game + h) || seen.has(path.basename(f))) continue;   // 같은 파일이 다른 폴더에 또 있으면 한 번만
    seen.add(meta.game + h); seen.add(path.basename(f));
    const got = fromFile(f, meta); files.push({ file: path.basename(f), game: meta.game, bytes: fs.statSync(f).size, docs: got.length }); got.forEach((x) => items.push(x));
  }
  return { items, files };
}

function planHash(items, chunk) {
  return crypto.createHash('sha256').update(JSON.stringify({ chunk: chunk || 500, items: items.map((x) => [x.id, x.title, x.text]) })).digest('hex');
}

module.exports = { CATEGORY, LICENSE, GAMES, metaFor, MAXDOC, sections, fromFile, fromDir, planHash, estimate: CD.estimate };
