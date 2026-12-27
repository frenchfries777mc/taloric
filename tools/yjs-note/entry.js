// Notepia 메모(Yjs 문서)를 글로 바꾼다. Taloric Worker 가 Notepia 연결에서 메모를 읽을 때 쓴다.
import * as Y from 'yjs';
const un64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const one = (s) => String(s == null ? '' : s);
function textOf(t) { let s = ''; for (const d of t.toDelta()) if (typeof d.insert === 'string') s += d.insert; else if (d.insert && d.insert.attrs) s += '[' + one(d.insert.attrs.id || '') + ']'; return s; }
// 문서 한 줄씩. 표는 칸을 | 로 잇고, 사진·파일은 이름만 남긴다
function walk(node, out, ctx) {
  if (node instanceof Y.XmlText) { out.push({ inline: textOf(node) }); return; }
  if (!(node instanceof Y.XmlElement)) return;
  const n = node.nodeName, a = node.getAttributes(), kids = node.toArray();
  const inl = () => { const o = []; kids.forEach((k) => walk(k, o, ctx)); return o.map((x) => x.inline != null ? x.inline : x.line != null ? x.line : '').join(''); };
  if (n === 'photo') { out.push({ line: '[사진' + (a.name ? ': ' + one(a.name) : '') + ']' }); return; }
  if (n === 'attachment') { out.push({ line: '[파일' + (a.name ? ': ' + one(a.name) : '') + ']' }); return; }
  if (n === 'inlineMath' || n === 'blockMath') { out.push(n === 'inlineMath' ? { inline: '$' + one(a.latex) + '$' } : { line: '$$' + one(a.latex) + '$$' }); return; }
  if (n === 'noteLink') { out.push({ inline: '[[메모]]' }); return; }
  if (n === 'hardBreak') { out.push({ inline: '\n' }); return; }
  if (n === 'tableRow') { out.push({ line: kids.map((c) => { const o = []; walk(c, o, ctx); return o.map((x) => x.inline != null ? x.inline : x.line).join(' ').replace(/\s+/g, ' ').trim(); }).join(' | ') }); return; }
  if (n === 'table' || n === 'bulletList' || n === 'orderedList' || n === 'taskList' || n === 'blockquote' || n === 'listItem' || n === 'taskItem' || n === 'tableCell' || n === 'tableHeader') {
    let i = 0;
    for (const k of kids) {
      const o = []; walk(k, o, ctx); const text = o.map((x) => x.inline != null ? x.inline : x.line).filter((x) => x !== '').join('\n');
      if (n === 'bulletList') out.push({ line: '• ' + text });
      else if (n === 'orderedList') out.push({ line: (++i) + '. ' + text });
      else if (n === 'taskList') out.push({ line: (k.getAttribute('checked') ? '☑ ' : '☐ ') + text });
      else if (n === 'blockquote') out.push({ line: '> ' + text });
      else out.push({ line: text });
    }
    return;
  }
  const t = inl();
  if (n === 'heading') out.push({ line: '#'.repeat(Math.min(6, Math.max(1, Number(a.level) || 1))) + ' ' + t });
  else if (n === 'codeBlock') out.push({ line: '```\n' + t + '\n```' });
  else if (n === 'horizontalRule') out.push({ line: '---' });
  else out.push({ line: t });
}
export function noteText(snapshot, updates, max) {
  const doc = new Y.Doc();
  try {
    Y.transact(doc, () => { if (snapshot) Y.applyUpdate(doc, un64(snapshot)); for (const u of updates || []) Y.applyUpdate(doc, un64(u)); });
    const out = []; doc.getXmlFragment('default').toArray().forEach((k) => walk(k, out, {}));
    const s = out.map((x) => x.line != null ? x.line : x.inline).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return max && s.length > max ? s.slice(0, max) : s;
  } finally { doc.destroy(); }
}
export { Y };
