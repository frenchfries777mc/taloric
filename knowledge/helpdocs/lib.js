// Taloric 사용 안내(docs/help/*.md)를 서고(help 분류)에 넣을 글로 나눈다. 검색 전용이고 학습에는 쓰지 않는다.
// 파일 하나 = 주제 하나, "## 제목" 하나 = 글 하나(id: help/<파일>/<제목>). 새 기능을 만드는 PR 은 docs/help 도 같이 고친다(README 의 "도움말 규칙").
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('../gamedocs/lib');

const CATEGORY = 'help';
const LICENSE = 'Taloric 사용 안내';
const URL = 'https://frenchfries777.com/ai/';
const MINDOC = 80;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9가-힣]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'x';

function fromFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const base = slug(path.basename(file).replace(/\.md$/i, ''));
  const h1 = (/^#\s+(.+)$/m.exec(raw) || [])[1] || 'Taloric 사용 안내';
  const items = []; const used = new Set();
  G.sections(raw, 2).slice(1).forEach((s) => {
    const text = s.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < MINDOC || !s.title) return;
    let id = 'help/' + base + '/' + slug(s.title), n = 2; const b = id;
    while (used.has(id)) id = b + '-' + (n++);
    used.add(id);
    items.push({ id, title: h1.replace(/^Taloric 사용 안내:\s*/, 'Taloric 사용 안내: ') + ' › ' + s.title, url: URL, text, license: LICENSE, source: 'help', topic: base });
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

// 도움말은 분류 전체가 한 덩어리다(파일이 지워지면 그 글도 사라져야 한다). 절반 넘게 지우게 되면 멈추는 안전장치는 그대로다.
const scopeOf = () => 'help/';

module.exports = { CATEGORY, LICENSE, fromFile, fromDir, scopeOf, planHash: G.planHash, estimate: G.estimate };
