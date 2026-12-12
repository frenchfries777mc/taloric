// 위키 조각(헤딩 있는 것 포함)도 맞는지: 직접 계산한 문서 벡터로 서고를 찾으면 그 조각이 점수 ~1 로 맨 위에 나와야 한다.
import { AutoConfig, AutoModel, AutoTokenizer } from '@huggingface/transformers';
const base = process.env.ORACLE_URL, auth = { authorization: 'Bearer ' + process.env.ORACLE_WRITE_TOKEN, 'content-type': 'application/json' };
const match = async (v, n) => (await fetch(base + '/w/match', { method: 'POST', headers: auth, body: JSON.stringify({ query_embedding: '[' + v.join(',') + ']', match_count: n }) })).json();
const id = 'onnx-community/embeddinggemma-2-ONNX';
const config = await AutoConfig.from_pretrained(id); config.vision_config = config.audio_config = null;
const tok = await AutoTokenizer.from_pretrained(id);
const model = await AutoModel.from_pretrained(id, { config, device: 'cpu', dtype: 'fp32' });
const embed = async (s) => { const { sentence_embedding } = await model(await tok([s], { padding: true, truncation: true })); const v = Array.from(sentence_embedding.data).slice(0, 256); const n = Math.hypot(...v); return v.map((x) => Math.round((x / n) * 1e5) / 1e5); };
const seen = new Map();
for (const q of ['조선의 왕', '축구 월드컵', '반도체 산업', '한국 드라마 배우', '태양계 행성']) {
  for (const r of await match(await embed('task: search result | query: ' + q), 4)) if (r.category && /wiki/.test(r.category)) seen.set(r.chunk_id, r);
}
let ok = 0, n = 0, withHead = 0; const scores = [];
for (const r of [...seen.values()].slice(0, 16)) {
  const v = await embed('title: ' + r.title + ' | text: ' + (r.heading ? r.heading + '\n' : '') + String(r.text).slice(0, 6000));
  const top = (await match(v, 1))[0];
  n++; if (r.heading) withHead++; if (top && top.chunk_id === r.chunk_id) ok++; scores.push(top && top.chunk_id === r.chunk_id ? top.score : 0);
}
console.log('wiki chunks tested ' + n + ' (with heading ' + withHead + '), own chunk on top ' + ok + ', score min ' + Math.min(...scores).toFixed(5));
console.log('categories seen: ' + [...new Set([...seen.values()].map((r) => r.category))].join(','));
