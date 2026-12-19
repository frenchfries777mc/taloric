'use strict';
// 실행: node test/prompts.test.js   (data/prompts.md 의 사본 일치, 모든 구역이 차 있는지, 앱이 그 글을 그대로 쓰는지)
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ROOT = path.join(__dirname, '..'), sync = require('../tools/prompts/sync.js');
(async () => {
  const r = sync.render();
  ok(fs.readFileSync(path.join(ROOT, 'js', 'prompts-data.js'), 'utf8') === r.client && fs.readFileSync(path.join(ROOT, 'worker', 'knowledge', 'prompts-data.js'), 'utf8') === r.worker, '사본이 data/prompts.md 와 달라요: node tools/prompts/sync.js');
  const d = sync.parse(fs.readFileSync(path.join(ROOT, 'data', 'prompts.md'), 'utf8'));
  ok(sync.KEYS.every((k) => d[k] && d[k].trim()) && !('ref.haiku' in d), '모든 구역이 차 있고 참고용 구역은 안 옮긴다');
  ok(sync.parse('## a [x.y]\n설명\n\n```\n한 줄\n둘째 줄\n```\n## b [z]\n```\n끝\n```')['x.y'] === '한 줄\n둘째 줄', '``` 안쪽 글만 가져온다');
  const P = require('../js/prompts-data.js'), K = require('../js/knowledge.js');
  ok(K.block([], 6000) === P['docs.none'] && K.block([{ title: 't', text: 'x', url: 'https://frenchfries777.com/a' }], 6000).startsWith(P['docs.found']), '자료 안내가 파일 글 그대로');
  const jp = K.judgePrompt('야', []);
  ok(jp.includes(P['judge.yes']) && jp.includes(P['judge.no']), '자료 찾기 판정이 파일 글 그대로');
  const W = await import('../worker/knowledge/worker.js');
  ok(W.TRAIN_SYSTEM === P['llama.system'] && W.fledgeSystem().includes("출처:' 줄은 쓰지 마") && !W.fledgeSystem().includes("'출처:' 줄로 적어"), '라마 지시문, Fledge 의 출처 줄 바꿈');
  console.log('prompts: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
