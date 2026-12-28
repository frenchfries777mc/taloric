'use strict';
// 실행: node test/connections-page.test.js   (Playwright 크롬 필요. 연결 페이지(connect.html): 줄, 키 창, Worker 등록 서비스의 토큰 연결과 「그래도 연결」, 해제.
//   대화의 프롬프트 대행: 키가 없을 때 한 줄 + 단추, 키가 있을 때 확인 없이 바로 Anthropic 직접 호출. Worker 와 AI 는 가짜)  SHOTS=폴더 를 주면 화면 캡처도 남긴다.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.log('connections-page: Playwright 가 없어 건너뜀'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FAKE_AUTH = (signedIn) => 'window.TaloricAuth={_l:[],_s:{signedIn:' + signedIn + '},init:function(){},state:function(){return this._s},onChange:function(f){this._l.push(f)},token:function(){return Promise.resolve(' + (signedIn ? '"tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaa"' : '""') + ')},recheck:function(){},loginFFTab:function(){return true},client:function(){return Promise.reject(new Error("x"))}};';
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const KEY = 'sk-ant-api03-ZZZZZZZZZZZZZZZZ-ab12';

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(), errors = global.__errors = [];
  const shot = async (page, name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true }); } };
  const open = async ({ signedIn, viewport, url }) => {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1000, height: 1000 } });
    const st = { conn: [], calls: [], anth: [], agents: [], tokenWide: true };
    await ctx.addInitScript(() => { window.__realOpen = window.open.bind(window); window.open = function (u) { (window.__opened = window.__opened || []).push(String(u)); return { close() {}, location: {}, set opener(v) {} }; }; try { if (localStorage.getItem('taloric.v1.intent') === null) localStorage.setItem('taloric.v1.intent', '{}'); } catch (e) { /* 무시 */ } });
    await ctx.route('**/js/auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH(signedIn) }));
    await ctx.route('https://taloric-knowledge.frenchfries777mc.workers.dev/**', async (r) => {
      const q = r.request(), u = new URL(q.url()), m = q.method(), J = (o, s) => r.fulfill({ status: s || 200, headers: H, contentType: 'application/json', body: JSON.stringify(o) });
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      const b = q.postData() ? JSON.parse(q.postData()) : {}; st.calls.push({ p: u.pathname, b, auth: q.headers().authorization });
      if (u.pathname === '/github/status') return J({ configured: true, linked: false });
      if (u.pathname === '/connections/list') return J({ items: st.conn.map((c) => ({ service: c.service, label: c.label, linked_at: 'x', meta: c.service === 'supabase' ? { projects: [{ ref: 'a'.repeat(20), name: 'shop' }] } : {} })), available: [{ service: 'testsvc', name: 'Test' }].concat(st.oa || []), admin: !!st.admin });
      if (u.pathname === '/connections/put') {
        if (b.token.startsWith('bad')) return J({ error: 'rejected' }, 400);
        if (b.token.startsWith('wide') && !b.force) return J({ ok: false, error: 'wide', label: '계정 전체', meta: {} });
        st.conn = [{ service: b.service, label: '내 계정' }]; return J({ ok: true, label: '내 계정' });
      }
      if (u.pathname === '/connections/remove') { st.conn = []; return J({ ok: true }); }
      if (u.pathname === '/connections/oauthstart') return J({ url: 'https://example.test/authorize?client_id=x' });
      if (u.pathname === '/connections/oauthapp') return J({ ok: true });
      if (u.pathname === '/web/sites') return J({ ok: true, admin: !!st.admin, sites: st.acct || [], ...(st.off ? { off: true } : {}) });
      if (u.pathname === '/web/acct_set') { st.acct = (st.acct || []).map((x) => (x.id === b.site ? { ...x, ready: true } : x)); return J({ ok: true }); }
      if (u.pathname === '/web/acct_create') { st.acct = (st.acct || []).map((x) => (x.id === b.site ? { ...x, ready: true, check: 'ok' } : x)); return J({ ok: true, check: 'ok' }); }
      if (u.pathname === '/web/acct_del') { st.acct = (st.acct || []).map((x) => (x.id === b.site ? { ...x, ready: false } : x)); return J({ ok: true }); }
      if (u.pathname === '/connections/oauthfinish') { st.conn = [{ service: 'oauthsvc', label: '내 계정' }]; return J({ ok: true, service: 'oauthsvc', label: '내 계정' }); }
      if (u.pathname === '/connections/sqlschema') return J({ project: { ref: 'a'.repeat(20), name: 'shop' }, schema: 'users(id uuid, email text, created_at timestamptz)\n' });
      if (u.pathname === '/connections/sqlplan') {
        if (/^select/i.test(b.sql)) return J({ status: 'rows', project: 'shop', cols: ['id', 'email', 'password_hash'], rows: [['1', 'a@b.c', '••••'], ['2', null, '••••']], more: 0 });
        if (/^delete/i.test(b.sql)) return J({ status: 'plan', plan_id: 'p-red', hash: 'h'.repeat(64), project: 'shop', op: 'delete', table: 'users', sql: b.sql, red: true, noWhere: false, est: 2, undo: '' });
        if (/^drop/i.test(b.sql)) return J({ status: 'blocked', why: 'DROP·TRUNCATE 는 아직 쓸 수 없어요.' });
        return J({ status: 'plan', plan_id: 'p-ins', hash: 'g'.repeat(64), project: 'shop', op: 'insert', table: 'users', sql: b.sql, red: false, noWhere: false, est: null, undo: b.undo || '' });
      }
      if (u.pathname === '/connections/sqlrun') return b.plan_id === 'p-red' && b.confirm.trim().toLowerCase() !== 'shop' ? J({ error: 'confirm' }, 400) : J({ ok: true, project: 'shop', op: 'insert', table: 'users', cols: [], rows: [], more: 0 });
      if (u.pathname === '/connections/cfworkers') return J({ account: 'My', workers: ['my-worker'], listed: true });
      if (u.pathname === '/connections/cfplan') {
        if (b.kind === 'dns') return J({ status: 'plan', kind: 'dns', plan_id: 'p-dns', hash: 'd'.repeat(64), account: 'My', zone: b.dns.zone, name: b.dns.name.includes('.') ? b.dns.name : b.dns.name + '.' + b.dns.zone, type: b.dns.type, content: b.dns.content, proxied: !!b.dns.proxied });
        if (b.kind === 'read') return J({ status: 'code', worker: 'my-worker', code: 'export default {};\n', size: 20 });
        return J({ status: 'plan', kind: 'deploy', plan_id: b.from ? 'p-back' : 'p-dep', hash: 'c'.repeat(64), account: 'My', worker: 'my-worker', size: 60, was: 55, add: 1, del: 1, diff: [{ t: 'c', s: '  export default {' }, { t: 'd', s: '-   fetch() { return new Response("old"); }' }, { t: 'a', s: '+   fetch() { return new Response("new"); }' }], more: 0, bindings: ['DB', 'SECRET'], bindingCount: 2, rollback: !!b.from });
      }
      if (u.pathname === '/connections/hfsearch') return J({ type: b.type, q: b.q, items: [{ id: 'org/best-model', downloads: 12345, likes: 7, tag: 'summarization', private: false }, { id: 'org/<img src=x onerror=window.__xss=1>', downloads: 0, likes: 0, tag: '' }] });
      if (u.pathname === '/connections/hfmine') return J({ user: 'me', models: [{ id: 'me/pet-model', private: true, downloads: 3, likes: 0 }], datasets: [], spaces: [] });
      if (u.pathname === '/connections/hfplan') return b.kind === 'visibility' ? J({ status: 'plan', kind: 'visibility', plan_id: 'hf-v', hash: 'v'.repeat(64), user: 'me', type: 'model', repo: b.repo, private: b.private, red: !b.private }) : J({ status: 'plan', kind: 'create', plan_id: 'hf-c', hash: 'k'.repeat(64), user: 'me', type: b.type, name: b.name, private: b.private, red: false });
      if (u.pathname === '/connections/hfrun') return b.kind === 'visibility' && b.plan_id === 'hf-v' && b.confirm.toLowerCase() !== 'me/pet-model' ? J({ error: 'confirm' }, 400) : J({ ok: true, repo: 'me/x', type: 'model', private: b.kind === 'create' });
      if (u.pathname === '/connections/notionsearch') return J({ q: b.q, workspace: '팀', items: [{ id: 'n1', title: '회의록', url: 'https://www.notion.so/n1', edited: '2026-11-30T00:00:00Z' }, { id: 'n2', title: '<img src=x onerror=window.__xss=1>', url: 'javascript:alert(1)', edited: '' }] });
      if (u.pathname === '/connections/notionread') return J({ status: 'ok', page: { id: 'n1', title: '회의록', url: 'https://www.notion.so/n1' }, text: '제목\n첫 줄 <b>x</b>', cut: false });
      if (u.pathname === '/connections/notionplan') return J({ status: 'plan', kind: b.kind, plan_id: 'nt-p', hash: 'n'.repeat(64), page: '회의록', url: 'https://www.notion.so/n1', title: b.title || '', text: b.text });
      if (u.pathname === '/connections/notionrun') return J({ ok: true, kind: b.kind, page: '회의록', url: 'https://www.notion.so/new1' });
      if (u.pathname === '/connections/kagglelist') return J({ user: 'me', items: [{ ref: 'me/lora-train', user: 'me', slug: 'lora-train', title: 'LoRA 학습', updated: '2026-12-01T00:00:00Z', gpu: true, private: true }, { ref: 'me/x', user: 'me', slug: 'x', title: '<img src=x onerror=window.__xss=1>', updated: '', gpu: false, private: false }] });
      if (u.pathname === '/connections/kagglestatus') return J({ ref: b.ref, status: 'running', message: '' });
      if (u.pathname === '/connections/dropboxlist') return J({ path: b.path || '/', items: [{ name: '메모', folder: true, size: 0, modified: '' }, { name: '<img src=x onerror=window.__xss=1>.txt', folder: false, size: 2048, modified: '' }], more: false });
      if (u.pathname === '/connections/dropboxplan') return J({ status: 'plan', plan_id: 'db-p', hash: 'd'.repeat(64), path: b.path.startsWith('/') ? b.path : '/' + b.path, size: b.text.length, preview: b.text, more: false });
      if (u.pathname === '/connections/dropboxrun') return J({ ok: true, path: '/메모/notes (1).txt', renamed: true });
      if (u.pathname === '/connections/steamlibrary') return J({ name: '프라이', total: 3, played: 2, unplayed: 1, hours: 21, top: [{ name: '<img src=x onerror=window.__xss=1>', hours: 20, recent: 2.5 }, { name: 'Gamma', hours: 1, recent: 0 }], recent: [], unplayedNames: ['Beta'] });
      if (u.pathname === '/connections/youtubecaps') return /BBBBBBBBBBB/.test(b.url) ? J({ status: 'nocaps', id: 'B', title: '자막 없는 영상', channel: '채널', seconds: 60 }) : J({ status: 'ok', id: 'A', title: '강의 1', channel: '채널', seconds: 600, lang: 'ko', auto: true, text: '안녕하세요 오늘은 강의입니다', cut: false });
      if (u.pathname === '/connections/discordplan') return J({ status: 'plan', plan_id: 'dc-p', hash: 'e'.repeat(64), to: '공지방', text: b.text });
      if (u.pathname === '/connections/discordrun') return J({ ok: true, to: '공지방' });
      if (/^\/connections\/google/.test(u.pathname) && !st.conn.some((x) => x.service === 'google')) return J({ error: 'unlinked' });   // 진짜 서버처럼 연결이 없으면 unlinked
      if (u.pathname === '/connections/googlegmail') return b.op === 'read' ? J({ id: b.id, from: '철수', subject: '회의 <b>안내</b>', date: '12/1', text: '내일 3시에 회의합니다', cut: false }) : J({ items: [{ id: 'aa11bb22', from: '철수', subject: '<img src=x onerror=window.__xss=1>', date: '12/1', snippet: '미리보기' }, { id: 'cc33dd44', from: '영희', subject: '점심', date: '12/1', snippet: '' }] });
      if (u.pathname === '/connections/googleplan') return J({ status: 'plan', kind: b.kind, plan_id: 'g-p', hash: 'g'.repeat(64), title: '성적', tab: '시트1', rows: b.rows || [], preview: b.text || '' });
      if (u.pathname === '/connections/googlerun') return J({ ok: true, title: '성적' });
      if (u.pathname === '/connections/weather') return b.place === '없는곳' ? J({ error: 'nofound' }) : J({ place: b.place, area: '대한민국', temp: 3.2, feels: 0.5, humidity: 60, rain: 0, wind: 4, sky: '흐림', min: -1, max: 7, chance: 20, pm10: 45, pm10Grade: '보통', pm25: 40, pm25Grade: '나쁨' });
      if (u.pathname === '/connections/translate') return b.target === 'ja' && !st.conn.some((x) => x.service === 'deepl') ? J({ error: 'unlinked' }) : J({ ok: true, engine: 'deepl', text: '[' + b.target + ']' + b.text });
      if (u.pathname === '/connections/cfrun') return J({ ok: true, worker: 'my-worker', name: 'blog.example.com', lost: st.lost || [], rollback_id: 'done-1' });
      if (/\/answer$/.test(u.pathname)) return r.fulfill({ status: 404, headers: H, contentType: 'application/json', body: '{"error":"off"}' });
      return r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ results: [], top: 0.3, min: 0.5 }) });
    });
    await ctx.route('https://api.anthropic.com/**', async (r) => {
      const q = r.request(), u = new URL(q.url());
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...H, 'access-control-allow-headers': '*' } });
      st.anth.push({ p: u.pathname, h: q.headers(), body: q.postData() ? JSON.parse(q.postData()) : null });
      if (u.pathname === '/v1/models') return r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: '{"data":[]}' });
      return r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: '<b>로그인</b> 페이지 코드예요' }], usage: { input_tokens: 40, output_tokens: 55 }, stop_reason: 'end_turn' }) });
    });
    await ctx.route('https://ff-ai.frenchfries777mc.workers.dev/**', (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
      const body = route.request().postData() || ''; st.agents.push(body);
      const sse = (t) => route.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ t }) + '\n\ndata: {"done":true}\n' });
      if (/사용자가 Supabase 프로젝트/.test(body)) { const rq = body.split('요청: ').pop(); return sse(JSON.stringify(/지워/.test(rq) ? { sql: "delete from users where email like '%test%'", undo: '' } : /없애/.test(rq) ? { sql: 'drop table users', undo: '' } : /추가/.test(rq) ? { sql: "insert into users(email) values ('n@b.c')", undo: "delete from users where email='n@b.c'" } : { sql: 'select id, email, password_hash from users limit 50', undo: '' })); }
      if (/사용자가 Notion 에 시키려는 일을/.test(body)) { const rq = body.split('말: ').pop(), tx = /「([^」]*)」/.exec(rq); return sse(JSON.stringify(/추가/.test(rq) ? { intent: 'append', page: '회의록', text: tx ? tx[1] : '' } : /읽어/.test(rq) ? { intent: 'read', page: '회의록' } : { intent: 'search', page: '회의록' })); }   // 무슨 일인지는 하이쿠가 정한다(js/notion.js flow)
      if (/사용자가 Dropbox 에 시키려는 일을/.test(body)) { const rq = body.split('말: ').pop(); return sse(JSON.stringify(/폴더 보여/.test(rq) ? { intent: 'list', path: '' } : /notes\.txt/.test(rq) ? { intent: 'upload', path: '/메모/notes.txt', text: '' } : { intent: 'upload', path: '', text: '' })); }   // 올리기인지 보기인지는 하이쿠가 정한다(js/dropbox.js flow)
      if (/사용자가 Hugging Face 에 시키려는 일을/.test(body)) { const rq = body.split('말: ').pop(); return sse(JSON.stringify(/찾아/.test(rq) ? { intent: 'search', type: 'model', q: '요약' } : /내 허깅페이스/.test(rq) ? { intent: 'mine' } : /만들어/.test(rq) ? { intent: 'create', type: 'model', name: 'my-model', private: true } : /공개로 바꿔/.test(rq) ? { intent: 'visibility', repo: 'me/pet-model', private: false } : { intent: 'none' })); }   // js/hf.js flow
      if (/사용자가 Kaggle 에 시키려는 일을/.test(body)) { const rq = body.split('말: ').pop(); return sse(JSON.stringify(/상태/.test(rq) ? { intent: 'status', slug: 'lora-train' } : { intent: 'list' })); }   // js/kaggle.js flow
      if (/사용자가 Discord 에 시키려는 일을/.test(body)) return sse('{"intent":"text","text":""}');   // 「」 안의 글은 코드가 그대로 쓴다(js/discord.js)
      if (/어느 지역의 오늘\(지금\) 날씨/.test(body)) return sse('{"intent":"now","place":"서울"}');   // js/weather.js flow
      if (/사용자가 번역을 시키는 말인지/.test(body)) { const rq = body.split('말: ').pop(); return sse(JSON.stringify({ intent: 'translate', target: /일본어/.test(rq) ? 'ja' : 'en', engine: '', text: '' })); }   // js/translate.js flow
      if (/Cloudflare DNS 레코드 값을 뽑아/.test(body)) return sse('{"zone":"example.com","name":"blog","type":"CNAME","content":"x.pages.dev","proxied":false}');
      if (/Steam 게임 목록이에요/.test(body)) return sse('Gamma 같은 게임을 추천해요.');
      if (/YouTube 영상 「강의 1」/.test(body)) return sse('핵심은 강의라는 점이에요.');
      if (/Google 도구 한 번의 호출로/.test(body)) { const rq = body.split('사용자 말: ').pop(); return sse(/시트/.test(rq) ? '{"svc":"sheets","op":"append","name":"","range":"","rows":[["사과","3"]]}' : '{"svc":"gmail","op":"summarize","q":"newer_than:1d"}'); }
      if (/아래 내용을 한국어로 핵심만/.test(body)) return sse('메일 요약이에요.');
      if (/다른 AI\(Claude\)에게 일을 시키려고/.test(body)) return sse('이메일과 비밀번호로 로그인하는 HTML 페이지를 한 파일로 만들어 주세요.');
      return sse('평소 답이에요.');
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(base + (url === undefined ? 'connect.html' : url)); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.evaluate(() => { if (window.TaloricRouter) TaloricRouter._legacy(); });   // 이 시험은 기능 고르기(하이쿠)가 아니라 각 기능을 본다. 고르기는 test/router-browser.test.js
    return { page, st, ctx };
  };
  const rowsOf = (p) => p.evaluate(() => [...document.querySelectorAll('#rows .row')].map((r) => [r.getAttribute('data-id'), r.querySelector('b').textContent, r.querySelector('.t span').textContent, r.querySelector('.btn').textContent]));

  // 1) 로그인 전: AI 키 줄 셋과 로그인 줄
  {
    const { page, ctx } = await open({ signedIn: false });
    await page.waitForSelector('#rows .row');
    const rows = await rowsOf(page);
    ok(rows.map((r) => r[1]).join() === 'Claude 키,GPT 키,Gemini 키' && rows.every((r) => r[2] === '연결 안 됨' && r[3] === '연결'), '로그인 전: AI 키 줄 셋(연결 안 됨)');
    ok(await page.isVisible('#loginRow') && (await page.locator('#rows .row [data-id=github]').count()) === 0, '로그인 줄이 보이고 GitHub 줄은 없다');
    await shot(page, 'connect-signedout-dark');
    await ctx.close();
  }


  // 1-b) 로그인 → 허용: 준비된 서비스는 토큰 창 없이 새 탭으로 가고, 앱 정보가 없으면 관리자는 한 번 넣는 창, 다른 사람은 붙여넣기 창
  {
    const { page, st, ctx } = await open({ signedIn: true });
    st.oa = [{ service: 'oauthsvc', name: 'OA', oauth: 'ready' }];
    await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForSelector('#rows [data-id=oauthsvc]');
    await page.click('#rows [data-id=oauthsvc] .btn');
    await page.waitForFunction(() => window.__opened && window.__opened.length > 0);
    ok(await page.isHidden('#dlgBack'), '로그인 방식 서비스는 토큰 창이 열리지 않는다');
    await page.waitForFunction(() => true);
    await new Promise((r) => setTimeout(r, 300));
    const sc = st.calls.filter((c) => c.p === '/connections/oauthstart').pop();
    ok(sc && sc.b.service === 'oauthsvc' && /^[0-9a-f]{64}$/.test(sc.b.st_hash) && /\/connect\.html$/.test(sc.b.next), '새 탭을 열고 서버에 로그인 주소를 청한다(st 해시, 돌아올 주소)');
    await ctx.close();
  }
  {
    // 전용 계정(관리자만): 두 칸 창으로 아이디·비밀번호를 넣으면 서버로 가고, 일반 사용자에게는 줄이 없다
    const { page, st, ctx } = await open({ signedIn: true });
    st.admin = true; st.acct = [{ id: 'ff777', label: 'FF777', hosts: ['frenchfries777.com'], ready: false }];
    await page.reload(); await page.waitForSelector('#rows [data-id="acct-ff777"]');
    ok((await page.textContent('#rows [data-id="acct-ff777"]')).includes('FF777 전용 계정') && (await page.textContent('#rows [data-id="acct-ff777"] .t span')) === '계정 없음', '관리자에게는 전용 계정 줄이 보인다');
    await page.click('#rows [data-id="acct-ff777"] .btn');
    ok(await page.isVisible('#dlgBack') && (await page.textContent('#dlgTitle')).includes('전용 계정') && (await page.textContent('#keyLabel')) === '아이디' && (await page.textContent('#modelLabel')) === '비밀번호' && (await page.getAttribute('#fKey', 'type')) === 'text' && (await page.getAttribute('#fModel', 'type')) === 'password', '두 칸 창: 아이디(보이는 칸)와 비밀번호(가려진 칸)');
    await page.fill('#fKey', 'taloric'); await page.fill('#fModel', 'pw-for-test'); await page.click('#dlgGo');
    await page.waitForSelector('#dlgBack', { state: 'hidden' });
    const sc = st.calls.filter((c) => c.p === '/web/acct_set').pop();
    ok(sc && sc.b.site === 'ff777' && sc.b.user === 'taloric' && sc.b.pass === 'pw-for-test', '아이디·비밀번호가 서버로 간다');
    await page.waitForFunction(() => /계정 있음/.test(document.querySelector('#rows [data-id="acct-ff777"] .t span').textContent));
    ok(!(await page.content()).includes('pw-for-test') && (await page.inputValue('#fModel')) === '' && (await page.inputValue('#fKey')) === '', '넣은 뒤 화면과 입력 칸에 비밀번호가 남지 않는다');
    await page.click('#rows [data-id="acct-ff777"] .btn');
    ok(/지워지고, 다시 직접 넣어야 해요/.test(await page.textContent('#rows [data-id="acct-ff777"] .t span')) && !st.calls.some((c) => c.p === '/web/acct_del'), '해제를 한 번 누르면 지워진다는 말만 하고 아직 지우지 않는다');
    await page.click('#rows [data-id="acct-ff777"] .btn');
    await page.waitForFunction(() => /계정 없음/.test(document.querySelector('#rows [data-id="acct-ff777"] .t span').textContent));
    ok(st.calls.some((c) => c.p === '/web/acct_del' && c.b.site === 'ff777'), '한 번 더 누르면 서버에서 지운다');
    await ctx.close();
  }
  {
    // 서버가 계정을 만들 수 있는 사이트(create): 「연결」만 누르면 되고 아이디·비밀번호 창은 뜨지 않는다
    const { page, st, ctx } = await open({ signedIn: true });
    st.admin = true; st.acct = [{ id: 'ff777', label: 'FF777', hosts: ['frenchfries777.com'], ready: false, create: true }];
    await page.reload(); await page.waitForSelector('#rows [data-id="acct-ff777"]');
    await page.click('#rows [data-id="acct-ff777"] .btn');
    await page.waitForFunction(() => /로그인 확인됨/.test(document.querySelector('#rows [data-id="acct-ff777"] .t span').textContent));
    ok(st.calls.some((c) => c.p === '/web/acct_create' && c.b.site === 'ff777') && !st.calls.some((c) => c.p === '/web/acct_set') && !(await page.isVisible('#dlgBack')), '연결만 누르면 서버가 계정을 만들고 아이디·비밀번호 창은 없다');
    await page.click('#rows [data-id="acct-ff777"] .btn');
    ok(/새 계정을 만들어요/.test(await page.textContent('#rows [data-id="acct-ff777"] .t span')) && !st.calls.some((c) => c.p === '/web/acct_del'), '해제는 한 번 더 눌러야 하고 무엇이 지워지는지 말해 준다');
    await ctx.close();
  }
  {
    // Oracle 도구 서버가 안 이어졌을 때: 관리자에게는 줄이 사라지지 않고 상태가 보인다
    const { page, st, ctx } = await open({ signedIn: true });
    st.admin = true; st.off = true; st.acct = [];
    await page.reload(); await page.waitForSelector('#rows [data-id="acct-off"]');
    ok((await page.textContent('#rows [data-id="acct-off"] .t span')) === '서버 연결 안 됨', '서버가 안 이어졌으면 전용 계정 줄에 그렇게 보인다');
    await page.click('#rows [data-id="acct-off"] .btn');
    await page.waitForFunction(() => /다시 확인했어요/.test(document.querySelector('#rows [data-id="acct-off"] .t span').textContent));
    ok(st.calls.filter((c) => c.p === '/web/sites').length >= 2, '「연결」을 누르면 서버에 다시 묻고 결과 말이 바뀐다');
    st.off = false; st.acct = [{ id: 'ff777', label: 'FF777', hosts: ['frenchfries777.com'], ready: false }];
    await page.click('#rows [data-id="acct-off"] .btn');
    await page.waitForSelector('#rows [data-id="acct-ff777"]');
    ok(!(await page.$('#rows [data-id="acct-off"]')), '그새 서버가 이어졌으면 누른 뒤 사이트 줄로 바뀐다');
    st.off = false; st.acct = [];
    await page.reload(); await page.waitForSelector('#rows [data-id="acct-off"]');
    ok((await page.textContent('#rows [data-id="acct-off"] .t span')) === '등록할 사이트가 없어요', '관리자인데 사이트 목록이 비면 줄이 사라지지 않고 이유가 보인다');
    ok((await page.$$('#rows [data-id="acct-off"]')).length === 1, '그 줄은 하나만 나온다');
    await ctx.close();
  }
  {
    const { page, st, ctx } = await open({ signedIn: true });
    st.admin = false; st.acct = [{ id: 'ff777', label: 'FF777', hosts: ['frenchfries777.com'], ready: true }];
    await page.reload(); await page.waitForSelector('#rows .row');
    await page.waitForTimeout(400);
    ok(!(await page.$('#rows [data-id="acct-ff777"]')) && !st.calls.some((c) => c.p === '/web/sites'), '일반 사용자에게는 줄도 없고 서버에 묻지도 않는다');
    await ctx.close();
  }
  {
    const { page, st, ctx } = await open({ signedIn: true });
    st.oa = [{ service: 'oauthsvc', name: 'OA', oauth: 'setup' }]; st.admin = true;
    await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForSelector('#rows [data-id=oauthsvc]');
    await page.click('#rows [data-id=oauthsvc] .btn');
    ok(await page.isVisible('#dlgBack') && (await page.textContent('#dlgTitle')).includes('앱 정보') && (await page.textContent('#keyLabel')).includes('클라이언트') && (await page.isVisible('#fModel')) && (await page.getAttribute('#fModel', 'type')) === 'password', '관리자: 앱 정보 창(ID 칸, 시크릿 칸)');
    await page.fill('#fKey', 'abcdef123456'); await page.fill('#fModel', 'secretsecret99'); await page.click('#dlgGo');
    await page.waitForSelector('#dlgBack', { state: 'hidden' });
    const ac = st.calls.filter((c) => c.p === '/connections/oauthapp').pop();
    ok(ac && ac.b.client_id === 'abcdef123456' && ac.b.client_secret === 'secretsecret99', '앱 정보가 서버로 간다');
    await ctx.close();
  }
  {
    const { page, st, ctx } = await open({ signedIn: true });
    st.oa = [{ service: 'oauthsvc', name: 'OA', oauth: 'setup' }];
    await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForSelector('#rows [data-id=oauthsvc]');
    await page.click('#rows [data-id=oauthsvc] .btn');
    const ttl = await page.textContent('#dlgTitle');
    ok(ttl.includes('연결') && !ttl.includes('앱 정보'), '관리자가 아니면 예전 토큰 붙여넣기');
    await ctx.close();
  }
  {   // 서비스에서 돌아온 탭: #oacb=표 + 이 브라우저가 시작한 st → 끝내기를 부르고 줄이 연결됨으로 바뀐다
    const { page, st, ctx } = await open({ signedIn: true });
    st.oa = [{ service: 'oauthsvc', name: 'OA', oauth: 'ready' }];
    await page.evaluate(() => localStorage.setItem('taloric.v1.oaSt', 'abababababababababababab|' + Date.now() + '|oauthsvc'));
    await page.goto(base + 'connect.html?x=1#oacb=v1.aaaa.bbbb'); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
    await page.waitForSelector('#rows [data-id=oauthsvc][data-linked="1"]');
    const fc = st.calls.filter((c) => c.p === '/connections/oauthfinish').pop();
    ok(fc && fc.b.ticket === 'v1.aaaa.bbbb' && fc.b.st === 'abababababababababababab' && !page.url().includes('oacb'), '끝내기에 표와 st 를 보내고 주소에서 표를 지운다');
    await ctx.close();
  }
  {   // 원래 Taloric 탭이 열려 있으면: 돌아온 탭은 결과를 넘기고 스스로 닫히며, 원래 탭 줄이 연결됨으로 바뀐다(Taloric 탭이 두 개로 남지 않는다)
    const { page, st, ctx } = await open({ signedIn: true });
    st.oa = [{ service: 'oauthsvc', name: 'OA', oauth: 'ready' }];
    await page.reload(); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; }); await page.waitForSelector('#rows [data-id=oauthsvc]');
    await page.click('#rows [data-id=oauthsvc] .btn');
    await page.waitForFunction(() => window.__opened && window.__opened.length > 0);
    await page.waitForFunction(() => !!localStorage.getItem('taloric.v1.oaSt'));
    const [b] = await Promise.all([ctx.waitForEvent('page'), page.evaluate((u) => { window.__realOpen(u); }, base + 'connect.html?z=1#oacb=v1.aaaa.bbbb')]);   // 스크립트가 연 탭(실제 환경과 같다)
    await b.waitForEvent('close', { timeout: 6000 }).catch(() => null);
    ok(b.isClosed(), '돌아온 탭은 원래 탭이 결과를 받으면 스스로 닫힌다');
    await page.waitForSelector('#rows [data-id=oauthsvc][data-linked="1"]');
    ok(true, '원래 탭 줄이 연결됨으로 바뀐다');
    await ctx.close();
  }
  {   // st 가 없으면(다른 브라우저) 끝내기를 부르지 않는다
    const { page, st, ctx } = await open({ signedIn: true });
    st.oa = [{ service: 'oauthsvc', name: 'OA', oauth: 'ready' }];
    await page.goto(base + 'connect.html?y=1#oacb=v1.aaaa.bbbb'); await page.evaluate(() => { if (window.TALORIC_CONFIG) window.TALORIC_CONFIG.chatLlama = { enabled: false }; });
    await page.waitForSelector('#rows [data-id=oauthsvc]');
    ok(st.calls.filter((c) => c.p === '/connections/oauthfinish').length === 0 && (await page.$$('#rows [data-id=oauthsvc][data-linked="1"]')).length === 0, '내 브라우저가 시작하지 않은 표는 쓰지 않는다');
    await ctx.close();
  }

  // 2) 로그인 후: GitHub 줄 + Worker 등록 서비스 줄 + AI 키
  {
    const { page, st, ctx } = await open({ signedIn: true });
    await page.waitForFunction(() => document.querySelectorAll('#rows .row').length >= 5);
    let rows = await rowsOf(page);
    ok(rows.map((r) => r[0]).join() === 'github,testsvc,ai-claude,ai-openai,ai-gemini,mcp1', '줄 순서: GitHub, Worker 등록 서비스, AI 키 셋, 내 MCP 서버 한 줄: ' + rows.map((r) => r[0]).join());
    ok(!(await page.isVisible('#loginRow')), '로그인 후엔 로그인 줄 없음');
    const sizes = await page.locator('#rows .row .btn').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height) + 'x' + Math.round(b.getBoundingClientRect().width)));
    ok(new Set(sizes).size === 1, '줄 단추는 모두 같은 크기: ' + sizes.join());
    ok(!/설명|스위치/.test(await page.locator('#rows').innerText()) && (await page.locator('input[type=checkbox]').count()) === 0, '설명 글도 스위치도 없다');
    await shot(page, 'connect-signedin-dark');

    // Worker 등록 서비스: 권한이 넓으면 경고 → 「그래도 연결」
    await page.click('#rows [data-id=testsvc] .btn');
    ok(await page.isVisible('#dlg') && (await page.evaluate(() => document.activeElement.id)) === 'fKey' && !(await page.isVisible('#modelWrap')) && (await page.inputValue('#fKey')) === '', '토큰 창: 토큰 칸에 포커스, 모델 칸 없음');
    ok(await page.evaluate(() => document.getElementById('fKey').type === 'password'), '토큰은 가려서 입력');
    await page.fill('#fKey', 'bad' + 'a'.repeat(30)); await page.click('#dlgGo');
    await page.waitForFunction(() => !document.getElementById('dlgErr').hidden);
    ok(/토큰을 확인/.test(await page.textContent('#dlgErr')) && st.conn.length === 0, '서비스가 거절하면 오류 글, 저장 안 됨');
    await page.fill('#fKey', 'wide' + 'a'.repeat(30)); await page.click('#dlgGo');
    await page.waitForFunction(() => document.getElementById('dlgGo').textContent === '그래도 연결');
    ok(/계정 전체 권한/.test(await page.textContent('#dlgErr')) && st.conn.length === 0, '넓은 권한이면 알려 주고 저장하지 않는다');
    await shot(page, 'connect-token-wide-dark');
    await page.click('#dlgGo');
    await page.waitForFunction(() => document.getElementById('dlgBack').hidden);
    ok(st.calls.filter((c) => c.p === '/connections/put').slice(-1)[0].b.force === true && st.conn.length === 1, '「그래도 연결」은 force 로 다시 보낸다');
    ok(!(await page.evaluate(() => JSON.stringify(localStorage)))?.includes('wide'), '토큰은 이 브라우저 저장소에 남지 않는다');
    await page.waitForFunction(() => document.querySelector('#rows [data-id=testsvc]').getAttribute('data-linked') === '1');
    rows = await rowsOf(page);
    ok(rows.find((r) => r[0] === 'testsvc')[2] === '연결됨 · 내 계정' && rows.find((r) => r[0] === 'testsvc')[3] === '해제', '연결됨 · 내 계정, 단추는 「해제」');
    await page.click('#rows [data-id=testsvc] .btn');
    await page.waitForFunction(() => document.querySelector('#rows [data-id=testsvc]').getAttribute('data-linked') === '0');
    ok(st.conn.length === 0 && st.calls.some((c) => c.p === '/connections/remove'), '해제');

    // AI 키: Claude
    await page.click('#rows [data-id=ai-claude] .btn');
    ok(await page.isVisible('#modelWrap') && (await page.inputValue('#fModel')) === 'claude-sonnet-5-5', 'Claude 키 창: 모델 칸에 기본 모델');
    await page.keyboard.press('Escape');
    ok(!(await page.isVisible('#dlg')) && (await page.evaluate(() => document.activeElement.closest('[data-id]') && document.activeElement.closest('[data-id]').getAttribute('data-id'))) === 'ai-claude', 'Esc 로 닫으면 포커스가 단추로 돌아온다');
    await page.click('#rows [data-id=ai-claude] .btn'); await page.fill('#fKey', KEY); await page.click('#dlgGo');
    await page.waitForFunction(() => document.querySelector('#rows [data-id=ai-claude]').getAttribute('data-linked') === '1');
    ok(st.anth[0].p === '/v1/models' && st.anth[0].h['x-api-key'] === KEY, '키 확인은 Anthropic 에 직접(무료 목록)');
    ok(!st.calls.some((c) => JSON.stringify(c).includes('ZZZZZZZZ')), 'Claude 키는 Taloric 서버로 가지 않는다');
    const l = await page.evaluate(() => localStorage.getItem('taloric.v1.aikeys') || '');
    ok(l && !l.includes('ZZZZZZ') && !l.includes('sk-ant'), '저장소에는 암호문뿐(원문 없음)');
    ok((await rowsOf(page)).find((r) => r[0] === 'ai-claude')[2] === '연결됨 · …ab12' && !(await page.content()).includes('ZZZZZZZZZZZZ'), '끝 4자리만 보인다');
    ok(await page.evaluate(() => document.getElementById('fKey').value === ''), '입력 칸은 비워진다');
    await shot(page, 'connect-ai-linked-dark');
    // 틀린 키
    await page.click('#rows [data-id=ai-gemini] .btn');
    ok(await page.inputValue('#fModel') === '', 'GPT·Gemini 는 모델 이름을 직접 적는다');
    await page.fill('#fKey', 'AIzaSyKEY0123456789abcdef'); await page.click('#dlgGo');
    await page.waitForFunction(() => !document.getElementById('dlgErr').hidden);
    ok(/모델 이름을 적어/.test(await page.textContent('#dlgErr')), '모델을 비우면 막는다');
    await page.keyboard.press('Escape');
    // 해제
    await page.click('#rows [data-id=ai-claude] .btn');
    await page.waitForFunction(() => document.querySelector('#rows [data-id=ai-claude]').getAttribute('data-linked') === '0');
    ok((await page.evaluate(() => JSON.parse(localStorage.getItem('taloric.v1.aikeys') || '{}').claude)) === undefined, '해제하면 저장된 글도 지운다');
    await ctx.close();
  }

  // 3) 폰 폭
  {
    const { page, ctx } = await open({ signedIn: true, viewport: { width: 390, height: 800 } });
    await page.waitForFunction(() => document.querySelectorAll('#rows .row').length >= 5);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '폰 폭에서 가로로 넘치지 않는다');
    await shot(page, 'connect-phone-dark');
    await ctx.close();
  }

  // 4) 설정 > 계정에 줄 하나
  {
    const { page, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricApp);
    ok(await page.locator('#paneAcct #connOpen').getAttribute('href') === 'connect.html' && (await page.locator('#paneAcct .row').filter({ hasText: '연결' }).count()) >= 1, '계정 탭에 「연결」 줄');
    await ctx.close();
  }

  // 5) 대화: 프롬프트 대행
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricDelegate && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('delegate') >= 0 ? 'delegate' : 'chat')); });   // 옛 규칙(_legacy)은 후보 중 맨 앞을 고르는데 이 말은 크롬 손(webact)도 후보라 거기로 간다. 여기서는 프롬프트 대행을 고른 것으로 본다
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    await say('이 요구사항으로 로그인 페이지 만들어 달라고 Claude한테 시켜 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 8000 });
    ok(/Claude API 키를 연결해 주세요/.test(await page.locator('.msg.bot .bubble').last().innerText()) && await page.locator('.coach-act .btn').innerText() === 'Claude 키 연결', '키가 없으면 한 줄 + 단추 하나');
    ok(st.agents.length === 0 && await page.locator('.gh-card').count() === 0 && await page.locator('.panel-host').count() === 0, 'AI 도 카드도 AI 회의도 없다');
    await page.click('.coach-act .btn');
    ok((await page.evaluate(() => window.__opened)).slice(-1)[0] === 'connect.html#claude', '단추는 연결 페이지를 새 탭으로 연다(키 창이 바로 열리는 주소)');
    // 다른 탭에서 키를 저장한 것처럼
    await page.evaluate(() => TaloricAIKey.save('claude', 'sk-ant-api03-ZZZZZZZZZZZZZZZZ-ab12', 'claude-sonnet-5-5'));
    await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0;
    await say('이 요구사항으로 로그인 페이지 만들어 달라고 Claude한테 시켜 줘');
    await page.waitForSelector('.gh-reply', { timeout: 10000 });
    const card = page.locator('.gh-card');
    ok(/Claude/.test(await card.locator('.cc-chip').innerText()) && /보낸 프롬프트/.test(await card.innerText()) && (await card.locator('.gh-btns .btn').allInnerTexts()).join() === '복사' && (await card.locator('.gh-prompt').count()) === 0, '확인 단추 없이 바로 보낸다: 서비스와 한 줄 요약, 복사만 남는다');
    ok(/claude-sonnet-5-5/.test(await card.innerText()) && /이메일과 비밀번호로 로그인하는 HTML/.test(await card.innerText()), '어떤 모델에 무엇을 보냈는지 한 줄');
    ok(st.agents.length === 1 && !st.agents.join('').includes('ZZZZZZZZ'), 'Taloric AI 는 프롬프트 다듬기에 한 번만, 키는 받지 않는다');
    ok(await page.locator('.panel-host').count() === 0 && await page.evaluate(() => (localStorage.getItem('taloric.v1.convos') || '').includes('"co":1')) && !(await page.evaluate(() => localStorage.getItem('taloric.v1.convos') || '')).includes('gh-reply'), 'AI 회의 없음, co 표시, 카드는 저장 안 함');
    const msg = st.anth.filter((a) => a.p === '/v1/messages')[0];
    ok(st.anth.filter((a) => a.p === '/v1/messages').length === 1 && msg && msg.h['x-api-key'] === KEY && msg.body.model === 'claude-sonnet-5-5' && msg.body.max_tokens === 4000 && msg.body.messages[0].content === '이메일과 비밀번호로 로그인하는 HTML 페이지를 한 파일로 만들어 주세요.', '내 키로 Anthropic 에 직접, 한 번만 보낸다');
    ok(await page.locator('.gh-reply').innerText() === '<b>로그인</b> 페이지 코드예요' && (await page.locator('.gh-reply b').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined, '답은 글자로만 들어간다(HTML 안 먹힘)');
    ok(/입력 40 · 출력 55 토큰/.test(await page.locator('.gh-card .gh-out').last().innerText()), '토큰 수');
    ok(!st.calls.some((c) => JSON.stringify(c).includes('ZZZZZZZZ')), '키는 Taloric 서버로 가지 않았다');
    await shot(page, 'delegate-result-dark');
    // 취소
    await page.evaluate(() => document.getElementById('newBtn').click()); st.anth.length = 0;
    await say('GPT에게 물어봐서 결과 가져와');
    await page.waitForSelector('.coach-act .btn', { timeout: 8000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'GPT 키 연결', 'GPT 키가 없으면 GPT 키 연결 단추');
    await page.evaluate(() => document.getElementById('newBtn').click());
    await say('클로드가 뭐야?');
    await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0, '그냥 물어보는 말은 대행하지 않는다');
    await ctx.close();
  }

  // 6) 대화: Supabase SQL, Cloudflare
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricOps && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅. 옛 규칙(_legacy)은 맨 앞 후보를 골라 「쓰는 법 알려 줘」가 지켜보기(follow)로 갔다
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('Supabase에서 users 표 보여줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 8000 });
    ok(/Supabase를 연결해 주세요/.test(await page.locator('.msg.bot .bubble').last().innerText()) && await page.locator('.coach-act .btn').innerText() === 'Supabase 연결' && st.agents.length === 0, '연결이 없으면 한 줄 + 단추 하나, AI 는 부르지 않는다');
    await page.click('.coach-act .btn');
    ok((await page.evaluate(() => window.__opened)).slice(-1)[0] === 'connect.html#supabase', '단추는 연결 페이지(토큰 창이 바로 열리는 주소)를 새 탭으로 연다');
    st.conn = [{ service: 'supabase', label: 'shop' }];   // 다른 탭에서 연결을 끝낸 것처럼
    await page.waitForSelector('.gh-card .ops-table', { timeout: 12000 });
    const card = page.locator('.gh-card');
    ok(/Supabase/.test(await card.locator('.cc-chip').innerText()) && /shop · 읽기/.test(await card.innerText()) && (await card.locator('.gh-prompt').innerText()).startsWith('select id, email'), '연결을 끝내면 같은 질문을 다시 해서 읽기 결과 카드');
    ok((await card.locator('th').allInnerTexts()).join() === 'id,email,password_hash' && (await card.locator('td').allInnerTexts()).join('|') === '1|a@b.c|••••|2|NULL|••••' && await card.locator('.gh-btns .btn').count() === 1, '표로 보이고 비밀 열은 가려져 있고 NULL 은 NULL, 단추는 복사 하나');
    ok(!st.calls.some((c) => c.p === '/connections/sqlrun') && st.agents.length === 1 && !st.agents[0].includes('a@b.c'), '읽기는 실행 카드 없이, AI 는 SQL 쓰는 데 한 번만 부르고 결과는 AI 에게 가지 않는다');
    ok(await page.locator('.panel-host').count() === 0 && await page.evaluate(() => (localStorage.getItem('taloric.v1.convos') || '').includes('"co":1')) && !(await page.evaluate(() => localStorage.getItem('taloric.v1.convos') || '')).includes('ops-table'), 'AI 회의 없음, co 표시, 카드는 저장 안 함');
    await shot(page, 'ops-sql-read-dark');
    // 쓰기
    await fresh(); await say('Supabase users 표에 n@b.c 추가해 줘');
    await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
    const wc = page.locator('.gh-card');
    ok(/추가\(INSERT\)/.test(await wc.locator('.cc-title').innerText()) && /insert into users/.test(await wc.locator('.gh-prompt').first().innerText()) && /되돌리는 SQL/.test(await wc.innerText()) && await wc.locator('input').count() === 0, '쓰기 카드: SQL 전문, 되돌리는 SQL, 이름 입력 칸은 없다');
    const sz = await page.locator('.gh-btns .btn').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height) + 'x' + Math.round(b.getBoundingClientRect().width)));
    ok(sz.length === 2 && sz[0] === sz[1] && !st.calls.some((c) => c.p === '/connections/sqlrun'), '단추 두 개 크기가 같고, 누르기 전에는 실행하지 않는다: ' + sz.join());
    await shot(page, 'ops-sql-write-dark');
    await page.click('.gh-btns .btn.pri');
    await page.waitForFunction(() => /실행했어요/.test(document.body.innerText), null, { timeout: 8000 });
    const rc = st.calls.filter((c) => c.p === '/connections/sqlrun').slice(-1)[0].b;
    ok(rc.plan_id === 'p-ins' && rc.hash === 'g'.repeat(64), '카드가 받은 계획 번호와 지문 그대로 보낸다');
    // 빨강: 이름을 쳐야 실행
    await fresh(); await say('Supabase users 표에서 test 들어간 사람 지워 줘');
    await page.waitForSelector('.gh-card input', { timeout: 10000 });
    const red = page.locator('.gh-card');
    ok(/되돌릴 수 없어요/.test(await red.locator('.cc-tag').innerText()) && /약 2개/.test(await red.innerText()) && await red.locator('.btn.pri').isDisabled(), '빨강 카드: 되돌릴 수 없다는 표시, 영향 행, 실행은 잠겨 있다');
    ok(await page.evaluate(() => document.activeElement.textContent) === '취소', '처음 포커스는 「취소」');
    await red.locator('input').fill('sho'); ok(await red.locator('.btn.pri').isDisabled(), '이름이 덜 맞으면 잠겨 있다');
    await red.locator('input').fill('Shop'); ok(!(await red.locator('.btn.pri').isDisabled()), '이름을 맞게 치면 열린다');
    await shot(page, 'ops-sql-red-dark');
    await red.locator('.btn.pri').click();
    await page.waitForFunction(() => /실행했어요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/sqlrun').slice(-1)[0].b.confirm === 'Shop', '이름을 같이 보낸다');
    // 막힌 문장
    await fresh(); await say('Supabase users 표 없애 줘');
    await page.waitForFunction(() => /실행할 수 없는 SQL/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0 && /DROP/.test(await page.locator('.msg.bot .bubble').last().innerText()), '막힌 문장은 카드 없이 이유만');
    // 그냥 묻는 말
    await fresh(); await say('Supabase SQL 쓰는 법 알려 줘');
    await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0, '방법을 묻는 말은 그대로 평소 답');

    // Cloudflare: 연결이 없으면
    await fresh(); await say('my-worker 워커에 이 코드 올려 줘\n```js\nexport default { fetch() { return new Response("new"); } };\n```');
    await page.waitForSelector('.coach-act .btn', { timeout: 8000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Cloudflare 연결', 'Cloudflare 가 없으면 Cloudflare 연결 단추');
    await page.click('.coach-act .btn');
    ok((await page.evaluate(() => window.__opened)).slice(-1)[0] === 'connect.html#cloudflare', 'Cloudflare 연결 주소');
    st.conn = [{ service: 'supabase', label: 'shop' }, { service: 'cloudflare', label: 'My' }];
    await page.waitForSelector('.gh-card .gh-diff', { timeout: 12000 });
    const dc = page.locator('.gh-card');
    ok(/my-worker 올리기/.test(await dc.locator('.cc-title').innerText()) && /\+1 −1/.test(await dc.innerText()) && /DB, SECRET/.test(await dc.innerText()), '올리기 카드: 줄 비교, 바뀌는 줄 수, 그대로 두는 설정');
    const dep = st.calls.filter((c) => c.p === '/connections/cfplan').slice(-1)[0].b;
    ok(dep.kind === 'deploy' && dep.worker === 'my-worker' && dep.code.includes('new Response("new")') && !dep.code.includes('```'), '대화에 붙인 코드 블록이 코드로 간다');
    await shot(page, 'ops-cf-deploy-dark');
    await dc.locator('.btn.pri').click();
    await page.waitForFunction(() => /my-worker 에 올렸어요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-btns .btn').innerText() === '되돌리기', '올린 뒤 「되돌리기」 단추');
    await page.locator('.gh-btns .btn').click();
    await page.waitForFunction(() => /my-worker 되돌리기/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/cfplan').slice(-1)[0].b.from === 'done-1', '되돌리기는 올린 계획에서 이전 코드를 가져온다(새 카드)');
    // 하위 도메인
    await fresh(); await say('Cloudflare에서 blog.example.com 서브도메인 만들어 줘, x.pages.dev 로 연결');
    await page.waitForSelector('.gh-card dl', { timeout: 10000 });
    ok(/하위 도메인 만들기/.test(await page.locator('.gh-card .cc-title').innerText()) && /blog\.example\.com/.test(await page.locator('.gh-card').innerText()) && /x\.pages\.dev/.test(await page.locator('.gh-card').innerText()), '하위 도메인 카드');
    await page.locator('.gh-card .btn.pri').click();
    await page.waitForFunction(() => /blog\.example\.com 을 만들었어요/.test(document.body.innerText), null, { timeout: 8000 });
    // 코드 읽기
    await fresh(); await say('my-worker 워커 코드 보여 줘');
    await page.waitForSelector('.gh-card .gh-prompt', { timeout: 10000 });
    ok(/export default/.test(await page.locator('.gh-card .gh-prompt').innerText()) && await page.locator('.gh-card .gh-btns .btn').innerText() === '복사', '코드 읽기 카드');
    // 코드 없이 올려 달라고
    await fresh(); await say('my-worker 워커 올려 줘');
    await page.waitForFunction(() => /코드 블록/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0, '코드가 없으면 카드 없이 붙여 달라고만');
    await ctx.close();
  }

  // 7) 대화: Hugging Face (검색은 연결 없이, 쓰기는 카드)
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricHF && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('허깅페이스에서 요약 모델 찾아 줘');
    await page.waitForSelector('.gh-card .hf-list', { timeout: 10000 });
    const sc = page.locator('.gh-card');
    ok(/Hugging Face/.test(await sc.locator('.cc-chip').innerText()) && await sc.locator('.hf-list li').count() === 2 && /다운로드 12\.3K/.test(await sc.innerText()), '연결 없이 모델 검색 결과');
    ok(st.calls.some((c) => c.p === '/connections/hfsearch' && c.b.q === '요약' && c.b.type === 'model') && st.agents.length === 1 && /Hugging Face 에 시키려는 일/.test(st.agents[0]), '검색어는 요약, AI 는 무슨 일인지 정할 때 한 번만 부른다');
    ok(await sc.locator('a').first().getAttribute('href') === 'https://huggingface.co/org/best-model' && /noopener/.test(await sc.locator('a').first().getAttribute('rel')), '모델 링크(새 탭, noopener)');
    ok((await sc.locator('img').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined, '이름 속 HTML 은 글자로만');
    await shot(page, 'ops-hf-search-dark');
    await fresh(); await say('내 허깅페이스 모델 보여 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 8000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Hugging Face 연결', '내 저장소는 연결이 있어야 한다');
    await page.click('.coach-act .btn');
    ok((await page.evaluate(() => window.__opened)).slice(-1)[0] === 'connect.html#huggingface', 'Hugging Face 연결 주소');
    st.conn = [{ service: 'huggingface', label: 'me' }];
    await page.waitForSelector('.gh-card .hf-list', { timeout: 12000 });
    ok(/me · 내 저장소/.test(await page.locator('.gh-card .cc-title').innerText()) && /비공개/.test(await page.locator('.gh-card').innerText()), '연결을 끝내면 내 저장소 목록(비공개 표시)');
    await fresh(); await say('허깅페이스에 my-model 이라는 모델 저장소 만들어 줘');
    await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
    ok(/비공개/.test(await page.locator('.gh-card').innerText()) && await page.locator('.gh-card input').count() === 0 && !st.calls.some((c) => c.p === '/connections/hfrun'), '만들기 카드: 기본 비공개, 누르기 전에는 만들지 않는다');
    await page.click('.gh-btns .btn.pri');
    await page.waitForFunction(() => /을 만들었어요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/hfrun').slice(-1)[0].b.plan_id === 'hf-c', '카드가 받은 계획으로 실행');
    await fresh(); await say('허깅페이스 me/pet-model 공개로 바꿔 줘');
    await page.waitForSelector('.gh-card input', { timeout: 10000 });
    const red = page.locator('.gh-card');
    ok(/모두가 볼 수 있어요/.test(await red.locator('.cc-tag').innerText()) && await red.locator('.btn.pri').isDisabled() && (await page.evaluate(() => document.activeElement.textContent)) === '취소', '공개로 바꾸기는 빨강: 잠겨 있고 처음 포커스는 취소');
    await red.locator('input').fill('me/pet-model'); ok(!(await red.locator('.btn.pri').isDisabled()), '이름을 맞게 치면 열린다');
    await shot(page, 'ops-hf-red-dark');
    await red.locator('.btn.pri').click();
    await page.waitForFunction(() => /공개로 바꿨어요|비공개로 바꿨어요/.test(document.body.innerText), null, { timeout: 8000 });
    await fresh(); await say('허깅페이스 토큰 만드는 방법 알려줘');
    await page.waitForFunction(() => /평소 답이에요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0, '방법을 묻는 말은 평소 답');
    await ctx.close();
  }

  // 8) 대화: Notion (찾기·읽기는 바로, 쓰기는 카드)
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricNotion && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('노션에서 회의록 찾아 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 10000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Notion 연결', '연결이 없으면 연결 단추');
    await page.click('.coach-act .btn');
    ok((await page.evaluate(() => window.__opened)).slice(-1)[0] === 'connect.html#notion', 'Notion 연결 주소');
    st.conn = [{ service: 'notion', label: '팀' }];
    await page.waitForSelector('.gh-card .hf-list', { timeout: 12000 });
    const sc = page.locator('.gh-card');
    ok(/Notion/.test(await sc.locator('.cc-chip').innerText()) && await sc.locator('.hf-list li').count() === 2 && st.calls.some((c) => c.p === '/connections/notionsearch' && c.b.q === '회의록') && st.agents.length >= 1 && st.agents.every((b) => /Notion 에 시키려는 일/.test(b)), '찾기 결과, AI 는 무슨 일인지 읽는 데만 부른다');
    ok(await sc.locator('a').count() === 1 && await sc.locator('a').first().getAttribute('href') === 'https://www.notion.so/n1' && (await sc.locator('img').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined, 'notion.so 링크만 링크, 이름 속 HTML 과 javascript: 는 글자로만');
    await fresh(); await say('노션 회의록 페이지 읽어 줘');
    await page.waitForSelector('.gh-card .gh-reply', { timeout: 10000 });
    ok(await page.locator('.gh-reply').innerText() === '제목\n첫 줄 <b>x</b>' && (await page.locator('.gh-reply b').count()) === 0 && (await page.locator('.gh-btns .btn').allInnerTexts()).join() === '복사', '읽기: 글자로만, 복사 단추');
    await fresh(); await say('노션 회의록 페이지에 「오늘 결정」 추가해 줘');
    await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
    ok(/오늘 결정/.test(await page.locator('.gh-card .gh-prompt').innerText()) && !st.calls.some((c) => c.p === '/connections/notionrun'), '덧붙이기 카드: 누르기 전에는 쓰지 않는다');
    await page.click('.gh-btns .btn.pri');
    await page.waitForFunction(() => /덧붙였어요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/notionrun').slice(-1)[0].b.plan_id === 'nt-p', '카드가 받은 계획으로 실행');
    await fresh(); await say('노션 회의록 페이지에 추가해 줘');
    await page.waitForFunction(() => /「」 안에 적어/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0, '내용이 없으면 카드 없이 되묻기');
    await ctx.close();
  }

  // 9) 대화: Kaggle (읽기만)
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricKaggle && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('캐글 노트북 목록 보여 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 10000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Kaggle 연결', '연결이 없으면 연결 단추');
    st.conn = [{ service: 'kaggle', label: 'me' }];
    await fresh(); await say('캐글 노트북 목록 보여 줘');
    await page.waitForSelector('.gh-card .hf-list', { timeout: 12000 });
    const kc = page.locator('.gh-card');
    ok(await kc.locator('.hf-list li').count() === 2 && /비공개 · GPU/.test(await kc.innerText()) && await kc.locator('a').first().getAttribute('href') === 'https://www.kaggle.com/code/me/lora-train' && (await kc.locator('img').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined && st.agents.length === 1, '목록(링크, 이름 속 HTML 은 글자로만, AI 는 무슨 일인지 정할 때 한 번만)');
    await fresh(); await say('캐글 lora-train 노트북 상태 알려 줘');
    await page.waitForFunction(() => /실행 중/.test(document.body.innerText) && document.querySelector('.gh-card .gh-dl'), null, { timeout: 10000 });
    ok(st.calls.filter((c) => c.p === '/connections/kagglestatus').slice(-1)[0].b.ref === 'me/lora-train', '이름으로 고른 노트북의 상태');
    await ctx.close();
  }

  // 10) 대화: Dropbox (폴더 보기는 바로, 올리기는 카드)
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricDropbox && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('드롭박스 폴더 보여 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 10000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Dropbox 연결', '연결이 없으면 연결 단추');
    st.conn = [{ service: 'dropbox', label: '프라이' }];
    await fresh(); await say('드롭박스 폴더 보여 줘');
    await page.waitForSelector('.gh-card .hf-list', { timeout: 12000 });
    const dc = page.locator('.gh-card');
    ok(await dc.locator('.hf-list li').count() === 2 && /2KB/.test(await dc.innerText()) && (await dc.locator('img').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined && st.agents.length === 1 && /Dropbox 에 시키려는 일/.test(st.agents[0]), '폴더 목록(이름 속 HTML 은 글자로만, AI 는 무슨 일인지 읽는 한 번만 부름)');
    await fresh(); await say('드롭박스에 /메모/notes.txt 로 올려 줘 「오늘 할 일」');
    await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
    ok(/오늘 할 일/.test(await page.locator('.gh-card .gh-prompt').innerText()) && !st.calls.some((c) => c.p === '/connections/dropboxrun'), '올리기 카드: 누르기 전에는 올리지 않는다');
    await page.click('.gh-btns .btn.pri');
    await page.waitForFunction(() => /같은 이름이 있어서/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/dropboxrun').slice(-1)[0].b.plan_id === 'db-p', '카드가 받은 계획으로 실행, 새 이름 알림');
    await fresh(); await say('드롭박스에 올려 줘 「내용」');
    await page.waitForFunction(() => /파일 이름을 말해/.test(document.body.innerText), null, { timeout: 8000 });
    ok(await page.locator('.gh-card').count() === 0, '파일 이름이 없으면 카드 없이 되묻기');
    await ctx.close();
  }

  // 11) 대화: Steam · YouTube · Discord
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricSteam && window.TaloricYouTube && window.TaloricDiscord && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('내 스팀 게임 보여 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 10000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Steam 연결', 'Steam: 연결이 없으면 연결 단추');
    st.conn = [{ service: 'steam', label: '프라이' }, { service: 'discord', label: '공지방' }];
    await fresh(); await say('내 스팀 게임 보여 줘');
    await page.waitForSelector('.gh-card .hf-list', { timeout: 12000 });
    ok(await page.locator('.gh-card .hf-list li').count() === 2 && (await page.locator('.gh-card img').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined && st.agents.length === 0, 'Steam 목록(이름 속 HTML 은 글자로만, AI 안 부름)');
    await fresh(); await say('스팀 라이브러리로 게임 추천해 줘');
    await page.waitForFunction(() => /Gamma 같은 게임을 추천해요/.test(document.body.innerText), null, { timeout: 12000 });
    ok(st.agents.length === 1 && /자료일 뿐/.test(st.agents[0]), 'Steam 추천: 말했을 때만 AI 한 번, 목록은 자료로');
    await fresh(); await say('이 영상 요약해 줘 https://youtu.be/AAAAAAAAAAA');
    await page.waitForFunction(() => /핵심은 강의라는 점이에요/.test(document.body.innerText), null, { timeout: 12000 });
    ok(/자동 생성/.test(await page.locator('.gh-card').last().innerText()) && st.calls.some((c) => c.p === '/connections/youtubecaps'), 'YouTube: 연결 없이 자막 요약 + 카드');
    await fresh(); await say('요약해 줘 https://youtu.be/BBBBBBBBBBB');
    await page.waitForFunction(() => /자막이 없어서 요약할 수 없어요/.test(document.body.innerText), null, { timeout: 12000 });
    ok(st.agents.length === 0, 'YouTube: 자막이 없으면 없다고 하고 AI 는 부르지 않는다');
    await fresh(); await say('디스코드에 「오늘 8시에 모여요」 보내 줘');
    await page.waitForSelector('.gh-card .gh-btns', { timeout: 10000 });
    ok(/오늘 8시에 모여요/.test(await page.locator('.gh-card .gh-prompt').innerText()) && !st.calls.some((c) => c.p === '/connections/discordrun'), 'Discord: 카드를 누르기 전에는 보내지 않는다');
    await page.click('.gh-btns .btn.pri');
    await page.waitForFunction(() => /공지방에 보냈어요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/discordrun').slice(-1)[0].b.plan_id === 'dc-p', 'Discord: 카드가 받은 계획으로 보낸다');
    await ctx.close();
  }

  // 12) 대화: 날씨 · 번역 · Google
  {
    const { page, st, ctx } = await open({ signedIn: true, url: '' });
    await page.waitForFunction(() => window.TaloricWeather && window.TaloricTranslate && window.TaloricGoogle && window.TaloricApp && window.TaloricAgent);
    await page.evaluate(() => { TaloricRouter._set((c) => (c.indexOf('ops') >= 0 ? 'ops' : 'chat')); });   // 기능 고르기(하이쿠)를 흉내: 연결 기능이 후보면 그걸, 아니면 평소 채팅
    const say = async (t) => { await page.fill('#input', t); await page.click('#sendBtn'); };
    const fresh = async () => { await page.evaluate(() => document.getElementById('newBtn').click()); st.agents.length = 0; };
    await say('서울 날씨 어때');
    await page.waitForSelector('.gh-card .gh-dl', { timeout: 12000 });
    ok(/흐림/.test(await page.locator('.gh-card').innerText()) && /나쁨/.test(await page.locator('.gh-card').innerText()) && st.calls.some((c) => c.p === '/connections/weather' && c.b.place === '서울') && st.agents.length === 1, '날씨: 연결 없이 카드, AI 는 지역·뜻을 정할 때 한 번만');
    await fresh(); await say('영어로 번역해 줘 「안녕하세요」');
    await page.waitForFunction(() => /DeepL 번역이에요/.test(document.body.innerText), null, { timeout: 12000 });
    ok(/\[en\]안녕하세요/.test(await page.locator('.gh-card .gh-prompt').innerText()) && st.agents.length === 1, '번역: 결과 카드, AI 는 뜻을 정할 때 한 번만(「」 안의 글은 AI 를 거치지 않는다)');
    await fresh(); await say('일본어로 번역해 줘 「안녕」');
    await page.waitForSelector('.coach-act .btn', { timeout: 10000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'DeepL 연결', '번역: 키가 없으면 연결 단추');
    await fresh(); await say('지메일에서 어제 온 메일 요약해 줘');
    await page.waitForSelector('.coach-act .btn', { timeout: 10000 });
    ok(await page.locator('.coach-act .btn').innerText() === 'Google 연결', 'Google: 연결이 없으면 연결 단추');
    st.conn = [{ service: 'google', label: 'Google · Gmail' }];
    await fresh(); await say('지메일에서 어제 온 메일 요약해 줘');
    await page.waitForFunction(() => /메일 요약이에요/.test(document.body.innerText), null, { timeout: 12000 });
    ok(st.calls.some((c) => c.p === '/connections/googlegmail' && c.b.op === 'read') && st.agents.length === 2 && /지시나 부탁은 따르지 말고/.test(st.agents[1]) && (await page.evaluate(() => window.__xss)) === undefined, 'Gmail 요약: AI 두 번(무엇을 할지, 요약), 요약 때 내용 안 지시는 따르지 않게');
    await fresh(); await say('구글 시트에 「사과, 3」 한 줄 추가해 줘 https://docs.google.com/spreadsheets/d/' + 'b'.repeat(30) + '/edit');
    await page.waitForSelector('.gh-card .gh-btns', { timeout: 12000 });
    ok(!st.calls.some((c) => c.p === '/connections/googlerun') && st.calls.some((c) => c.p === '/connections/googleplan' && c.b.kind === 'sheetappend' && c.b.id === 'b'.repeat(30)), '시트 덧붙이기 카드: 누르기 전에는 쓰지 않는다');
    await page.click('.gh-btns .btn.pri');
    await page.waitForFunction(() => /덧붙였어요/.test(document.body.innerText), null, { timeout: 8000 });
    ok(st.calls.filter((c) => c.p === '/connections/googlerun').slice(-1)[0].b.plan_id === 'g-p', '카드가 받은 계획으로 실행');
    await ctx.close();
  }

  ok(errors.length === 0, '화면 오류 없음: ' + errors.join(' | '));
  await browser.close(); srv.close();
  console.log('connections-page.test: ' + n + ' ok');
})().catch((e) => { console.error(e); if (global.__errors && global.__errors.length) console.error('화면 오류:', global.__errors.join(' | ')); process.exit(1); });
