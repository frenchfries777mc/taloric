'use strict';
// 실행: node test/design-measure.test.js   (Playwright 크롬 필요. 화면 디자인 측정: 단추 높이 40, 누르는 자리 44 이상, 컨트롤 둥글기 종류 수. 로그인 전·후 대화 화면, 설정 창을 폰·PC 크기로 잰다)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('design-measure: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_AUTH = `(function(){var st={signedIn:true,ff:true,name:'감자',uid:'u1'},ls=[];
var client={rpc:function(){return Promise.resolve({data:[],error:null})}};
window.TaloricAuth={init:function(){},state:function(){return st},onChange:function(f){ls.push(f);setTimeout(function(){f(st)},50)},token:function(){return Promise.resolve('t')},client:function(){return Promise.resolve(client)},recheck:function(){return Promise.resolve(true)},logout:function(){return Promise.resolve()},login:function(){return Promise.resolve()},loginFF:function(){return Promise.resolve()},loginFFTab:function(){return true}};})();`;
// 화면에 보이고 가려지지 않은 눌리는 요소를 모아, 가운데를 중심으로 44×44 칸의 네 모서리를 눌러 보아 자기 자신이 받는지 본다
const COLLECT = () => {
  const sel = 'button,a[href],select,[role=button],[role=tab],summary';
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[hidden]') && !e.closest('[aria-hidden=true]'); };
  const out = [];
  document.querySelectorAll(sel).forEach((e) => {
    if (!vis(e)) return;
    const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) return;
    const ct = document.elementFromPoint(cx, cy);
    if (!(ct && (ct === e || e.contains(ct)))) return;            // 창이나 판에 가려진 것은 잴 수 없다
    let hit = true;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = cx + dx * Math.max(r.width / 2 - 2, 20), y = cy + dy * Math.max(r.height / 2 - 2, 20);
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const t = document.elementFromPoint(x, y);
      if (!(t && (t === e || e.contains(t)))) { hit = false; console.log('MISS', e.id || e.className, JSON.stringify([Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), Math.round(x), Math.round(y)]), t ? (t.tagName + '#' + t.id + '.' + t.className + ' ' + JSON.stringify(t.getBoundingClientRect())) : 'none'); }
    }
    out.push({ k: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className).trim().split(/\s+/).slice(0, 2).join('.'), h: Math.round(r.height), radius: getComputedStyle(e).borderTopLeftRadius, hit });
  });
  return out;
};
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const seen = new Set(), bad = [];
  for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    for (const mode of ['out', 'in', 'settings']) {
      if (mode === 'settings' && vp.width < 500) continue;
      const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block' });
      await ctx.route(/workers\.dev|supabase\.co/, (r) => r.abort());
      if (mode !== 'out') await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH }));
      const page = await ctx.newPage();
      await page.goto(base, { waitUntil: 'load' });
      const no = await page.$('#landingNo'); if (no) await no.click().catch(() => {});
      await page.waitForTimeout(400);
      if (mode === 'settings') { await page.click('#settingsBtn'); await page.waitForTimeout(300); }
      page.on('console', (m) => { if (/^MISS/.test(m.text())) console.log(vp.width, mode, m.text()); });
      const els = await page.evaluate(COLLECT);
      ok(els.length >= 5, mode + ' ' + vp.width + ': 잴 요소가 있다(' + els.length + ')');
      els.forEach((e) => {
        if (e.hit === false) bad.push(vp.width + '/' + mode + ' ' + e.k + ' 누르는 자리 44 미만');
        seen.add(e.radius);
        if (/^(icon-btn|btn|ni)/.test(e.k.split('.').slice(1).join('.')) || /\.(icon-btn|btn|ni)\b/.test(e.k)) { if (e.h !== 40 && e.h < 44) bad.push(vp.width + '/' + mode + ' ' + e.k + ' 높이 ' + e.h + ' (40 이어야 함)'); }
      });
      if (mode === 'in') {   // 대화 글의 바깥 가장자리와 입력창 가장자리는 같은 줄에 있다(양쪽 1px 안)
        const g = await page.evaluate(() => { const t = document.getElementById('thread'); t.hidden = false; const r = t.getBoundingClientRect(), cs = getComputedStyle(t), p = document.querySelector('.pill').getBoundingClientRect(); const o = { l: r.left + parseFloat(cs.paddingLeft) - p.left, r: p.right - (r.right - parseFloat(cs.paddingRight)) }; t.hidden = true; return o; });
        if (Math.abs(g.l) > 1 || Math.abs(g.r) > 1) bad.push(vp.width + '/in 대화 글과 입력창 가장자리가 어긋남(왼쪽 ' + g.l.toFixed(1) + ', 오른쪽 ' + g.r.toFixed(1) + ')');
      }
      if (mode === 'settings') {   // 설정의 고르기 단추도 높이 40
        (await page.evaluate(() => [...document.querySelectorAll('.seg-opt span')].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)))).forEach((h) => { if (h !== 40) bad.push('설정 고르기 단추 높이 ' + h + ' (40 이어야 함)'); });
      }
      await ctx.close();
    }
  }
  ok(bad.length === 0, '디자인 규칙 위반: ' + bad.slice(0, 8).join(' | '));
  ok(seen.size <= 4, '단추 모서리 둥글기 종류가 4가지 이하(0·8px·14px·999px): ' + [...seen].join(' '));
  await browser.close(); srv.close();
  console.log('design-measure: ' + n + ' 확인 통과');
})().catch((e) => { console.error(e); process.exit(1); });
