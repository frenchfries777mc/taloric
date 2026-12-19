'use strict';
// data/prompts.md (사장님이 고치는 프롬프트 파일)을 앱이 읽는 사본으로 옮긴다. 실행: node tools/prompts/sync.js
// 구역 하나 = 제목 줄의 [이름] + 그 아래 첫 ``` 덩어리의 안쪽 글. ref. 로 시작하는 이름은 참고용이라 옮기지 않는다.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function parse(md) {
  const out = {}; let key = null, inBlock = false, buf = [];
  for (const line of String(md || '').split(/\r?\n/)) {
    if (!inBlock) {
      const h = /^##\s.*\[([A-Za-z0-9_.]+)\]\s*$/.exec(line);
      if (h) { key = h[1]; continue; }
      if (key && /^```/.test(line)) { inBlock = true; buf = []; continue; }
    } else if (/^```\s*$/.test(line)) {
      if (!/^ref\./.test(key) && !(key in out)) out[key] = buf.join('\n');
      inBlock = false; key = null;
    } else buf.push(line);
  }
  return out;
}
const KEYS = ['llama.system', 'docs.found', 'docs.none', 'docs.failed', 'judge.yes', 'judge.no', 'fit.intro', 'fit.yes', 'fit.no', 'example.pick'];   // 꼭 차 있어야 하는 구역
const OPTIONAL = ['llama.fledge'];   // 비워도 되는 구역(Fledge 가 라마 지시문 말고 더 받을 규칙)
const PERSONAS = ['martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];   // 말투 구역이 있는 인격(기본 Lunes 는 말투 블록이 없다)
function render() {
  const d = parse(fs.readFileSync(path.join(ROOT, 'data', 'prompts.md'), 'utf8'));
  const miss = KEYS.filter((k) => !String(d[k] || '').trim());
  if (miss.length) throw new Error('data/prompts.md 에 비어 있거나 없는 구역: ' + miss.join(', '));
  const o = {}; KEYS.concat(OPTIONAL).forEach((k) => { o[k] = d[k] || ''; });
  const json = '{\n' + KEYS.concat(OPTIONAL).map((k) => ' ' + JSON.stringify(k) + ': /*i18n-skip*/ ' + JSON.stringify(o[k])).join(',\n') + '\n}';   // 화면에 안 나오는 AI 지시문이라 번역 검사에서 뺀다
  return {
    client: '// data/prompts.md 의 사본이다. 직접 고치지 말고 node tools/prompts/sync.js 로 만든다.\n(function (r) { var P = ' + json + '; if (typeof module !== \'undefined\' && module.exports) module.exports = P; r.TaloricPrompts = P; })(typeof window !== \'undefined\' ? window : globalThis);\n',
    worker: '// data/prompts.md 의 사본이다. 직접 고치지 말고 node tools/prompts/sync.js 로 만든다.\nexport const PROMPTS = ' + json + ';\n'
  };
}
// ---- 말투(인격) 구역 <-> data/persona.json ----
// persona.<id>.rule 은 말투 지시 글, persona.<id>.shots 는 「질문: …」「답: …」 쌍(여러 줄 가능), persona.<id>.words 는 한 줄에 「단어 :: 뜻」(뜻은 없어도 됨).
function parseShots(t) {
  const out = []; let cur = null, f = null;
  for (const line of String(t || '').split('\n')) {
    let m;
    if ((m = /^질문\s*[:：]\s?(.*)$/.exec(line))) { cur = { q: m[1], a: '' }; out.push(cur); f = 'q'; }
    else if (cur && (m = /^답\s*[:：]\s?(.*)$/.exec(line))) { cur.a = m[1]; f = 'a'; }
    else if (cur && f) cur[f] += '\n' + line;
  }
  return out.map((x) => ({ q: x.q.trim(), a: x.a.trim() })).filter((x) => x.q && x.a);
}
function parseWords(t) {
  const words = [], meanings = {};
  for (const line of String(t || '').split('\n')) {
    const l = line.trim(); if (!l) continue;
    const i = l.indexOf(' :: '), w = (i < 0 ? l : l.slice(0, i)).trim(), m = i < 0 ? '' : l.slice(i + 4).trim();
    if (!w) continue; words.push(w); if (m) meanings[w] = m;
  }
  return { words, meanings };
}
// md 구역을 persona.json 객체에 합친 새 객체(구역이 없는 인격·칸은 그대로 둔다)
function mergePersona(d, pj) {
  const out = JSON.parse(JSON.stringify(pj));
  for (const p of out.personas) {
    if (!PERSONAS.includes(p.id)) continue;
    const rule = d['persona.' + p.id + '.rule'], shots = d['persona.' + p.id + '.shots'], words = d['persona.' + p.id + '.words'];
    if (typeof rule === 'string') p.rule = rule.trim();
    if (typeof shots === 'string') p.shots = parseShots(shots);
    if (typeof words === 'string' && (p.words || words.trim())) {   // 단어가 없던 인격에 빈 칸을 만들지 않는다
      const w = parseWords(words); p.words = Object.assign({ ko: [], en: [], ja: [] }, p.words, { ko: w.words });
      if (Object.keys(w.meanings).length || p.meanings) p.meanings = w.meanings;
    }
  }
  return out;
}
const PJ = path.join(ROOT, 'data', 'persona.json');
function personaText(d) { return JSON.stringify(mergePersona(d, JSON.parse(fs.readFileSync(PJ, 'utf8'))), null, 2) + '\n'; }
if (require.main === module) { const r = render(); fs.writeFileSync(path.join(ROOT, 'js', 'prompts-data.js'), r.client); fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'prompts-data.js'), r.worker);
  const pt = personaText(parse(fs.readFileSync(path.join(ROOT, 'data', 'prompts.md'), 'utf8')));
  if (pt !== fs.readFileSync(PJ, 'utf8')) fs.writeFileSync(PJ, pt);   // 말투 구역을 고쳤으면 data/persona.json 에 반영
  fs.writeFileSync(path.join(ROOT, 'worker', 'knowledge', 'persona-data.js'), require('../persona/sync.js').render());
  console.log('ok'); }
module.exports = { parse, render, KEYS, PERSONAS, parseShots, parseWords, mergePersona, personaText };
