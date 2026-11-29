'use strict';
// 실행: node test/schedule.test.js   (Playwright 크롬이 있어야 한다. 서버는 가짜.) 프롬프트 예약 화면: 순수 함수, 탭, 만들기·해 보기·쉬기·기록·알림·지우기, 로그인 잠금.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const P = require('../js/schedule.js');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// ---------------- 순수 함수 ----------------
ok(P.hourText(0) === '오전 12시' && P.hourText(9) === '오전 9시' && P.hourText(12) === '오후 12시' && P.hourText(21) === '오후 9시', '시각 글자');
ok(P.whenText({ kind: 'daily', at_hour: 8 }) === '매일 오전 8시' && P.whenText({ kind: 'weekdays', at_hour: 21 }) === '평일 오후 9시' && P.whenText({ kind: 'weekly', dow: 1, at_hour: 9 }) === '매주 월요일 오전 9시', '언제 글자');
ok(/한 번$/.test(P.whenText({ kind: 'once', once_at: '2027-12-24T00:00:00Z' })), '한 번만 글자');
ok(P.nextText({ enabled: false, paused_reason: 'failed' }).includes('3번 연속') && P.nextText({ enabled: false, paused_reason: 'user' }) === '쉬는 중이에요' && P.nextText({ enabled: false, paused_reason: 'done' }) === '끝났어요', '쉬는 이유');
ok(P.runText({ status: 'failed', error: '페이지가 안 열려요' }) === '실패: 페이지가 안 열려요' && P.runText({ status: 'same' }) === '전과 같음' && P.runText({ status: 'skipped' }) === '건너뜀', '실행 기록 글자');
ok(P.errText(new Error('taloric_sched_limit')).includes('3개') && P.errText(new Error('taloric_once_past')).includes('앞으로') && P.errText(new Error('x')).includes('지금은'), '오류 글자');
const base = { name: ' 아침 ', prompt: ' 소식 알려줘 ', kind: 'daily', at_hour: '9', urls: ['', 'https://a.test/x'], use_wiki: true, skill_ref: 'b:sum', avatar: null, color: '#b5e61d', tz: 'Asia/Seoul' };
let v = P.validate(base);
ok(v.value && v.value.name === '아침' && v.value.at_hour === 9 && v.value.urls.length === 1 && v.value.skill_ref === 'b:sum' && v.value.dow === null && v.value.once_at === null, '검사: 매일');
ok(P.validate(Object.assign({}, base, { name: '' })).error && P.validate(Object.assign({}, base, { prompt: 'a'.repeat(1001) })).error, '이름·프롬프트 한도');
ok(P.validate(Object.assign({}, base, { urls: ['javascript:alert(1)'] })).error && P.validate(Object.assign({}, base, { urls: ['https://a.test', 'https://b.test', 'https://c.test'] })).error, '주소는 http(s) 2개까지');
ok(P.validate(Object.assign({}, base, { skill_ref: 'x y;drop' })).value.skill_ref === null, '이상한 스킬 번호는 버린다');
ok(P.validate(Object.assign({}, base, { at_hour: '24' })).error && P.validate(Object.assign({}, base, { kind: 'weekly', dow: '7' })).error && P.validate(Object.assign({}, base, { kind: 'monthly' })).error, '시각·요일·반복 범위');
v = P.validate(Object.assign({}, base, { kind: 'weekly', dow: '3' }));
ok(v.value.dow === 3, '매주 요일');
const now = Date.parse('2027-01-01T00:00:00Z');
ok(P.validate(Object.assign({}, base, { kind: 'once', once_at: '2026-12-31T10:00:00Z', now })).error, '지난 시각은 거절');
v = P.validate(Object.assign({}, base, { kind: 'once', once_at: '2027-01-02T10:37:00Z', now }));
ok(v.value && new Date(v.value.once_at).getMinutes() === 0 && v.value.at_hour === null, '한 번만: 정각으로');
const a = P.toArgs('id1', v.value);
ok(a.p_id === 'id1' && a.p_kind === 'once' && a.p_hour === null && a.p_wiki === true && Array.isArray(a.p_urls) && a.p_tz === 'Asia/Seoul', '서버 인자');
ok(P.toArgs(null, v.value).p_id === null, '새로 만들 때는 번호 없음');

