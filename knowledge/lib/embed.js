// Cloudflare Workers AI 임베딩 (@cf/baai/bge-m3, 1024차원). 토큰은 환경변수로만 받는다.
'use strict';

const MODEL = '@cf/baai/bge-m3';
const DIM = 1024;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// texts: string[] → number[][]  (한 번에 batch 개씩, 실패하면 늦춰서 다시)
async function embedTexts(texts, o) {
  const f = o.fetch || fetch;
  const batch = o.batch || 16, retries = o.retries == null ? 4 : o.retries, wait = o.wait == null ? 1500 : o.wait;
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(o.accountId) + '/ai/run/' + MODEL;
  const out = [];
  for (let i = 0; i < texts.length; i += batch) {
    const part = texts.slice(i, i + batch);
    let vectors = null, lastErr;
    for (let a = 0; a <= retries && !vectors; a++) {
      try {
        const r = await f(url, { method: 'POST', headers: { authorization: 'Bearer ' + o.token, 'content-type': 'application/json' }, body: JSON.stringify({ text: part }) });
        if (r.status === 429 || r.status >= 500) throw new Error('HTTP ' + r.status);
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || j.success === false) throw Object.assign(new Error('임베딩 실패 HTTP ' + r.status + ' ' + JSON.stringify(j && j.errors || '').slice(0, 200)), { fatal: true });
        const data = (j.result && j.result.data) || j.data;
        if (!Array.isArray(data) || data.length !== part.length) throw Object.assign(new Error('임베딩 응답 개수가 달라요'), { fatal: true });
        data.forEach((v) => { if (!Array.isArray(v) || v.length !== DIM) throw Object.assign(new Error('임베딩 차원이 ' + DIM + ' 이 아니에요'), { fatal: true }); });
        vectors = data;
      } catch (e) {
        lastErr = e;
        if (e.fatal) throw e;
        await sleep(wait * Math.pow(2, a));
      }
    }
    if (!vectors) throw new Error('임베딩 재시도 끝: ' + (lastErr && lastErr.message));
    // 소수 5자리로 줄여 전송량을 줄인다(코사인 순위에는 영향이 없다)
    vectors.forEach((v) => out.push(v.map((x) => Math.round(x * 1e5) / 1e5)));
  }
  return out;
}


// ---- embeddinggemma-2 (Matryoshka: dimensions 128/256/512/768) ----
const GEMMA = '@cf/google/embeddinggemma-2';

// 여러 모양의 응답에서 벡터 목록만 꺼낸다: {result:{data}}, {data:[{embedding}|[...]]}
function extractVectors(j) {
  const d = (j && j.result && j.result.data) || (j && j.data) || (j && Array.isArray(j.result) ? j.result : null);
  if (!Array.isArray(d)) return null;
  const out = d.map((x) => Array.isArray(x) ? x : (x && Array.isArray(x.embedding) ? x.embedding : null));
  return out.every(Boolean) ? out : null;
}

// texts → number[][] (dimensions 차원). 배치를 concurrency 개씩 동시에 보내고, 429/5xx 는 늦춰서 다시 보낸다.
async function embedGemma(texts, o) {
  const f = o.fetch || fetch, dim = o.dimensions || 256;
  const batch = o.batch || 16, retries = o.retries == null ? 4 : o.retries, wait = o.wait == null ? 1500 : o.wait, conc = o.concurrency || 4;
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(o.accountId) + '/ai/run/' + GEMMA;
  const parts = [];
  for (let i = 0; i < texts.length; i += batch) parts.push(texts.slice(i, i + batch));
  const out = new Array(parts.length);
  let next = 0;
  async function one(part) {
    let lastErr;
    for (let a = 0; a <= retries; a++) {
      try {
        const r = await f(url, { method: 'POST', headers: { authorization: 'Bearer ' + o.token, 'content-type': 'application/json' }, body: JSON.stringify({ input: part, dimensions: dim }) });
        if (r.status === 429 || r.status >= 500) throw new Error('HTTP ' + r.status);
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || j.success === false) throw Object.assign(new Error('gemma 임베딩 실패 HTTP ' + r.status + ' ' + JSON.stringify((j && j.errors) || '').slice(0, 200)), { fatal: true });
        const v = extractVectors(j);
        if (!v || v.length !== part.length) throw Object.assign(new Error('gemma 응답 모양이 달라요: ' + JSON.stringify(j).slice(0, 200)), { fatal: true });
        v.forEach((x) => { if (x.length !== dim || !x.every(Number.isFinite)) throw Object.assign(new Error('gemma 차원이 ' + dim + ' 이 아니에요(' + x.length + ')'), { fatal: true }); });
        return v.map((x) => x.map((y) => Math.round(y * 1e5) / 1e5));
      } catch (e) {
        lastErr = e;
        if (e.fatal) throw e;
        await sleep(wait * Math.pow(2, a));
      }
    }
    throw new Error('gemma 임베딩 재시도 끝: ' + (lastErr && lastErr.message));
  }
  async function worker() {
    while (true) { const i = next++; if (i >= parts.length) return; out[i] = await one(parts[i]); if (o.onProgress) o.onProgress(i + 1, parts.length); }
  }
  await Promise.all(Array.from({ length: Math.min(conc, parts.length) }, worker));
  return [].concat.apply([], out);
}

module.exports = { MODEL, DIM, embedTexts, GEMMA, extractVectors, embedGemma };
