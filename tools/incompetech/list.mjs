// Incompetech(Kevin MacLeod) 곡 목록을 data/incompetech.json 으로 만든다. 한 번만 돌리는 도구이고, 화면(js/music.js)은 이 파일만 읽는다.
// 쓰는 법: node tools/incompetech/list.mjs [--out data/incompetech.json] [--debug debug]   (Playwright 필요. 워크플로 incompetech-list 가 돌린다)
// 방법: full_list.html 을 브라우저로 한 번 열어(robots.txt 가 허용하는 곳, 요청 한 번) 페이지가 불러오는 곡 데이터를 읽는다. 곡 파일(mp3)은 받지 않는다.
//   1) 페이지가 받은 JSON 에서 곡 배열을 찾고, 2) 없으면 화면에 그려진 표·목록 줄에서 읽는다.
// 곡 한 줄: [제목, 악기, 분위기, 초, ISRC]  (페이지의 장르는 숫자 번호뿐이라 넣지 않는다. 실제 모양은 pieces.json: title, length 00:05:07, instruments, feel, isrc). 제목이 없거나 ISRC 모양이 아닌 줄은 ISRC 를 비워 둔다(링크는 목록 페이지로 간다).
import fs from 'node:fs';

const PAGE = 'https://incompetech.com/music/royalty-free/full_list.html';
const UA = 'Taloric/1.0 (https://taloric.frenchfries777.com; one-time track list)';
const KEY = { title: /^(title|name|track|track_?name|song)$/i, inst: /^(instruments?)$/i, feel: /^(feel|mood|feels|moods|tags?|feeling)$/i, len: /^(length|duration|time|seconds|len|runtime)$/i, isrc: /^(isrc|id|code)$/i };

const str = (v) => (Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
export function seconds(v) {
  if (typeof v === 'number') return v > 0 && v < 3600 ? Math.round(v) : 0;
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
  if (m) return (m[1] ? +m[1] * 3600 : 0) + +m[2] * 60 + +m[3];
  const n = Number(v);
  return n > 0 && n < 3600 ? Math.round(n) : 0;
}
// 객체 하나 → 곡 한 줄(제목 없으면 null)
export function trackFromObject(o) {
  const pick = (re) => { const k = Object.keys(o).find((x) => re.test(x)); return k ? o[k] : ''; };
  const title = str(pick(KEY.title)); if (!title) return null;
  const isrc = str(pick(KEY.isrc)).toUpperCase();
  return [title.slice(0, 100), str(pick(KEY.inst)).slice(0, 60), str(pick(KEY.feel)).slice(0, 80), seconds(pick(KEY.len)), /^[A-Z0-9]{8,14}$/.test(isrc) ? isrc : ''];
}
// JSON 어디에 있든 「제목이 있는 객체 50개 이상」 배열을 찾는다(가장 긴 것)
export function findTracks(json) {
  let best = [];
  const walk = (v, d) => {
    if (d > 6 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      const rows = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).map(trackFromObject).filter(Boolean);
      if (rows.length >= 50 && rows.length > best.length) best = rows;
      v.slice(0, 5000).forEach((x) => walk(x, d + 1));
    } else Object.values(v).forEach((x) => walk(x, d + 1));
  };
  walk(json, 0);
  return best;
}
// 화면 줄(칸 글자들 + 링크 주소) → 곡 한 줄. 칸 순서를 모르니 모양으로 고른다(길이 m:ss, ISRC 모양, 나머지 앞에서부터 제목·장르·분위기)
export function trackFromCells(cells, href) {
  const c = cells.map(str).filter(Boolean); if (!c.length) return null;
  let sec = 0, isrc = '';
  const rest = [];
  c.forEach((x) => { if (!sec && /^\d+:\d{2}$/.test(x)) sec = seconds(x); else if (!isrc && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(x)) isrc = x; else rest.push(x); });
  const h = /isrc=([A-Za-z0-9]{8,14})/.exec(href || ''); if (!isrc && h) isrc = h[1].toUpperCase();
  if (!rest.length) return null;
  return [rest[0].slice(0, 100), (rest[1] || '').slice(0, 40), (rest[2] || '').slice(0, 80), sec, isrc];
}

async function main() {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  const out = arg('out', 'data/incompetech.json'), dbg = arg('debug', 'debug');
  const { chromium } = await import('playwright');
  fs.mkdirSync(dbg, { recursive: true });
  const browser = await chromium.launch(), page = await (await browser.newContext({ userAgent: UA })).newPage();
  const jsons = [], seen = [];
  page.on('response', async (res) => {
    try {
      const u = res.url(), ct = res.headers()['content-type'] || '';
      seen.push(res.status() + ' ' + ct.split(';')[0] + ' ' + u.slice(0, 200));
      if (/json/.test(ct) || /\.json(\?|$)/.test(u)) jsons.push({ u, body: await res.json() });
    } catch (e) { /* 읽을 수 없는 응답은 건너뛴다 */ }
  });
  await page.goto(PAGE, { waitUntil: 'networkidle', timeout: 90000 });
  await page.waitForFunction(() => !/Loading tracks/i.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  fs.writeFileSync(dbg + '/responses.txt', seen.join('\n'));
  fs.writeFileSync(dbg + '/page.txt', (await page.evaluate(() => document.body.innerText)).slice(0, 5000));
  let tracks = [], how = '';
  jsons.forEach((j, i) => fs.writeFileSync(dbg + '/source-' + i + '.json', JSON.stringify(j.body).slice(0, 400000)));
  for (const j of jsons) { const t = findTracks(j.body); if (t.length > tracks.length) { tracks = t; how = 'json ' + j.u; } }
  if (!tracks.length) {
    const rows = await page.evaluate(() => [...document.querySelectorAll('tr, li')].map((r) => ({ cells: [...r.querySelectorAll('td, th, a, span')].filter((e) => !e.querySelector('td, th, a, span')).map((e) => e.textContent), href: (r.querySelector('a[href]') || {}).href || '' })));
    tracks = rows.map((r) => trackFromCells(r.cells, r.href)).filter(Boolean); how = 'dom rows ' + rows.length;
  }
  fs.writeFileSync(dbg + '/html-head.html', (await page.content()).slice(0, 20000));
  await browser.close();
  const seenT = new Set(); tracks = tracks.filter((t) => { const k = t[0].toLowerCase() + '|' + t[4]; if (seenT.has(k)) return false; seenT.add(k); return true; });
  console.log('곡 ' + tracks.length + '개 (' + how + ')');
  if (tracks.length < 50) { console.error('곡을 충분히 읽지 못했어요. ' + dbg + '/ 를 보세요.'); process.exit(1); }
  fs.writeFileSync(out, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), source: 'incompetech.com', tracks }) + '\n');
}
if (import.meta.url === 'file://' + process.argv[1]) main().catch((e) => { console.error(e); process.exit(1); });
