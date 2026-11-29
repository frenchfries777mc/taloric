// 우리말샘 뜻풀이 모으기 (순수 함수 + 얇은 API 호출). 네트워크는 fetch 를 주입받아 시험에서 가짜로 바꾼다.
// 가져오는 것: 표제어, 품사, 뜻풀이(definition) 뿐. 용례(part=exam)와 멀티미디어는 요청하지 않는다(출전 있는 용례·멀티미디어는 따로 허락이 필요해서).
// 표기: 우리말샘, CC BY-SA 2.0 KR
'use strict';
const crypto = require('crypto');

const API = 'https://opendict.korean.go.kr/api/search';
const LICENSE = '우리말샘, CC BY-SA 2.0 KR';
const CATEGORY = 'dictionary';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 완성형 한글 중 자주 쓰는 2,350자(KS X 1001). 낱말의 첫 글자로 나눠서 훑는다.
function syllables() {
  const dec = new TextDecoder('euc-kr'), out = [];
  for (let a = 0xB0; a <= 0xC8; a++) for (let b = 0xA1; b <= 0xFE; b++) {
    const s = dec.decode(Uint8Array.from([a, b]));
    if (s.length === 1 && s >= '가' && s <= '힣') out.push(s);
  }
  return out;
}

// 우리말샘 검색 한 번. 키는 주소에만 들어가고 오류 글에는 절대 넣지 않는다.
function apiClient(o) {
  const f = o.fetch || fetch, gap = o.gap == null ? 300 : o.gap, retries = o.retries == null ? 5 : o.retries;
  let last = 0, calls = 0;
  async function search(params) {
    const u = new URL(API);
    Object.entries({ key: o.key, req_type: 'json', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    let err;
    for (let a = 0; a <= retries; a++) {
      const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait);
      last = Date.now(); calls++;
      try {
        const r = await f(u.toString(), { headers: { accept: 'application/json' } });
        if (r.status === 429 || r.status >= 500) throw new Error('HTTP ' + r.status);
        if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { fatal: true });
        const t = await r.text();
        let j; try { j = JSON.parse(t); } catch (e) { throw new Error('JSON 이 아니에요'); }
        if (j && j.error) throw Object.assign(new Error('우리말샘 오류 ' + j.error.error_code + ' ' + String(j.error.message || '').slice(0, 80)), { fatal: true, code: String(j.error.error_code) });
        return j;
      } catch (e) { err = e; if (e.fatal) throw e; await sleep(Math.min((o.wait == null ? 2000 : o.wait) * Math.pow(2, a), 60000)); }
    }
    throw new Error('재시도 끝: ' + (err && err.message));
  }
  return { search, get calls() { return calls; } };
}

const arr = (x) => x == null ? [] : Array.isArray(x) ? x : [x];
const clean = (s) => String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

// 응답 → [{word, code, pos, def, link, type}] (뜻 하나가 한 줄)
function senses(j) {
  const ch = j && j.channel;
  if (!ch) return [];
  const out = [];
  arr(ch.item).forEach((it) => arr(it.sense).forEach((s) => {
    const word = clean(it.word).replace(/[\^]/g, ''), def = clean(s.definition);
    if (!word || !def) return;
    out.push({ word, code: Number(s.target_code) || 0, no: Number(s.sense_no) || 0, pos: clean(s.pos), def, link: clean(s.link), type: clean(s.type) });
  }));
  return out;
}

// 같은 낱말의 뜻을 모아 문서 하나로
function toDocs(rows, o) {
  o = o || {};
  const maxSenses = o.maxSenses || 12, maxDef = o.maxDef || 300;
  const by = new Map();
  rows.forEach((r) => { if (!by.has(r.word)) by.set(r.word, new Map()); by.get(r.word).set(r.code || r.def, r); });
  const docs = [];
  by.forEach((m, word) => {
    const list = Array.from(m.values()).sort((a, b) => (a.code - b.code) || (a.no - b.no)).slice(0, maxSenses);
    const text = word + '\n' + list.map((s, i) => (i + 1) + '. ' + (s.pos ? '[' + s.pos + '] ' : '') + s.def.slice(0, maxDef)).join('\n');
    const first = list[0];
    docs.push({ word, code: first.code, url: first.link || ('https://opendict.korean.go.kr/dictionary/view?sense_no=' + first.code), text });
  });
  return docs.sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
}

// 계획의 지문: 낱말과 본문. 이 값을 사장님이 승인한다.
function planHash(items, chunk) {
  return crypto.createHash('sha256').update(JSON.stringify({ chunk: chunk || 500, items: items.map((x) => [x.word, x.code, x.text]) })).digest('hex');
}

// 크기 어림: 계획에 본문이 다 있으니 표본 없이 전부 센다. perChunkOverhead = 벡터·색인·행 머리 등 조각마다 드는 바이트
function estimate(items, chunker, o) {
  const over = (o && o.perChunkOverhead) || 1400;
  let chunks = 0, bytes = 0;
  items.forEach((x) => { const ch = chunker(x); chunks += ch.length; ch.forEach((c) => { bytes += Buffer.byteLength(c.text + c.heading); }); });
  return { docs: items.length, chunks, textMb: Math.round(bytes / 1048576 * 10) / 10, totalMb: Math.round((chunks * over + bytes) / 1048576) };
}

module.exports = { API, LICENSE, CATEGORY, syllables, apiClient, senses, toDocs, planHash, estimate, clean };
