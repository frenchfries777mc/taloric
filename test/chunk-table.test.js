'use strict';
// node test/chunk-table.test.js
const assert = require('assert');
const { chunkDoc, pieces } = require('../knowledge/lib/chunk');
let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const row = (i) => '| 캐릭터' + i + ' | 체력 ' + (3000 + i) + ' | 피해 ' + (300 + i) + ' | 사거리 ' + (100 + i) + ' |';
const table = (k) => ['| 캐릭터 | 체력 | 피해 | 사거리 |', '|---|---|---|---|'].concat(Array.from({ length: k }, (_, i) => row(i))).join('\n');

t('long table: every chunk that starts mid-table gets the header and separator', () => {
  const ps = pieces('표 설명입니다 이 줄은 충분히 길어요.\n\n' + table(40), 300);
  assert.ok(ps.length >= 4);
  ps.filter((p) => /\| 캐릭터\d+ \|/.test(p)).forEach((p) => assert.ok(/\| 캐릭터 \| 체력 \| 피해 \| 사거리 \|\n\|---\|---\|---\|---\|/.test(p), '머리글 없음: ' + p.slice(0, 60)));
  const rows = ps.join('\n').split('\n').filter((l) => /캐릭터\d+ /.test(l));
  assert.strictEqual(rows.length, 40);   // 본문 줄은 하나도 빠지거나 겹치지 않는다
});
t('first chunk is not given a duplicate header', () => {
  const ps = pieces(table(40), 300); assert.strictEqual((ps[0].match(/\| 캐릭터 \| 체력/g) || []).length, 1);
});
t('short table stays one chunk unchanged', () => { const x = table(3); assert.deepStrictEqual(pieces(x, 500), [x]); });
t('text between tables does not borrow a header; second table uses its own', () => {
  const two = table(20) + '\n\n문장입니다. 표와 상관없는 설명 글이에요 길게 쓴 줄.\n\n| 아이템 | 값 |\n|---|---|\n' + Array.from({ length: 30 }, (_, i) => '| 아이템' + i + ' | ' + (i * 7) + ' |').join('\n');
  const ps = pieces(two, 300);
  const later = ps.filter((p) => /아이템\d+ /.test(p) && !/캐릭터/.test(p));
  assert.ok(later.length >= 2); later.forEach((p) => assert.ok(p.startsWith('| 아이템 | 값 |\n|---|---|') || p.includes('문장입니다')));
});
t('too-long header is not repeated', () => {
  const big = '| ' + Array.from({ length: 30 }, (_, i) => '열이름' + i).join(' | ') + ' |', sep = '|' + '---|'.repeat(30);
  const ps = pieces(big + '\n' + sep + '\n' + Array.from({ length: 30 }, (_, i) => '| ' + Array.from({ length: 30 }, () => i).join(' | ') + ' |').join('\n'), 300);
  assert.ok(ps.every((p, i) => i === 0 || !p.startsWith('| 열이름0')));
});
t('chunkDoc keeps heading and repeats header within a section', () => {
  const ch = chunkDoc({ title: '표', text: '## 수치\n\n' + table(40) }, 300);
  assert.ok(ch.length >= 4 && ch.every((c) => c.heading === '수치') && ch.every((c) => /\| 캐릭터 \| 체력/.test(c.text)));
});
t('text without tables chunks exactly as before', () => {
  const x = Array.from({ length: 30 }, (_, i) => '문장 ' + i + ' 입니다. 길게 쓰는 설명이에요.').join('\n');
  const ps = pieces(x, 200); assert.ok(ps.every((p) => p.length <= 200)); assert.strictEqual(ps.join('\n'), x);
});
console.log('chunk-table: ' + n + ' ok');
