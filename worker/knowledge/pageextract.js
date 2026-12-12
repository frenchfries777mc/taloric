// 주소에서 읽을 본문 줄 뽑기. supabase/functions/_shared/extract.js 와 같은 파일의 복사본이다(Workers Builds 루트가 worker/knowledge 라서 바깥 폴더를 못 불러온다). 고치려면 두 곳을 같이 고친다(test/webread.test.mjs 가 같은지 본다).
// 페이지에서 "읽을 수 있는 본문 줄"을 뽑는다. 고정 위치(selector)를 쓰지 않고, 메뉴·광고·스크립트를 걷어 낸 글자를 줄 단위로 비교한다.
// 구조화 데이터(JSON-LD, 메타 태그의 가격)와 RSS/Atom 도 읽어서, 자바스크립트로 그리는 페이지의 일부도 건질 수 있게 한다.

export const MAX_LINES = 600;
export const MAX_LINE_CHARS = 300;
export const MAX_TOTAL_CHARS = 20_000;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', middot: '·', copy: '©', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', won: '₩', yen: '¥', euro: '€', pound: '£' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 32 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return ' ';
      return String.fromCodePoint(cp);
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const squeeze = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, '').replace(/[ \t\u00a0\u3000]+/g, ' ').trim();

function capLines(lines) {
  const out = [];
  let total = 0, prev = null;
  for (let l of lines) {
    l = squeeze(l);
    if (!l || l === prev) continue;
    if (l.length > MAX_LINE_CHARS) l = l.slice(0, MAX_LINE_CHARS) + '…';
    if (out.length >= MAX_LINES || total + l.length > MAX_TOTAL_CHARS) break;
    out.push(l);
    total += l.length + 1;
    prev = l;
  }
  return out;
}

function pickTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? squeeze(decodeEntities(m[1].replace(/<[^>]+>/g, ''))).slice(0, 120) : '';
}

// ---- JSON-LD / 메타 태그의 가격과 재고 ----
function walkLd(node, out, depth) {
  if (!node || typeof node !== 'object' || depth > 6 || out.length > 20) return;
  if (Array.isArray(node)) { for (const n of node.slice(0, 50)) walkLd(n, out, depth + 1); return; }
  const types = [].concat(node['@type'] || []).map(String);
  if (types.includes('Product') && node.name) out.push('[상품] ' + String(node.name).slice(0, 150));
  if (types.includes('Offer') || types.includes('AggregateOffer') || node.price !== undefined || node.lowPrice !== undefined) {
    const price = node.price !== undefined ? node.price : node.lowPrice;
    if (price !== undefined && price !== null && typeof price !== 'object') out.push('[가격] ' + String(price) + (node.priceCurrency ? ' ' + String(node.priceCurrency) : ''));
    if (node.availability) out.push('[재고] ' + String(node.availability).replace(/^https?:\/\/schema\.org\//i, ''));
  }
  for (const k of Object.keys(node)) if (k !== '@context' && typeof node[k] === 'object') walkLd(node[k], out, depth + 1);
}

function structuredLines(html) {
  const out = [];
  const re = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(html)) && n++ < 10) {
    try { walkLd(JSON.parse(m[1].trim()), out, 0); } catch (e) { /* 깨진 JSON-LD는 건너뜀 */ }
  }
  const metaRe = /<meta[^>]+>/gi;
  while ((m = metaRe.exec(html)) && n++ < 400) {
    const tag = m[0];
    const prop = /(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag);
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(tag);
    if (!prop || !content) continue;
    const p = prop[1].toLowerCase();
    if (p === 'product:price:amount' || p === 'og:price:amount' || p === 'price') out.push('[가격] ' + decodeEntities(content[1]).slice(0, 40));
    else if (p === 'product:availability' || p === 'og:availability') out.push('[재고] ' + decodeEntities(content[1]).slice(0, 40));
  }
  return out;
}

