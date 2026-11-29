'use strict';
// 실행: node test/actions.test.js   (앞부분은 순수 함수라 브라우저 없이 돌고, 뒷부분은 Playwright 크롬이 있어야 한다. 서버(Supabase)는 가짜로 끼운다)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const A = require('../js/actions.js');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// ---------- 규칙 표 ----------
ok(A.rule('nope.nope').approve === true && A.rule('nope.nope').undo === false, '모르는 종류는 승인 필요 + 되돌릴 수 없음으로 다룬다');
ok(A.needsApproval('watch.delete') && A.needsApproval('memory.delete') && A.needsApproval('memory.clear') && A.needsApproval('memory.update'), '지우기·덮어쓰기는 승인');
ok(A.needsApproval('watch.create') && A.needsApproval('site.subscribe'), '비용이 드는 일은 승인');
ok(A.rule('folder.write').approve === 'own', '폴더 저장은 자체 승인 카드를 쓴다');
Object.keys(A.RULES).forEach((k) => {
  const r = A.RULES[k];
  if (['delete', 'overwrite', 'cost', 'unknown'].includes(r.risk)) ok(r.approve === true, k + ': 이 위험은 승인이 있어야 한다');
  if (r.risk === 'files') ok(r.approve === 'own' || r.approve === true, k + ': 파일은 승인이 있어야 한다');
  if (r.undo) ok(r.days > 0, k + ': 되돌릴 수 있으면 보관 일수가 있다');
  ok(/^[a-z]{2,12}\.[a-z_]{2,20}$/.test(k), k + ': 서버가 받는 종류 모양');
});
// 서버 함수의 보관 일수와 화면 표가 같아야 한다(memory.* 7일, 나머지 30일)
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261129020000_taloric_actions.sql'), 'utf8');
ok(/like 'memory\.%' then 7 else 30/.test(sql), 'SQL 보관 일수 7/30');
Object.keys(A.RULES).forEach((k) => { if (A.RULES[k].undo) ok(A.RULES[k].days === (k.startsWith('memory.') ? 7 : 30), k + ': 화면 보관 일수가 서버와 같다'); });
ok(/enable row level security/.test(sql) && /using \(user_id = \(select auth\.uid\(\)\)\)/.test(sql), 'RLS: 자기 줄만 읽는다');
ok(!/grant (insert|update|delete)[^;]*to authenticated/i.test(sql), '표에 직접 쓰기 권한을 주지 않는다');

// ---------- 순수 함수 ----------
ok(A.clip({ a: 1 }).a === 1 && A.clip(undefined) === null && A.clip('x'.repeat(A.SNAP_MAX + 10)) === null, 'clip: 너무 크면 남기지 않는다');
ok(A.labelOf('  a \n b ') === 'a b' && A.labelOf('x'.repeat(300)).length === 200, 'labelOf');
ok(A.ago(Date.now() - 5000) === '방금' && A.ago(Date.now() - 3 * 3600e3) === '3시간 전', 'ago');
const now = 1e12, DAY = 86400000;
const e1 = { id: '1', t: now - 1000, exp: now + DAY }, e2 = { id: '2', t: now - 500, exp: now - 1 }, e3 = { id: '3', t: now - 100, exp: now + DAY };
ok(A.merge([e1, e2], [e3], now).map((e) => e.id).join() === '3,1', 'merge: 만료는 빼고 최근 것이 앞');
const mem = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = v; } }; })();
let list = []; for (let i = 0; i < 70; i++) list.push(A.newEntry('file.create', '파일 ' + i, null, { i }, now + i));
list = A.localSave(mem, list, now + 100);
ok(list.length === A.LOCAL_MAX, '로컬 기록은 ' + A.LOCAL_MAX + '개까지');
const back = A.localLoad(mem);
ok(back.length === A.LOCAL_MAX && back[0].label === '파일 69' && back[0].src === 'loc', '저장했다가 불러옴');
mem.setItem('taloric.v1.actions', '{broken'); ok(A.localLoad(mem).length === 0, '깨진 저장값은 빈 목록');
ok(A.newEntry('memory.delete', 'x', {}, null, now).exp === now + 7 * DAY && A.newEntry('watch.delete', 'x', {}, null, now).exp === now + 30 * DAY, 'newEntry 만료일');
ok(A.fromRow({ id: 'a', kind: 'watch.delete', label: 'L', before: { u: 1 }, after: null, created_at: '2026-11-29T00:00:00Z', expires_at: '2026-12-29T00:00:00Z', undone_at: null }).src === 'srv', 'fromRow');