// ---------------- 화면 ----------------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('schedule ok (' + n + ', 화면 시험은 Playwright 가 있을 때만)'); return; }
  await new Promise((r) => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);

  // 로그인 전: 자물쇠 메뉴, 누르면 로그인 창
  ok(await page.evaluate(() => { const b = document.getElementById('watchBtn'); return !b.hidden && b.classList.contains('locked') && /감시와 예약/.test(b.textContent); }), '로그인 전에는 자물쇠 메뉴');
  await page.click('#watchBtn');
  await page.waitForSelector('.lg-back');
  ok(await page.locator('#watchPanel').isHidden(), '로그인 전에는 화면이 안 열리고 로그인 창이 열린다');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.lg-back', { state: 'detached' });

  // 가짜 서버
  await page.evaluate(() => {
    window.__calls = []; window.__sched = []; window.__fetch = [];
    window.__runs = [{ id: '11111111-1111-4111-8111-111111111111', status: 'ok', slot: new Date(Date.now() - 3600e3).toISOString(), result: '어제 소식 세 줄입니다.', sources: [{ k: 'page', t: 'shop', u: 'https://shop.test/a' }, { k: 'wiki', t: '위키 글', u: 'javascript:alert(1)' }], error: null },
      { id: '22222222-2222-4222-8222-222222222222', status: 'failed', slot: new Date(Date.now() - 86400e3).toISOString(), result: null, sources: [], error: '페이지가 안 열려요' }];
    window.__notifs = [{ id: 'n1', kind: 'schedule', title: '아침 소식', body: '어제 소식', url: null, created_at: new Date().toISOString(), read_at: null, run_id: '11111111-1111-4111-8111-111111111111' }];
    const q = (rows, single) => { const o = { select: () => o, order: () => o, limit: () => o, eq: () => o, gt: () => o, is: () => o, in: () => o, maybeSingle: () => Promise.resolve({ data: single || null, error: null }), then: (res) => res({ data: typeof rows === 'function' ? rows() : rows, error: null }) }; return o; };
    TaloricAuth.state = () => ({ signedIn: true });
    TaloricAuth.token = () => Promise.resolve('tok123');
    TaloricAuth.client = () => Promise.resolve({
      from: (t) => (t === 'taloric_schedules' ? q(() => window.__sched) : t === 'taloric_sched_runs' ? q(() => window.__runs) : t === 'taloric_notifications' ? q(() => window.__notifs) : t === 'taloric_settings' ? q([], { proactive: false }) : q([])),
      rpc: (name, args) => {
        window.__calls.push([name, args]);
        if (name === 'taloric_sched_save') {
          const row = { id: args.p_id || 'sc' + (window.__sched.length + 1), name: args.p_name, prompt: args.p_prompt, kind: args.p_kind, at_hour: args.p_hour, dow: args.p_dow, once_at: args.p_once, tz: args.p_tz, urls: args.p_urls, use_wiki: args.p_wiki, skill_ref: args.p_skill, avatar: args.p_avatar, color: args.p_color, enabled: true, paused_reason: null, next_run_at: new Date(Date.now() + 7200e3).toISOString(), last_run_at: null, fail_streak: 0, created_at: new Date().toISOString() };
          const i = window.__sched.findIndex((s) => s.id === row.id); if (i >= 0) window.__sched[i] = Object.assign(window.__sched[i], row); else window.__sched.unshift(row);
          return Promise.resolve({ data: row.id, error: null });
        }
        if (name === 'taloric_sched_delete') { window.__sched = window.__sched.filter((s) => s.id !== args.p_id); return Promise.resolve({ error: null }); }
        if (name === 'taloric_sched_set_state') { const s = window.__sched.find((x) => x.id === args.p_id); if (s && args.p_action === 'pause') { s.enabled = false; s.paused_reason = 'user'; } if (s && args.p_action === 'resume') { s.enabled = true; s.paused_reason = null; } return Promise.resolve({ error: null }); }
        if (name === 'taloric_action_log') return Promise.resolve({ data: '00000000-0000-0000-0000-000000000001', error: null });
        return Promise.resolve({ error: null });
      }
    });
    window.fetch = (u, o) => { window.__fetch.push([String(u), o]); return Promise.resolve({ json: () => Promise.resolve({ ok: true, text: '미리 해 본 결과', sources: [{ k: 'page', t: 'shop.test', u: 'https://shop.test/a' }] }) }); };
  });
  await page.addScriptTag({ url: url + 'js/watch.js?again=1' });
  await page.evaluate(() => TaloricLocked.sync());   // 로그인 알림 대신 잠금을 다시 맞춘다(js/locked.js)
  await page.waitForFunction(() => !document.getElementById('watchBtn').classList.contains('locked') && !document.getElementById('watchBtn').hidden);
  ok(true, '로그인 뒤에는 잠금이 풀린다');
  await page.click('#watchBtn');
  ok(await page.locator('#wForm').isVisible() && await page.locator('#wSched').isHidden() && await page.locator('#wNotifs').isHidden(), '처음에는 감시 탭: 새 감시와 내 감시만 보인다');
  await page.click('#wTabSched');
  ok(await page.locator('#wSched').isVisible() && await page.locator('#wForm').isHidden(), '예약 탭');
  await page.waitForFunction(() => document.getElementById('wSchedCount').textContent === '0 / 3');
  ok(/아직 만든 예약이 없어요/.test(await page.textContent('#wSchedList')), '빈 목록');

  // 만들기
  await page.click('#wSchedNew');
  await page.waitForSelector('.sc-dlg');
  ok(await page.locator('.sc-dlg .sk-prow').count() === 1 && await page.locator('.sc-dlg .sk-prow button:has-text("파일 올리기")').count() === 1 && await page.locator('.sc-dlg .sk-prow button:has-text("내 폴더에서 고르기")').count() === 1, '스킬과 같은 프로필 사진 고르기 줄');
  ok(await page.locator('.sc-dlg input[type=file][accept="image/png,image/jpeg,image/webp"]').count() === 1, 'png·jpeg·webp 파일만');
  await page.fill('#scName', '아침 소식');
  await page.fill('#scPrompt', '어제 바뀐 게임 소식을 세 줄로 알려줘');
  await page.selectOption('.sc-when select[aria-label=반복]', 'weekly');
  ok(await page.locator('.sc-when select[aria-label=요일]').isVisible() && await page.locator('.sc-when input[type=datetime-local]').isHidden(), '매주면 요일 칸이 나온다');
  await page.selectOption('.sc-when select[aria-label=요일]', '1');
  await page.fill('.sc-dlg input[type=url] >> nth=0', 'https://shop.test/a');
  // 해 보기
  await page.click('.sc-dlg button:has-text("지금 한 번 해 보기")');
  await page.waitForFunction(() => document.querySelector('.sc-prev') && document.querySelector('.sc-prev').textContent.includes('미리 해 본 결과'));
  const f = await page.evaluate(() => window.__fetch[0]);
  const body = JSON.parse(f[1].body);
  ok(/\/functions\/v1\/taloric-watch$/.test(f[0]) && f[1].headers.authorization === 'Bearer tok123' && body.preview.prompt.includes('게임 소식') && body.preview.urls[0] === 'https://shop.test/a', '해 보기는 로그인 표와 함께 함수를 부른다');
  ok((await page.textContent('.sc-prev')).includes('읽은 곳: shop.test'), '읽은 곳 표시');
  ok(!(await page.evaluate(() => window.__calls.some((c) => c[0] === 'taloric_sched_save'))), '해 보기는 저장하지 않는다');
  // 프로필 사진 올리기 (스킬과 같은 길: 96x96으로 줄여 data 주소로)
  await page.setInputFiles('.sc-dlg input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
  await page.waitForSelector('.sc-dlg .sk-prow img');
  ok(await page.locator('.sc-dlg .sk-prow button:has-text("글자+색으로")').isVisible(), '사진을 올리면 「글자+색으로」가 나온다');
  // 잘못된 값
  await page.fill('#scName', '');
  await page.click('.sc-dlg button:has-text("만들기")');
  ok((await page.textContent('.sc-dlg .pj-sub.bad')).includes('이름'), '이름이 비면 안내');
  await page.fill('#scName', '아침 소식');
  await page.click('.sc-dlg button:has-text("만들기")');
  await page.waitForSelector('.act-card');
  const card = await page.textContent('.act-card');
  ok(card.includes('아침 소식') && card.includes('매주 월요일 오전 9시') && card.includes('1 / 3'), '만들기 전에 이름·언제·개수를 먼저 보여 준다');
  ok(!(await page.evaluate(() => window.__calls.some((c) => c[0] === 'taloric_sched_save'))), '승인 전에는 만들지 않는다');
  await page.click('.act-card .fp-btn:not(.pri)');
  ok(await page.locator('.sc-dlg').isVisible(), '취소하면 창이 그대로 돌아온다');
  await page.click('.sc-dlg button:has-text("만들기")');
  await page.waitForSelector('.act-card');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForSelector('.sc-dlg', { state: 'detached' });
  const save = await page.evaluate(() => window.__calls.find((c) => c[0] === 'taloric_sched_save')[1]);
  ok(/^data:image\/(png|jpeg|webp);base64,/.test(save.p_avatar) && save.p_avatar.length < 14000, '사진은 작은 data 주소로 저장된다');
  ok(save.p_id === null && save.p_kind === 'weekly' && save.p_hour === 9 && save.p_dow === 1 && save.p_once === null && save.p_urls.length === 1 && typeof save.p_tz === 'string' && save.p_tz.length > 2, '서버로 간 값');
  await page.waitForFunction(() => document.querySelector('#wSchedList .sc-item'));
  const item = await page.textContent('#wSchedList .sc-item');
  ok(item.includes('아침 소식') && item.includes('매주 월요일 오전 9시') && item.includes('다음 ') && await page.textContent('#wSchedCount') === '1 / 3', '목록에 나온다');
  ok(await page.locator('#wSchedList .sc-item .sk-av img').count() === 1, '목록에 프로필 사진이 보인다');

  // 쉬기 / 다시 켜기: 가벼운 일이라 바로 하고, 되돌리기가 뜬다
  await page.click('#wSchedList .wp-btn:has-text("쉬기")');
  await page.waitForFunction(() => document.querySelector('#wSchedList .sc-item.off'));
  ok((await page.textContent('#wSchedList .sc-item')).includes('쉬는 중이에요') && !(await page.locator('.act-card').count()), '쉬기: 승인 없이 바로');
  await page.click('#wSchedList .wp-btn:has-text("다시 켜기")');
  await page.waitForFunction(() => !document.querySelector('#wSchedList .sc-item.off'));
  await page.click('#wSchedList .wp-btn:has-text("지금 실행")');
  ok(await page.evaluate(() => window.__calls.some((c) => c[0] === 'taloric_sched_set_state' && c[1].p_action === 'run_now')), '지금 실행');

  // 고치기
  await page.click('#wSchedList .wp-btn:has-text("고치기")');
  await page.waitForSelector('.sc-dlg');
  ok(await page.inputValue('#scName') === '아침 소식' && await page.inputValue('.sc-when select[aria-label=반복]') === 'weekly', '고치기는 지금 값으로 연다');
  await page.fill('#scName', '아침 소식 2');
  await page.click('.sc-dlg button:has-text("저장")');
  await page.waitForSelector('.sc-dlg', { state: 'detached' });
  const upd = await page.evaluate(() => window.__calls.filter((c) => c[0] === 'taloric_sched_save').pop()[1]);
  ok(upd.p_id === 'sc1' && upd.p_name === '아침 소식 2' && !(await page.locator('.act-card').count()), '고치기는 같은 번호로 저장, 승인 없음');

  // 기록 → 대화로 열기
  await page.click('#wSchedList .wp-btn:has-text("기록")');
  await page.waitForSelector('#wSchedList .sc-run');
  const rt = await page.textContent('#wSchedList .sc-runs');
  ok(rt.includes('결과') && rt.includes('어제 소식 세 줄') && rt.includes('실패: 페이지가 안 열려요'), '기록: 결과와 실패 이유');
  await page.click('#wSchedList .sc-run .wp-btn:has-text("대화로 열기")');
  await page.waitForFunction(() => document.getElementById('watchPanel').hidden);
  await page.waitForSelector('.msg.bot');
  ok((await page.textContent('.msg.bot .bubble')).includes('어제 소식 세 줄'), '결과가 대화의 첫 답변으로 열린다');
  ok(await page.evaluate(() => [...document.querySelectorAll('#history .conv')].some((c) => c.textContent.includes('⏰ 아침 소식 2'))), '대화 제목은 ⏰ 예약 이름');
  ok(await page.evaluate(() => !document.querySelector('.msg.bot a[href^="javascript"]')), '위험한 주소는 근거 칩에 안 들어간다');

  // 알림함의 예약 결과
  await page.click('#watchBtn');
  await page.click('#wTabInbox');
  await page.waitForSelector('#wNotifs .wp-kind');
  ok((await page.textContent('#wNotifs')).includes('⏰ 예약 결과') && (await page.textContent('#wNotifs')).includes('아침 소식'), '알림함에 예약 결과');
  await page.click('#wNotifs .wp-btn:has-text("대화로 열기")');
  await page.waitForFunction(() => document.getElementById('watchPanel').hidden);
  ok(await page.evaluate(() => window.__calls.some((c) => c[0] === 'taloric_mark_read' && c[1].p_ids && c[1].p_ids[0] === 'n1')), '열면 그 알림만 읽음으로');
  const convs = await page.evaluate(() => [...document.querySelectorAll('#history .conv')].filter((c) => c.textContent.includes('⏰')).length);
  ok(convs === 1, '같은 실행 번호의 대화는 하나만: ' + convs);

  // 지우기: 먼저 보여 주고 승인, 취소하면 그대로
  await page.click('#watchBtn');
  await page.click('#wTabSched');
  await page.waitForSelector('#wSchedList .sc-item');
  await page.click('#wSchedList .wp-btn.danger');
  await page.waitForSelector('.act-card');
  ok((await page.textContent('.act-card')).includes('아침 소식 2') && (await page.textContent('.act-card')).includes('기록과 받은 알림도 함께 사라져요'), '지우기: 잃는 것을 먼저 보여 준다');
  await page.click('.act-card .fp-btn:not(.pri)');
  ok(await page.locator('#wSchedList .sc-item').count() === 1 && !(await page.evaluate(() => window.__calls.some((c) => c[0] === 'taloric_sched_delete'))), '취소하면 그대로');
  await page.click('#wSchedList .wp-btn.danger');
  await page.waitForSelector('.act-card');
  await page.click('.act-card .fp-btn.pri');
  await page.waitForFunction(() => !document.querySelector('#wSchedList .sc-item'));
  const log = await page.evaluate(() => window.__calls.find((c) => c[0] === 'taloric_action_log'));
  ok(!log, '예약 활동은 이 브라우저에만 남긴다(서버 활동 기록 표를 건드리지 않음)');

  // 한도
  await page.evaluate(() => { window.__sched = [1, 2, 3].map((i) => ({ id: 'x' + i, name: '예약' + i, prompt: 'p', kind: 'daily', at_hour: 8, dow: null, once_at: null, tz: 'Asia/Seoul', urls: [], use_wiki: false, skill_ref: null, avatar: null, color: '#b5e61d', enabled: true, paused_reason: null, next_run_at: new Date(Date.now() + 3600e3).toISOString(), last_run_at: null, fail_streak: 0, created_at: new Date().toISOString() })); });
  await page.click('#wTabWatch'); await page.click('#wTabSched');
  await page.waitForFunction(() => document.getElementById('wSchedCount').textContent === '3 / 3');
  await page.click('#wSchedNew');
  ok((await page.textContent('#wSchedMsg')).includes('3개까지') && await page.locator('.sc-dlg').count() === 0, '3개가 차면 새 예약은 막힌다');
  // 쉬는 중으로 끝난 예약은 이유가 보인다
  await page.evaluate(() => { window.__sched[0].enabled = false; window.__sched[0].paused_reason = 'failed'; });
  await page.click('#wTabWatch'); await page.click('#wTabSched');
  await page.waitForFunction(() => document.querySelector('#wSchedList').textContent.includes('3번 연속 실패'));
  ok(true, '자동으로 쉰 이유');
  await page.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + '/schedule-list.png' : '/tmp/schedule-list.png' });

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join('|'));
  await browser.close(); srv.close();
  console.log('schedule ok (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
