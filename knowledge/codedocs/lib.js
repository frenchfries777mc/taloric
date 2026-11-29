// 코딩 문서(MDN 한국어, React 한국어 문서)를 서고에 넣을 계획을 만든다. 검색 전용이고 학습에는 쓰지 않는다.
// 저장소는 GitHub Actions 에서 git 으로 받아 폴더로 넘긴다(이 파일은 폴더만 읽는다. 시험에서는 임시 폴더를 쓴다).
// 라이선스(확인함): MDN 글 CC BY-SA 2.5 이상(저작자 표시 + 같은 조건), 예제 코드는 CC0 또는 MIT / React 문서 CC BY 4.0(저작자 표시)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CATEGORY = 'code';
const SOURCES = {
  mdn: { name: 'MDN 한국어', license: 'MDN Contributors, CC BY-SA 2.5', base: 'https://developer.mozilla.org/ko/docs/', topic: 'mdn' },
  react: { name: 'React 한국어 문서', license: 'React, CC BY 4.0', base: 'https://ko.react.dev/', topic: 'react' }
};
const CAP = 6000;

// 맨 앞 --- 머리말(front matter)과 본문을 나눈다. 값은 한 줄짜리 key: value 만 읽는다.
function parseFront(raw) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(raw));
  if (!m) return { meta: {}, body: String(raw) };
  const meta = {};
  m[1].split(/\r?\n/).forEach((ln) => { const k = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(ln); if (k) meta[k[1]] = k[2].trim().replace(/^["']|["']$/g, ''); });
  return { meta, body: m[2] };
}

// MDN 의 {{매크로("값")}} 은 첫 글자열 값을 남기고 나머지는 지운다
function cleanMdn(body) {
  return String(body)
    .replace(/\{\{\s*[A-Za-z0-9_]+\(\s*["']([^"']+)["'][^}]*\)\s*\}\}/g, '$1')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/^\s*<!--[\s\S]*?-->\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// React 의 MDX: 대문자로 시작하는 태그(<Note>, <Sandpack> 등)만 벗기고 안의 글과 코드는 남긴다. import 줄은 지운다.
function cleanReact(body) {
  return String(body)
    .replace(/^import .*$/gm, '')
    .replace(/<\/?[A-Z][A-Za-z0-9]*(?:\s[^<>]*)?\/?>/g, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// 본문을 CAP 글자 안에서 문단 끝으로 자른다. 너무 짧으면 null
function cutDoc(text, cap) {
  cap = cap || CAP;
  let t = String(text).replace(/\r/g, '').trim();
  if (t.length > cap) {
    let c = Math.max(t.lastIndexOf('\n\n', cap), t.lastIndexOf('\n', cap));
    if (c < cap * 0.6) c = cap;
    t = t.slice(0, c).trim();
  }
  return t.length >= 120 ? t : null;
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) yield* walk(p); }
    else yield p;
  }
}

// mdn: root = translated-content 의 files/ko 폴더, include = web/ 아래에서 받을 하위 폴더들(예: ['javascript','html'])
function fromMdn(root, include) {
  const out = [];
  for (const sub of include) {
    const dir = path.join(root, 'web', sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of walk(dir)) {
      if (!/index\.md$/.test(f)) continue;
      const { meta, body } = parseFront(fs.readFileSync(f, 'utf8'));
      if (!meta.slug || !meta.title) continue;
      const text = cutDoc(cleanMdn(body));
      if (!text) continue;
      out.push({ id: 'code/mdn/' + meta.slug.toLowerCase(), title: meta.title, url: SOURCES.mdn.base + meta.slug, text, license: SOURCES.mdn.license, source: 'mdn', topic: sub });
    }
  }
  return out;
}

// react: root = ko.react.dev 의 src/content 폴더, include = 하위 폴더(예: ['learn','reference'])
function fromReact(root, include) {
  const out = [];
  for (const sub of include) {
    const dir = path.join(root, sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of walk(dir)) {
      if (!/\.md$/.test(f)) continue;
      const rel = path.relative(root, f).replace(/\\/g, '/').replace(/\.md$/, '').replace(/\/index$/, '');
      const { meta, body } = parseFront(fs.readFileSync(f, 'utf8'));
      if (!meta.title) continue;
      const text = cutDoc(cleanReact(body));
      if (!text) continue;
      out.push({ id: 'code/react/' + rel, title: meta.title, url: SOURCES.react.base + rel, text, license: SOURCES.react.license, source: 'react', topic: sub });
    }
  }
  return out;
}

function planHash(items, chunk) {
  return crypto.createHash('sha256').update(JSON.stringify({ chunk: chunk || 500, items: items.map((x) => [x.id, x.title, x.text]) })).digest('hex');
}

function estimate(items, chunker, o) {
  const over = (o && o.perChunkOverhead) || 1400;
  let chunks = 0, bytes = 0; const by = {};
  items.forEach((x) => {
    const ch = chunker(x); chunks += ch.length; let b = 0; ch.forEach((c) => { b += Buffer.byteLength(c.text + c.heading); }); bytes += b;
    const k = x.source + '/' + x.topic; by[k] = by[k] || { docs: 0, mb: 0 }; by[k].docs++; by[k].mb += (ch.length * over + b) / 1048576;
  });
  Object.keys(by).forEach((k) => { by[k].mb = Math.round(by[k].mb * 10) / 10; });
  return { docs: items.length, chunks, textMb: Math.round(bytes / 1048576 * 10) / 10, totalMb: Math.round((chunks * over + bytes) / 1048576), by };
}

module.exports = { CATEGORY, SOURCES, CAP, parseFront, cleanMdn, cleanReact, cutDoc, fromMdn, fromReact, planHash, estimate };
