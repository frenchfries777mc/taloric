// 글 하나를 소제목(##) 단위로 자르고, 한 조각이 MAX 글자를 넘지 않게 나눈다.
// train/chunks.js 의 자르기 규칙과 같은 모양이다(학습 때 본 조각과 실전 조각이 닮아야 한다).
'use strict';

const MAX = 500;

function clean(s) {
  return String(s).replace(/\r/g, '').replace(/\*\*/g, '').replace(/__/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

// 긴 글은 줄 단위로, 한 줄이 너무 길면 문장 단위로 MAX 안으로 나눈다
function pieces(text, max) {
  max = max || MAX;
  const lines = [];
  text.split('\n').forEach((ln) => {
    while (ln.length > max) {
      let cut = Math.max(ln.lastIndexOf('. ', max), ln.lastIndexOf('다. ', max), ln.lastIndexOf('。', max));
      if (cut < 80) cut = max; else cut += 1;
      lines.push(ln.slice(0, cut).trim());
      ln = ln.slice(cut).trim();
    }
    lines.push(ln);
  });
  const out = [];
  let cur = '';
  lines.forEach((ln) => {
    if (cur && (cur + '\n' + ln).length > max) { out.push(cur.trim()); cur = ''; }
    cur += (cur ? '\n' : '') + ln;
  });
  if (cur.trim()) out.push(cur.trim());
  return out.filter((p) => p.length >= 25);
}

// → [{ idx, heading, text }]  (조각이 하나도 안 나오는 아주 짧은 글은 통째로 한 조각)
function chunkDoc(doc, max) {
  const lines = clean(doc.text).split('\n');
  const secs = [{ h: '', t: '' }];
  let cur = secs[0];
  lines.forEach((ln) => {
    const m = /^##\s+(.*)$/.exec(ln);
    if (m) { cur = { h: m[1].trim(), t: '' }; secs.push(cur); } else cur.t += (cur.t ? '\n' : '') + ln;
  });
  const out = [];
  secs.forEach((s) => {
    pieces(s.t.trim(), max).forEach((p) => out.push({ idx: out.length, heading: s.h, text: p }));
  });
  if (!out.length) {
    const whole = clean(doc.text);
    if (whole) out.push({ idx: 0, heading: '', text: whole.slice(0, max || MAX) });
  }
  return out;
}

// 임베딩에 넣는 글: 제목과 소제목을 앞에 붙여서 조각만 봐도 무엇에 대한 글인지 알게 한다
function embedInput(doc, chunk) {
  return doc.title + (chunk.heading ? ' > ' + chunk.heading : '') + '\n' + chunk.text;
}

// embeddinggemma 용 문서 글(평가에서 쓴 것과 같은 모양)
function embedInputG(doc, chunk) {
  return 'title: ' + doc.title + ' | text: ' + (chunk.heading ? chunk.heading + '\n' : '') + String(chunk.text).slice(0, 6000);
}

module.exports = { MAX, clean, pieces, chunkDoc, embedInput, embedInputG };
