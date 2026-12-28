// 기능 고르기에 자료 판정을 같이 묻는 글(합친 글)이 기능 고르기 자체를 흐리는지 잰다. 사용: node route-eval.js [출력.json]
// 같은 질문을 따로 묻는 글(sep), 합친 글(joint), 합친 글에서 need 를 먼저 쓰게 한 글(needfirst)로 /pick 에 3번씩 보내 고른 기능을 센다. 검색·고르기만 부르고 DB 를 바꾸지 않는다.
'use strict';
const fs = require('fs');
globalThis.TaloricKnowledge = require('../../js/knowledge.js'); globalThis.TaloricPrompts = require('../../js/prompts-data.js');
const R = require('../../js/router.js');
const BASE = 'https://taloric-knowledge.frenchfries777mc.workers.dev', ORIGIN = 'https://taloric.frenchfries777.com', out = process.argv[2] || 'route-eval.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function pick(prompt) {
  const w = 1700 - (Date.now() - last); if (w > 0) await sleep(w); last = Date.now();
  try { const r = await fetch(BASE + '/pick', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ prompt }) }); const j = await r.json(); return typeof j.text === 'string' ? j.text : ''; } catch (e) { return ''; }
}
// [질문, 후보] (후보는 실서비스 시험에서 실제로 잡힌 것: 계산 후보가 붙는 말)
const Q = [['빛의 속도는 얼마야?', ['calc']], ['에베레스트 산 높이가 얼마야', ['calc']], ['1234 곱하기 56은 얼마야', ['calc']], ['지구에서 달까지 거리는?', ['calc']], ['물은 몇 도에서 끓어?', ['calc']], ['태양계에서 가장 큰 행성은', ['calc']], ['서울에서 부산까지 거리 알려줘', ['calc']], ['스틱세움 하랄드가 뭐야', ['calc']], ['오늘 기분이 좀 별로야', ['calc']], ['안녕', ['smalltalk']], ['야', ['smalltalk']], ['비콘폴 마을 섬이 뭐야', ['calc']]];
const N = 3, rows = [];
(async () => {
  for (const [q, c] of Q) {
    const sep = R.prompt(q, c, ''), joint = R.prompt(q, c, '', true), nf = joint.replace('{"route":"이름","need":"yes 또는 no"}', '{"need":"yes 또는 no","route":"이름"}');
    const row = { q, sep: [], joint: [], needfirst: [] };
    for (let i = 0; i < N; i++) {
      for (const [k, p] of [['sep', sep], ['joint', joint], ['needfirst', nf]]) {
        const t = await pick(p), r = R.parse(t, c.concat(['chat'])), v = R.verdictOf(t);
        row[k].push((r || 'X') + (v ? (v.yes ? '/y' : '/n') : '/-'));
      }
    }
    rows.push(row);
    console.log('E', q, '| sep', row.sep.join(' '), '| joint', row.joint.join(' '), '| needfirst', row.needfirst.join(' '));
  }
  fs.writeFileSync(out, JSON.stringify(rows, null, 1)); console.log('DONE');
})();
