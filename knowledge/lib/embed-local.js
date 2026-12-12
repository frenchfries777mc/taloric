// 공개 embeddinggemma-2 를 이 컴퓨터(GitHub Actions 러너)에서 직접 돌려 256차원 벡터를 만든다.
// Cloudflare Workers AI 의 @cf/google/embeddinggemma-2(dimensions 256)와 같은 벡터가 나온다(코사인 0.9999 이상, 2026-12-12 시험).
// 그래서 서고에 이미 있는 벡터·검색 질문 벡터와 그대로 섞어 쓸 수 있고, Cloudflare 하루 한도(뉴런)를 쓰지 않는다.
// 필요한 패키지는 knowledge/localembed 에 있다(그 폴더에서 npm ci). 입력 글은 embedInputG 로 만든 그대로 넘긴다.
'use strict';
const path = require('path');

const MODEL_ID = 'onnx-community/embeddinggemma-2-ONNX';
const DIM = 256;

// 768차원에서 앞 256개만 쓰고(마트료시카) 다시 길이 1로 맞춘 뒤, Cloudflare 경로와 같게 소수 5자리로 줄인다.
function to256(full) {
  const v = Array.from(full).slice(0, DIM);
  const n = Math.hypot(...v) || 1;
  return v.map((x) => Math.round((x / n) * 1e5) / 1e5);
}

// 모델은 한 번만 불러 둔다. o.dtype: 'fp32'(기본, Cloudflare 와 가장 가깝다) | 'q8'
function createLocalGemma(o = {}) {
  let ready = null;
  async function load() {
    const dir = o.packageDir || path.join(__dirname, '..', 'localembed');
    const entry = require.resolve('@huggingface/transformers', { paths: [dir] });
    const T = await import(require('url').pathToFileURL(entry).href);
    if (o.cacheDir) T.env.cacheDir = o.cacheDir;
    const config = await T.AutoConfig.from_pretrained(MODEL_ID);
    config.vision_config = null; config.audio_config = null;   // 글만 쓴다(그림·소리 부분은 받지 않는다)
    const tok = await T.AutoTokenizer.from_pretrained(MODEL_ID);
    const model = await T.AutoModel.from_pretrained(MODEL_ID, { config, device: 'cpu', dtype: o.dtype || 'fp32' });
    return { tok, model };
  }
  return async function embed(texts) {
    if (!ready) ready = load();
    const { tok, model } = await ready;
    const out = new Array(texts.length), batch = o.batch || 8;
    // 길이가 비슷한 것끼리 묶어 덧붙임(padding)을 줄인다. 결과는 원래 순서로 돌려준다.
    const order = texts.map((t, i) => i).sort((a, b) => texts[a].length - texts[b].length);
    for (let i = 0; i < order.length; i += batch) {
      const idx = order.slice(i, i + batch);
      const { sentence_embedding: e } = await model(await tok(idx.map((k) => texts[k]), { padding: true, truncation: true }));
      const width = e.dims[1];
      idx.forEach((k, j) => { out[k] = to256(e.data.subarray(j * width, (j + 1) * width)); });
    }
    return out;
  };
}

module.exports = { createLocalGemma, to256, MODEL_ID, DIM };
