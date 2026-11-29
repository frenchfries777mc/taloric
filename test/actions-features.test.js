'use strict';
// 실행: node test/actions-features.test.js   (Playwright 크롬이 있어야 한다. 서버는 가짜.) 감시·기억이 공통 규칙(먼저 보여 주고 승인, 한 뒤 되돌리기)을 지키는지 본다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  const { chromium } = require('playwright');
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);

  // ---- 감시 ----
  await page.evaluate(() => {
    window.__calls = []; window.__watches = [{ id: 'w1', url: 'https://shop.test/item', intent: '가격이 1만원 아래로 내려가면', status: 'active', created_at: new Date().toISOString() }];
    const q = (rows, single) => { const o = { select: () => o, order: () => o, limit: () => o, gt: () => o, is: () => o, in: () => o, maybeSingle: () => Promise.resolve({ data: single || null, error: null }), then: (res) => res({ data: rows, error: null }) }; return o; };
    TaloricAuth.state = () => ({ signedIn: true });
    TaloricAuth.client = () => Promise.resolve({
      from: (t) => (t === 'taloric_watches' ? q(window.__watches) : t === 'taloric_settings' ? q([], { proactive: false }) : q([])),
      rpc: (name, args) => {
        window.__calls.push([name, args]);
        if (name === 'taloric_delete_watch') window.__watches = window.__watches.filter((w) => w.id !== args.p_id);
        if (name === 'taloric_create_watch') { window.__watches.push({ id: 'w' + (window.__watches.length + 5), url: args.p_url, intent: args.p_intent, status: 'active', created_at: new Date().toISOString() }); return Promise.resolve({ data: 'wnew', error: null }); }
        if (name === 'taloric_action_log') return Promise.resolve({ data: '00000000-0000-0000-0000-000000000001', error: null });
        return Promise.resolve({ error: null });
      }
    });
  });
  await page.addScriptTag({ url: url + 'js/watch.js?again=1' });
  await page.evaluate(() => TaloricLocked.sync());
  await page.waitForFunction(() => (!document.getElementById('watchBtn').hidden && !document.getElementById('watchBtn').classList.contains('locked')));
  await page.click('#watchBtn');
  await page.waitForSelector('#wList .wp-btn');
  const names = () => page.evaluate(() => window.__calls.map((c) => c[0]));

  await page.click('#wList .wp-btn:has-text("삭제")');
  await page.waitForSelector('.act-card');
  const t = await page.textContent('.act-card');
  ok(t.includes('shop.test') && t.includes('가격이 1만원') && t.includes('알림도 함께 사라져요'), '감시 지우기: 먼저 주소·조건·잃는 것을 보여 준다');
  ok(!(await names()).includes('taloric_delete_watch'), '승인 전에는 지우지 않는다');
  await page.click('.act-card .fp-btn:not(.pri)');
  ok(!(await names()).includes('taloric_delete_watch') && await page.$eval('#wList', (e) => e.textContent.includes('shop.test')), '취소하면 그대로');

  await page.click('#wList .wp-btn:has-text("삭제")');
  await page.waitForSelector('.act-card');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForSelector('.act-toast:not([hidden])');
  ok((await names()).includes('taloric_delete_watch'), '승인하면 지움');
  const logCall = await page.evaluate(() => window.__calls.find((c) => c[0] === 'taloric_action_log'));
  ok(logCall && logCall[1].p_kind === 'watch.delete' && logCall[1].p_before.url === 'https://shop.test/item' && logCall[1].p_before.intent.includes('1만원'), '지운 감시의 주소와 조건이 활동 기록에 남는다');
  await page.click('.act-toast .fp-btn');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'taloric_create_watch'));
  ok(JSON.stringify(await page.evaluate(() => window.__calls.find((c) => c[0] === 'taloric_create_watch')[1])) === JSON.stringify({ p_url: 'https://shop.test/item', p_intent: '가격이 1만원 아래로 내려가면' }), '되돌리기는 같은 주소와 조건으로 새로 만든다');
  await page.waitForFunction(() => document.getElementById('wList').textContent.includes('shop.test'));
  ok(true, '되돌리면 목록에 다시 보인다');

  // 감시 만들기는 비용이 드는 일이라 승인
  await page.fill('#wUrl', 'https://other.test/page');
  await page.fill('#wIntent', '재고가 생기면');
  await page.evaluate(() => { window.__calls.length = 0; });
  await page.click('#wSubmit');
  await page.waitForSelector('.act-card');
  ok((await page.textContent('.act-card')).includes('비용') && !(await names()).includes('taloric_create_watch'), '감시 만들기: 승인 전에는 만들지 않고 비용을 알린다');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'taloric_create_watch'));
  ok(true, '승인하면 만든다');

  // ---- 기억 ----
  await page.evaluate(() => {
    const st = { enabled: true, items: [{ id: 'm1', text: '파이썬을 배우는 중', kind: 'goal', pinned: false }, { id: 'm2', text: '고양이를 키워요', kind: 'fact', pinned: true }], max: 60, pins: 3, loaded: true };
    window.__mem = []; const M = TaloricMemory;
    M.available = () => true; M.signedIn = () => true; M.state = () => st; M.load = () => Promise.resolve(st);
    M.remove = (id) => { window.__mem.push(['remove', id]); st.items = st.items.filter((x) => x.id !== id); return Promise.resolve(); };
    M.removeAll = () => { window.__mem.push(['removeAll']); st.items = []; return Promise.resolve(); };
    M.update = (id, p) => { window.__mem.push(['update', id, p]); st.items = st.items.map((x) => (x.id === id ? Object.assign({}, x, p) : x)); return Promise.resolve(st.items.find((x) => x.id === id)); };
    M.add = (text, kind, pinned) => { window.__mem.push(['add', text, kind, pinned]); const it = { id: 'n' + st.items.length, text, kind: kind || 'fact', pinned: !!pinned }; st.items.unshift(it); return Promise.resolve(it); };
    document.getElementById('memBtn').click();
  });
  await page.waitForSelector('#memPanel .mem-row');
  await page.click('#memPanel .mem-row >> nth=0 >> button:has-text("지우기")');
  await page.waitForSelector('.act-card');
  const mt = await page.textContent('.act-card');
  ok(mt.includes('파이썬을 배우는 중') && mt.includes('7일'), '기억 지우기: 지워질 글과 보관 기간을 먼저 보여 준다');
  ok((await page.evaluate(() => window.__mem.length)) === 0, '승인 전에는 안 지움');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForSelector('.act-toast:not([hidden])');
  ok((await page.evaluate(() => window.__mem[0])).join() === 'remove,m1', '승인하면 지움');
  await page.click('.act-toast .fp-btn');
  await page.waitForFunction(() => window.__mem.some((m) => m[0] === 'add'));
  ok((await page.evaluate(() => window.__mem.find((m) => m[0] === 'add'))).slice(1).join() === '파이썬을 배우는 중,goal,false', '되돌리기는 같은 글·종류·고정으로 다시 추가');

  // 고치기: 전/후 미리보기
  await page.waitForSelector('#memPanel .mem-row');
  await page.click('#memPanel .mem-row >> nth=0 >> button:has-text("고치기")');
  await page.fill('#memPanel .mem-input >> nth=0', '파이썬과 자바를 배우는 중');
  await page.click('#memPanel .mem-row >> nth=0 >> button:has-text("저장")');
  await page.waitForSelector('.act-card .dl.del');
  ok((await page.textContent('.act-card .dl.add')).includes('자바') && (await page.textContent('.act-card .dl.del')).includes('파이썬을 배우는 중'), '기억 고치기: 전/후를 보여 준다');
  await page.click('.act-card .fp-btn:not(.pri)');
  ok(!(await page.evaluate(() => window.__mem.some((m) => m[0] === 'update'))), '취소하면 안 고침');

  // 전체 지우기: 한 번 더 누르는 방식 대신 같은 승인 창
  await page.evaluate(() => { window.__mem.length = 0; });
  await page.click('#memPanel .fp-btn:has-text("전체 지우기")');
  await page.waitForSelector('.act-card');
  ok((await page.textContent('.act-card')).includes('모두 지울까요'), '전체 지우기도 같은 승인 창');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForFunction(() => window.__mem.some((m) => m[0] === 'removeAll'));
  await page.waitForSelector('.act-toast:not([hidden])');
  await page.click('.act-toast .fp-btn');
  await page.waitForFunction(() => window.__mem.filter((m) => m[0] === 'add').length === 2);
  ok(true, '전체 지우기를 되돌리면 모두 다시 추가');

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('actions-features ok (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
