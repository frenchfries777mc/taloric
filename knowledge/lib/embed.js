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

module.exports = { MODEL, DIM, embedTexts };
