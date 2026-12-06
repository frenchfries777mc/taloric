// 코딩 요약 자료(docs/code/*.md: 파이썬, 타입스크립트, Git, SQL 등)를 서고(code 분류)에 넣을 글로 나눈다. 검색 전용이고 학습에는 쓰지 않는다.
// 파일 하나 = 주제 하나, "## 제목" 하나 = 글 하나(id: code/own/<파일>/<제목>). 공식 문서를 베끼지 않고 사실만 직접 정리한 글이다.
// MDN/React 글(code/mdn, code/react)과 같은 분류(code)에 들어가지만 id 앞부분(code/own/)이 달라서 서로 지우지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('../gamedocs/lib');

const CATEGORY = 'code';
const LICENSE = 'Taloric 정리 자료(공개 지식 요약)';
const URL = 'https://frenchfries777.com/ai/';
const MINDOC = 80;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9가-힣]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'x';

function fromFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const base = slug(path.basename(file).replace(/\.md$/i, ''));
  const items = []; const used = new Set();
  G.sections(raw, 2).slice(1).forEach((s) => {
    const text = s.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < MINDOC || !s.title) return;
    let id = 'code/own/' + base + '/' + slug(s.title), n = 2; const b = id;
    while (used.has(id)) id = b + '-' + (n++);
    used.add(id);
    items.push({ id, title: '코딩 자료: ' + s.title, url: URL, text, license: LICENSE, source: 'notes', topic: base });
  });
  return items;
}

function fromDir(dir) {
  const items = []; const files = [];
  if (!dir || !fs.existsSync(dir)) return { items, files };
  fs.readdirSync(dir).filter((f) => /\.md$/i.test(f)).sort().forEach((f) => {
    const got = fromFile(path.join(dir, f)); files.push({ file: f, docs: got.length }); got.forEach((x) => items.push(x));
  });
  return { items, files };
}

// 새로 고침에서 "사라진 글"을 가리는 범위: 내가 쓴 글(code/own/)만. MDN·React 글은 건드리지 않는다.
const scopeOf = (id) => (String(id).startsWith('code/own/') ? 'code/own/' : String(id).split('/').slice(0, 2).join('/') + '/');

module.exports = { CATEGORY, LICENSE, fromFile, fromDir, scopeOf, planHash: G.planHash, estimate: G.estimate };