function stripBlocks(html, tags) {
  for (const t of tags) html = html.replace(new RegExp('<' + t + '\\b[\\s\\S]*?</' + t + '\\s*>', 'gi'), ' ');
  return html;
}

function htmlToLines(html) {
  html = html.replace(/<!--[\s\S]*?-->/g, ' ');
  html = stripBlocks(html, ['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'object', 'select', 'datalist']);
  const main = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1\s*>/i.exec(html);
  let body = main ? main[2] : (/<body\b[^>]*>([\s\S]*)/i.exec(html) || [0, html])[1];
  if (!main || body.replace(/<[^>]+>/g, '').trim().length < 200) {
    body = (/<body\b[^>]*>([\s\S]*)/i.exec(html) || [0, html])[1];
    body = stripBlocks(body, ['nav', 'header', 'footer', 'aside', 'form', 'button']);
  }
  body = body
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|ul|ol|tr|table|section|h[1-6]|dd|dt|dl|blockquote|pre|figure|figcaption|article|main)\s*>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(body).split('\n').map((l) => l.replace(/^[\s|]+|[\s|]+$/g, ''));
}

// ---- RSS / Atom ----
const cdata = (s) => decodeEntities(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' '));
function feedLines(xml) {
  const items = [];
  const re = /<(item|entry)\b[\s\S]*?<\/\1\s*>/gi;
  let m;
  while ((m = re.exec(xml)) && items.length < 60) {
    const it = m[0];
    const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(it);
    let link = /<link[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(it);
    link = link ? link[1] : ((/<link[^>]*>([\s\S]*?)<\/link>/i.exec(it) || [])[1] || '');
    items.push('[새 글] ' + squeeze(cdata(t ? t[1] : '(제목 없음)')) + (link ? ' — ' + squeeze(cdata(link)).slice(0, 200) : ''));
  }
  return items;
}

// body: 받은 글자, contentType: 응답 헤더 값
// 돌려주는 값: {kind, title, lines, readable, reason?}  reason: empty | js-only
export function extractPage(body, contentType = '') {
  const text = String(body || '');
  const head = text.slice(0, 300).toLowerCase();
  if (/(rss|atom)\+xml|text\/xml|application\/xml/.test(contentType) || /<(rss|feed)\b/.test(head) || (head.includes('<?xml') && /<(rss|feed)\b/.test(text.slice(0, 2000).toLowerCase()))) {
    const lines = capLines(feedLines(text));
    const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
    return { kind: 'feed', title: t ? squeeze(cdata(t[1])).slice(0, 120) : '', lines, readable: lines.length > 0, reason: lines.length ? undefined : 'empty' };
  }
  if (/json/.test(contentType)) {
    let lines = [];
    try { lines = JSON.stringify(JSON.parse(text), null, 1).split('\n'); } catch (e) { lines = text.split('\n'); }
    lines = capLines(lines);
    return { kind: 'json', title: '', lines, readable: lines.length > 0, reason: lines.length ? undefined : 'empty' };
  }
  if (!/<\s*(html|body|head|div|p|span|table|a|h1|title)\b/i.test(text.slice(0, 5000))) {
    const lines = capLines(text.split('\n'));
    return { kind: 'text', title: '', lines, readable: lines.join('').length >= 20, reason: lines.length ? undefined : 'empty' };
  }
  const title = pickTitle(text);
  const structured = structuredLines(text);
  const bodyLines = capLines(htmlToLines(text));
  const chars = bodyLines.join('').length;
  const lines = capLines((title ? ['[제목] ' + title] : []).concat(structured, bodyLines));
  // 본문이 거의 없으면 스크립트로만 그리는 페이지이거나 빈 페이지다. 구조화 데이터라도 있으면 그걸로 감시한다.
  const readable = chars >= 80 || structured.length > 0;
  let reason;
  if (!readable) reason = /<script\b/i.test(text) || /id\s*=\s*["'](root|app|__next|__nuxt)["']/i.test(text) ? 'js-only' : 'empty';
  return { kind: 'html', title, lines, readable, reason };
}
