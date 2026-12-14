// 무료 검사: 평범한 질문이 "기능 후보"로 잡히는지(후보가 잡히면 하이쿠를 한 번 더 부르고 엉뚱한 기능으로 갈 위험이 있다). 서버를 부르지 않는다.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const qs = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions-plain.json'), 'utf8'));
  const b = await chromium.launch(), p = await b.newPage();
  await p.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForTimeout(1500);
  const res = await p.evaluate((qs) => { const o = []; for (const [cat, list] of Object.entries(qs)) for (const q of list) { let c = []; try { c = TaloricRouter.candidates(q, { messages: [{ role: 'user', text: q }] }); } catch (e) { c = ['ERR ' + e]; } o.push({ cat, q, c }); } return o; }, qs);
  let hit = 0; res.forEach((x) => { if (x.c.length) { hit++; console.log('CAND', x.cat, '|', x.q, '|', x.c.join(',')); } });
  console.log('total', res.length, 'withCandidates', hit);
  await b.close(); srv.close();
})();
