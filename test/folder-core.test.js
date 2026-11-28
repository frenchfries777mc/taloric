'use strict';
const assert = require('assert');
const C = require('../js/folder-core.js');
let n = 0;
const t = (name, f) => { try { const r = f(); if (r && r.then) return r.then(() => { n++; }, (e) => { console.error('FAIL', name); throw e; }); n++; } catch (e) { console.error('FAIL', name); throw e; } };

(async () => {
  // 경로: 밖으로 나가는 모양은 전부 거절
  for (const p of ['../a.txt', 'a/../b.txt', '/etc/passwd.txt', 'C:/x.txt', 'C:\\x.txt', '~/a.txt', 'a\\b.txt', '.git/config.txt', '.env.txt', 'a/.hidden/b.txt', 'a//b.txt',
    'node_modules/x.js', 'a/./b.txt', 'a:b.txt', 'a/b.txt.', 'x'.repeat(201) + '.txt', 'a/b/c/d/e/f/g.txt', 'a\u0000.txt', 'noext', 'run.exe', '.taloric-backup/x.txt', ''])
    t('reject ' + JSON.stringify(p), () => assert.strictEqual(C.filePath(p).ok, false, p));
  for (const [p, want] of [['a.txt', 'a.txt'], ['메모/오늘 회의.md', '메모/오늘 회의.md'], ['a/b/c.CSV', 'a/b/c.CSV'], ['a/b.txt/', 'a/b.txt']])
    t('accept ' + p, () => { const r = C.filePath(p); assert.ok(r.ok, p + ' ' + r.why); assert.strictEqual(r.path, want); });
  t('dir empty', () => { for (const p of [undefined, '', '.', '/']) assert.deepStrictEqual(C.dirPath(p).parts, []); });
  t('dir bad', () => { assert.strictEqual(C.dirPath('..').ok, false); assert.strictEqual(C.dirPath('a/../..').ok, false); });
  t('visible', () => { assert.ok(!C.visibleName('.git', true)); assert.ok(!C.visibleName('node_modules', true)); assert.ok(!C.visibleName('a.exe', false)); assert.ok(C.visibleName('a.md', false)); assert.ok(C.visibleName('docs', true)); });

  // 줄 비교
  t('diff same', () => { const d = C.diffLines('a\nb\n', 'a\nb\n'); assert.strictEqual(d.add + d.del, 0); });
  t('diff change', () => { const d = C.diffLines('a\nb\nc\n', 'a\nB\nc\n'); assert.deepStrictEqual(d.ops.map(o => o.t + o.s), [' a', '-b', '+B', ' c']); });
  t('diff add/del', () => { const d = C.diffLines('1\n2\n3\n4\n', '1\n3\n4\n5\n'); assert.strictEqual(d.add, 1); assert.strictEqual(d.del, 1); });
  t('diff new', () => { const d = C.diffLines('', 'x\ny\n'); assert.strictEqual(d.add, 2); assert.strictEqual(d.del, 0); });
  t('diff crlf', () => { const d = C.diffLines('a\r\nb\r\n', 'a\nb\n'); assert.strictEqual(d.add + d.del, 0); });
  t('diff approx', () => { const a = Array.from({ length: 2500 }, (_, i) => 'a' + i).join('\n'), b = Array.from({ length: 2500 }, (_, i) => 'b' + i).join('\n'); assert.ok(C.diffLines(a, b).approx); });
  t('fold', () => { const a = Array.from({ length: 30 }, (_, i) => 'l' + i), b = a.slice(); b[15] = 'X'; const f = C.fold(C.diffLines(a.join('\n'), b.join('\n')).ops, 2); assert.strictEqual(f[0].t, '~'); assert.strictEqual(f[0].n, 13); assert.ok(f.some(o => o.t === '+')); assert.strictEqual(f[f.length - 1].t, '~'); });
  t('eol', () => { assert.strictEqual(C.matchEol('a\r\nb', 'x\ny'), 'x\r\ny'); assert.strictEqual(C.matchEol('a\nb', 'x\ny'), 'x\ny'); assert.strictEqual(C.matchEol('a\r\nb', 'x\r\ny'), 'x\r\ny'); });

  // 글자
  t('decode utf8', () => { const r = C.decode(C.encode('한글 ok', false)); assert.strictEqual(r.text, '한글 ok'); assert.strictEqual(r.bom, false); });
  t('decode bom', () => { const r = C.decode(C.encode('한글', true)); assert.strictEqual(r.text, '한글'); assert.strictEqual(r.bom, true); assert.deepStrictEqual(Array.from(C.encode('a', true).slice(0, 3)), [0xef, 0xbb, 0xbf]); });
  t('decode non-utf8', () => assert.strictEqual(C.decode(new Uint8Array([0xb0, 0xa1, 0xb3, 0xaa])), null)); // EUC-KR 가나
  t('decode binary', () => assert.strictEqual(C.decode(new Uint8Array([0x61, 0, 0x62])), null));
  await t('sha256', async () => assert.strictEqual(await C.sha256(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
  t('cut', () => { assert.strictEqual(C.cutForModel('a'.repeat(11001)).cut, true); assert.strictEqual(C.cutForModel('abc').cut, false); });
  console.log('folder-core: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
