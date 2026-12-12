// 한 번만 쓰는 시험: 서고에 저장된 Cloudflare embeddinggemma-2(256차원) 벡터와 공개 모델(onnx-community/embeddinggemma-2-ONNX)로 직접 계산한 벡터가 같은지 본다.
import { AutoConfig, AutoModel, AutoTokenizer } from '@huggingface/transformers';
const url = 'https://kebsbuvuutilitwlvxzv.supabase.co/rest/v1/';
const h = { apikey: process.env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_KEY };
const rows = await (await fetch(url + 'kb_chunks?select=id,heading,text,embedding256,doc_id&embedding256=not.is.null&order=id.desc&limit=12', { headers: h })).json();
const ids = [...new Set(rows.map((r) => r.doc_id))];
const docs = await (await fetch(url + 'kb_docs?select=id,title&id=in.(' + ids.map((x) => '"' + x + '"').join(',') + ')', { headers: h })).json();
const title = Object.fromEntries(docs.map((d) => [d.id, d.title]));
const input = (r) => 'title: ' + title[r.doc_id] + ' | text: ' + (r.heading ? r.heading + '\n' : '') + String(r.text).slice(0, 6000);
const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const cos = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const id = 'onnx-community/embeddinggemma-2-ONNX';
const config = await AutoConfig.from_pretrained(id); config.vision_config = config.audio_config = null;
const tok = await AutoTokenizer.from_pretrained(id);
for (const dtype of ['fp32', 'q8']) {
  const model = await AutoModel.from_pretrained(id, { config, device: 'cpu', dtype });
  const t0 = Date.now(); const sims = [];
  for (const r of rows) {
    const { sentence_embedding } = await model(await tok([input(r)], { padding: true, truncation: true }));
    const mine = norm(Array.from(sentence_embedding.data).slice(0, 256));
    const cf = norm(JSON.parse(r.embedding256));
    sims.push(cos(mine, cf));
  }
  const ms = (Date.now() - t0) / rows.length;
  console.log(dtype + ': cosine min ' + Math.min(...sims).toFixed(5) + ' avg ' + (sims.reduce((a, b) => a + b, 0) / sims.length).toFixed(5) + ', ' + Math.round(ms) + 'ms per chunk');
  console.log('  ' + sims.map((s) => s.toFixed(4)).join(' '));
}
