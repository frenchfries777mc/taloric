// 바뀐 부분을 싸게 가려내는 앞단 필터. 여기서 걸러지면 AI를 부르지 않는다.

// 시계, "3분 전", 조회수처럼 매번 바뀌는 글자는 같은 것으로 본다. 날짜와 가격은 그대로 둔다(마감일·가격 감시가 목적이라서).
export function normalizeLine(l) {
  return String(l)
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, '‹시각›')
    .replace(/\d+\s*(초|분|시간|일|주|개월|달|년)\s*전/g, '‹전›')
    .replace(/\b\d+\s*(seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago\b/gi, '‹전›')
    .replace(/(방금|just now)/gi, '‹전›')
    .replace(/(조회수?|views?|댓글|comments?|좋아요|likes?|추천|공유|shares?)\s*[:：]?\s*[\d,.]+\s*[kKmM만천]?/gi, '‹수›')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function contentHash(lines) {
  return sha256(lines.map(normalizeLine).join('\n'));
}

function counts(lines) {
  const m = new Map();
  for (const l of lines) { const k = normalizeLine(l); if (k) m.set(k, (m.get(k) || 0) + 1); }
  return m;
}

// 줄 모음끼리 비교한다(순서가 바뀐 것은 무시). added: 새로 생긴 줄, removed: 사라진 줄 (원래 글자 그대로)
export function diffLines(oldLines, newLines) {
  const o = counts(oldLines), n = counts(newLines);
  const added = [], removed = [];
  const left = new Map(o);
  for (const l of newLines) {
    const k = normalizeLine(l);
    if (!k) continue;
    const c = left.get(k) || 0;
    if (c > 0) left.set(k, c - 1);
    else added.push(l);
  }
  const left2 = new Map(n);
  for (const l of oldLines) {
    const k = normalizeLine(l);
    if (!k) continue;
    const c = left2.get(k) || 0;
    if (c > 0) left2.set(k, c - 1);
    else removed.push(l);
  }
  return { added, removed };
}

// 돌려주는 값: {action:'baseline'|'skip'|'judge', reason, added, removed}
export function prefilter(oldLines, newLines, opts = {}) {
  const minChars = opts.minChars == null ? 6 : opts.minChars;
  const cap = opts.maxDiffLines || 40;
  if (!oldLines) return { action: 'baseline', reason: 'first', added: [], removed: [] };
  const d = diffLines(oldLines, newLines);
  if (!d.added.length && !d.removed.length) return { action: 'skip', reason: 'same', added: [], removed: [] };
  const size = d.added.concat(d.removed).reduce((a, l) => a + normalizeLine(l).length, 0);
  if (size < minChars) return { action: 'skip', reason: 'tiny', added: d.added, removed: d.removed };
  return { action: 'judge', reason: 'changed', added: d.added.slice(0, cap), removed: d.removed.slice(0, cap), moreAdded: Math.max(0, d.added.length - cap), moreRemoved: Math.max(0, d.removed.length - cap) };
}
