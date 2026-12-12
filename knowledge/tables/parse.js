// 글 안의 마크다운 표를 구조로 바꾼다(AI 없이 규칙만). 계산 답변(worker/knowledge/calc.js)이 쓰는 표 저장소(kb_tables)에 넣을 모양이다.
// 칸은 원문 글자 그대로 둔다("5/8/12", "38", "14% × max(0.2, 1 − 0.2E)"). 숫자로 읽는 일은 계산할 때 calc.js 가 한다.
'use strict';

const isRow = (ln) => /^\s*\|.*\|\s*$/.test(ln);
const isSep = (ln) => /^\s*\|[\s:|-]+\|\s*$/.test(ln) && /-/.test(ln);
const clean = (s) => String(s).replace(/`/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

// 칸 나누기: 백틱 안의 | 와 \| 는 칸 경계가 아니다
function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = []; let cur = '', tick = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '`') tick = !tick;
    if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (ch === '|' && !tick) { cells.push(cur); cur = ''; } else cur += ch;
  }
  cells.push(cur);
  return cells.map(clean);
}

const MAX_ROWS = 200, MAX_CELL = 240, MAX_JSON = 24000;
const TOTAL = /(?:합계?|총합)\s*(?:은|는|=|:)?\s*(\d+(?:\.\d+)?)(?!\s*[가-힣a-z]*\s*(?:개|마리|명)\b)/;

// doc: { id, title, text } → [{ idx, game, heading, caption, notes, cols, rows, total_hint }]
function extractTables(doc) {
  const lines = String(doc.text || '').replace(/\r/g, '').split('\n');
  const game = (/^gamesrc\/([a-z0-9-]+)\//.exec(String(doc.id || '')) || [])[1] || null;
  const out = []; let heading = '', fence = false;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*```/.test(ln)) { fence = !fence; continue; }
    if (fence) continue;
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(ln);
    if (h) { heading = clean(h[1]); continue; }
    if (!(isRow(ln) && i + 1 < lines.length && isSep(lines[i + 1]))) continue;
    const cols = splitRow(ln); if (cols.length < 2) continue;
    let j = i + 2; const rows = [];
    while (j < lines.length && isRow(lines[j])) {
      if (!isSep(lines[j])) {
        const c = splitRow(lines[j]).slice(0, cols.length).map((x) => x.slice(0, MAX_CELL));
        while (c.length < cols.length) c.push('');
        if (rows.length < MAX_ROWS) rows.push(c);
      }
      j++;
    }
    // 표 바로 앞 한 줄(설명)과 뒤 몇 줄(각주)
    let k = i - 1; while (k >= 0 && !lines[k].trim() && i - k <= 2) k--;
    const cap = k >= 0 && lines[k].trim() && !isRow(lines[k]) && !/^#{1,6}\s/.test(lines[k]) && !/^\s*```/.test(lines[k]) ? clean(lines[k]).slice(0, 200) : '';
    const notes = []; let m = j; while (m < lines.length && !lines[m].trim() && m - j <= 1) m++;
    while (m < lines.length && notes.length < 4 && lines[m].trim() && !isRow(lines[m]) && !/^#{1,6}\s/.test(lines[m]) && !/^\s*```/.test(lines[m]) && lines[m].trim() !== '---') { notes.push(clean(lines[m])); m++; }
    const note = notes.join(' ').slice(0, 400);
    const t = TOTAL.exec(clean(heading + ' ' + cap + ' ' + note));
    const tb = { idx: out.length, game, heading: heading.slice(0, 160), caption: cap, notes: note, cols, rows, total_hint: t ? Number(t[1]) : null };
    if (rows.length && JSON.stringify(tb).length <= MAX_JSON) out.push(tb);
    i = j - 1;
  }
  return out.map((t, n) => ({ ...t, idx: n }));
}

module.exports = { extractTables, splitRow, isRow, isSep };