// ---------- 화면 ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('actions ok (' + n + ') — 브라우저(Playwright)가 없어 화면 시험은 건너뜀'); return; }
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  const tabs = () => page.evaluate(() => Array.from(document.querySelectorAll('#settingsPanes .pane')).map((p) => p.getAttribute('data-title')));
  ok((await tabs()).includes('활동 기록'), '로그인 전에도 활동 기록 탭이 있다(파일 카드·폴더 기록용)');

  // 1) 승인이 필요한 일: 승인 창 → 취소하면 아무 일도 안 한다
  await page.evaluate(() => {
    window.__acts = 0; window.__undos = 0;
    TaloricActions.register('watch.delete', { undo: () => { window.__undos++; return Promise.resolve(); } });
    window.__go = (kind) => TaloricActions.run({ kind, label: '지웠어요: A', before: { a: 1 }, preview: { title: '지울까요?', rows: [['주소', 'https://x.test']], lines: [{ t: '-', s: '옛 글' }, { t: '+', s: '새 글' }], note: '메모' }, act: () => { window.__acts++; return Promise.resolve({ after: null }); } })
      .then((r) => { window.__res = r; return r; });
  });
  await page.evaluate(() => { window.__p = window.__go('watch.delete'); });
  await page.waitForSelector('.act-back .act-card');
  const txt = await page.textContent('.act-card');
  ok(txt.includes('지울까요?') && txt.includes('https://x.test') && txt.includes('옛 글') && txt.includes('새 글') && txt.includes('지우기') && txt.includes('되돌리기'), '승인 창이 무엇이 바뀌는지와 되돌릴 수 있는지를 보여 준다');
  ok(await page.evaluate(() => document.activeElement.textContent) === '취소', '지우기는 처음 포커스가 취소에 있다');
  ok(await page.evaluate(() => window.__acts) === 0, '승인 전에는 아무것도 안 한다');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.act-back'));
  ok((await page.evaluate(() => window.__p)).cancelled === true && await page.evaluate(() => window.__acts) === 0, 'Esc 는 취소');
  ok(await page.$('.act-toast:not([hidden])') === null, '취소하면 토스트도 없다');

  // 2) 승인 → 실행 → 토스트 → 되돌리기
  await page.evaluate(() => { window.__p = window.__go('watch.delete'); });
  await page.waitForSelector('.act-card');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForSelector('.act-toast:not([hidden])');
  ok(await page.evaluate(() => window.__acts) === 1 && (await page.textContent('.act-toast')).includes('지웠어요: A'), '승인하면 하고 토스트가 뜬다');
  await page.click('.act-toast .fp-btn');
  await page.waitForFunction(() => window.__undos === 1);
  await page.waitForFunction(() => /되돌렸어요/.test(document.querySelector('.act-toast').textContent));
  ok(true, '토스트의 되돌리기가 등록된 되돌리기를 부른다');

  // 3) 모르는 종류는 안전하게: 승인 필요
  await page.evaluate(() => { window.__p = window.__go('weird.thing'); });
  await page.waitForSelector('.act-card');
  ok((await page.textContent('.act-card')).includes('되돌릴 수 없어요'), '모르는 종류는 승인 창에 되돌릴 수 없다고 알린다');
  await page.click('.act-card .fp-btn:not(.pri)');
  ok((await page.evaluate(() => window.__p)).cancelled === true, '취소');

  // 4) 가벼운 일(승인 없음)은 바로 하고 토스트만
  await page.evaluate(() => { window.__acts = 0; window.__p = window.__go('watch.state'); });
  await page.waitForFunction(() => window.__acts === 1);
  ok(await page.$('.act-back') === null, '가벼운 일은 승인 창이 없다');

  // 5) 설정 창이 열려 있어도 Esc 는 승인 창만 닫는다
  await page.click('#settingsBtn');
  await page.evaluate(() => { window.__p = window.__go('watch.delete'); });
  await page.waitForSelector('.act-card');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.act-back'));
  ok(await page.evaluate(() => !document.getElementById('settingsModal').hidden), '승인 창을 Esc 로 닫아도 설정 창은 그대로');

  // 6) 활동 기록 탭: 로컬 기록(파일 카드)과 서버 기록
  await page.evaluate(() => localStorage.removeItem('taloric.v1.actions'));
  await page.reload();
  await page.evaluate(() => {
    window.__rows = []; window.__calls = [];
    TaloricAuth.state = () => ({ signedIn: true });
    const q = (rows) => { const o = { select: () => o, gt: () => o, order: () => o, limit: () => o, then: (res) => res({ data: rows, error: null }) }; return o; };
    TaloricAuth.client = () => Promise.resolve({
      from: () => q(window.__rows),
      rpc: (name, args) => {
        window.__calls.push([name, args]);
        if (name === 'taloric_action_log') { const id = '00000000-0000-0000-0000-00000000000' + (window.__rows.length + 1); window.__rows.unshift({ id, kind: args.p_kind, label: args.p_label, before: args.p_before, after: args.p_after, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5 * 7).toISOString(), undone_at: null }); return Promise.resolve({ data: id, error: null }); }
        if (name === 'taloric_action_undone') { window.__rows.forEach((r) => { if (r.id === args.p_id) r.undone_at = new Date().toISOString(); }); return Promise.resolve({ error: null }); }
        if (name === 'taloric_action_clear') { window.__rows.length = 0; return Promise.resolve({ data: 1, error: null }); }
        return Promise.resolve({ error: null });
      }
    });
    TaloricActions.register('file.create', { undo: () => { window.__fileUndo = 1; return Promise.resolve(); } });
    TaloricActions.register('memory.delete', { undo: () => { window.__memUndo = 1; return Promise.resolve(); } });
  });
  await page.evaluate(() => TaloricActions.record({ kind: 'file.create', label: '파일 카드를 만들었어요: a.md', after: { conv: 'c', ts: 1, name: 'a.md' } }));
  await page.evaluate(() => TaloricActions.record({ kind: 'memory.delete', label: '기억을 지웠어요: 파이썬', before: { text: '파이썬' } }));
  ok(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'taloric_action_log').length) === 1, '서버에는 서버 종류만 보낸다(파일 카드는 이 브라우저에만)');
  ok(await page.evaluate(() => (JSON.parse(localStorage.getItem('taloric.v1.actions')) || []).length) === 1, '파일 카드는 이 브라우저에 남는다');
  await page.click('#settingsBtn');
  await page.click('#tab-g-memory');
  await page.waitForFunction(() => document.querySelectorAll('.pane[data-title="활동 기록"] .act-item').length === 2);
  ok(true, '활동 기록 탭에 두 줄이 보인다');
  const first = await page.textContent('.pane[data-title="활동 기록"] .act-item');
  ok(first.includes('기억을 지웠어요') && first.includes('7일'), '기억은 7일 보관이라고 보여 준다');
  await page.click('.pane[data-title="활동 기록"] .act-item >> nth=0 >> button');
  await page.waitForFunction(() => window.__memUndo === 1);
  await page.waitForFunction(() => /되돌렸어요/.test(document.querySelector('.pane[data-title="활동 기록"] .act-item').textContent));
  ok(await page.evaluate(() => window.__calls.some((c) => c[0] === 'taloric_action_undone')), '되돌린 뒤 서버에 "되돌림"을 표시');
  ok(await page.$('.pane[data-title="활동 기록"] .act-item >> nth=0 >> button') === null, '되돌린 줄에는 단추가 없다');
  await page.click('.pane[data-title="활동 기록"] .act-item >> nth=1 >> button');
  await page.waitForFunction(() => window.__fileUndo === 1);
  ok(true, '로컬 기록도 되돌려진다');

  // 7) 기록 모두 지우기도 승인을 거친다
  await page.click('.pane[data-title="활동 기록"] .row .btn.danger');
  await page.waitForSelector('.act-card');
  ok((await page.textContent('.act-card')).includes('모두 지울까요'), '기록 지우기도 승인 창');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForFunction(() => window.__rows.length === 0 && document.querySelectorAll('.pane[data-title="활동 기록"] .act-item').length === 0);
  ok(await page.evaluate(() => (JSON.parse(localStorage.getItem('taloric.v1.actions')) || []).length) === 0, '서버와 이 브라우저 기록이 모두 지워진다');

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('actions ok (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
