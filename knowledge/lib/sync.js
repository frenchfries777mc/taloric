// 허브 글 목록과 DB를 맞춘다: 새 글·바뀐 글만 임베딩해서 올리고, 파일에서 사라진 글은 지운다.
// 바깥 세상(네트워크)은 deps 로 주입받아서 시험에서 가짜로 바꿀 수 있다.
'use strict';
const { chunkDoc, embedInput, embedInputG } = require('./chunk');
const { validateDoc } = require('./validate');

const DEFAULTS = { minKeepRatio: 0.8, maxErrors: 5, maxEmbedChars: 9000000 };

// deps: { existing: Map(id→hash), embed(texts)→vectors, embed256?(texts)→vectors (있으면 gemma 256 도 같이 저장), upsert(doc,chunks), remove(ids)→n, model }
async function runSync(rawDocs, deps, options) {
  const opt = { ...DEFAULTS, ...(options || {}) };
  const sum = { total: 0, valid: 0, added: 0, changed: 0, unchanged: 0, deleted: 0, skipped: [], errors: [], capped: false, aborted: null, embeddedChars: 0, chunks: 0, dryRun: !!opt.dryRun };

  if (!Array.isArray(rawDocs)) { sum.aborted = '파일 최상위가 목록이 아니에요'; return sum; }
  sum.total = rawDocs.length;

  const docs = [], seen = new Set();
  for (const x of rawDocs) {
    const v = validateDoc(x, opt);
    if (!v.ok) { sum.skipped.push({ id: v.id || '(없음)', kind: v.kind, reason: v.reason }); continue; }
    if (seen.has(v.doc.id)) { sum.aborted = 'id 가 겹쳐요: ' + v.doc.id; return sum; }
    seen.add(v.doc.id);
    docs.push(v.doc);
  }
  sum.valid = docs.length;
  const existing = deps.existing;

  // 안전장치: 파일이 비었거나 글이 갑자기 많이 줄면 아무것도 바꾸지 않는다(실수로 전부 지워지는 사고 방지)
  if (docs.length === 0) { sum.aborted = '올릴 수 있는 글이 하나도 없어요'; return sum; }
  if (existing.size > 0 && docs.length < existing.size * opt.minKeepRatio && !opt.force) {
    sum.aborted = '글이 ' + existing.size + '개에서 ' + docs.length + '개로 ' + Math.round((1 - docs.length / existing.size) * 100) + '% 줄었어요. 맞다면 force 로 다시 실행하세요';
    return sum;
  }

  const todo = [], gone = [];
  for (const d of docs) {
    const h = existing.get(d.id);
    if (h === undefined) todo.push({ d, isNew: true });
    else if (h !== d.content_hash) todo.push({ d, isNew: false });
    else sum.unchanged++;
  }
  for (const id of existing.keys()) if (!seen.has(id)) gone.push(id);

  if (opt.dryRun) {
    sum.added = todo.filter((t) => t.isNew).length;
    sum.changed = todo.length - sum.added;
    sum.deleted = gone.length;
    sum.embeddedChars = todo.reduce((n, t) => n + t.d.text.length, 0);
    sum.chunks = todo.reduce((n, t) => n + chunkDoc(t.d).length, 0);
    return sum;
  }

  todo.sort((a, b) => (a.d.id < b.d.id ? -1 : 1));
  for (const t of todo) {
    const chunks = chunkDoc(t.d);
    const inputs = chunks.map((c) => embedInput(t.d, c));
    const chars = inputs.reduce((n, s) => n + s.length, 0);
    if (sum.embeddedChars + chars > opt.maxEmbedChars) { sum.capped = true; break; }   // 남은 글은 다음 실행에서 이어서
    try {
      const vecs = deps.embed ? await deps.embed(inputs) : null;   // 1024 열은 더 쓰지 않아요(embed 없으면 비움)
      const v256 = deps.embed256 ? await deps.embed256(chunks.map((c) => embedInputG(t.d, c))) : null;
      if (v256 && v256.length !== chunks.length) throw new Error('256차원 임베딩 개수가 달라요');
      await deps.upsert(t.d, chunks.map((c, i) => ({ idx: c.idx, heading: c.heading, text: c.text, embedding: vecs ? '[' + vecs[i].join(',') + ']' : null, model: deps.model, embedding256: v256 ? '[' + v256[i].join(',') + ']' : null })));
      sum.embeddedChars += chars;
      sum.chunks += chunks.length;
      if (t.isNew) sum.added++; else sum.changed++;
    } catch (e) {
      sum.errors.push({ id: t.d.id, reason: String(e && e.message || e).slice(0, 300) });
      if (sum.errors.length >= opt.maxErrors) { sum.aborted = '오류가 ' + opt.maxErrors + '번 나서 멈췄어요'; return sum; }
    }
  }

  // 지워진 글 정리는 올리기에서 오류가 없을 때만 한다
  if (gone.length && sum.errors.length === 0) sum.deleted = await deps.remove(gone);
  return sum;
}

function summaryMarkdown(s, source) {
  const L = ['## Taloric 지식 올리기 결과' + (s.dryRun ? ' (시험 실행, DB는 안 바꿨어요)' : ''), '', '출처: ' + source, ''];
  if (s.aborted) L.push('**멈춤:** ' + s.aborted, '');
  L.push('| 항목 | 개수 |', '|---|---|',
    '| 파일 속 글 | ' + s.total + ' |', '| 올릴 수 있는 글 | ' + s.valid + ' |', '| 새로 올림 | ' + s.added + ' |', '| 바뀐 글 다시 올림 | ' + s.changed + ' |',
    '| 그대로 | ' + s.unchanged + ' |', '| 지워진 글 정리 | ' + s.deleted + ' |', '| 만든 조각 | ' + s.chunks + ' |', '| 임베딩한 글자 수 | ' + s.embeddedChars + ' |');
  if (s.capped) L.push('', '**한 번에 임베딩할 수 있는 양(상한)에 닿아서 남은 글은 다음 실행에서 이어 올려요.**');
  if (s.skipped.length) { L.push('', '### 올리지 않은 글 (' + s.skipped.length + ')'); s.skipped.slice(0, 50).forEach((k) => L.push('- `' + k.id + '` [' + k.kind + '] ' + k.reason)); }
  if (s.errors.length) { L.push('', '### 오류 (' + s.errors.length + ')'); s.errors.forEach((k) => L.push('- `' + k.id + '` ' + k.reason)); }
  return L.join('\n') + '\n';
}

// 종료 코드: 멈췄거나 오류가 있거나 비밀처럼 보이는 글이 있으면 실패로 보고해서 GitHub 가 메일을 보내게 한다
function exitCode(s) {
  if (s.aborted || s.errors.length) return 1;
  if (s.skipped.some((k) => k.kind === 'secret' || k.kind === 'invalid')) return 1;
  return 0;
}

module.exports = { runSync, summaryMarkdown, exitCode, DEFAULTS };
