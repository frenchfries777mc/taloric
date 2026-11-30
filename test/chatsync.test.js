'use strict';
// 실행: node test/chatsync.test.js   (대화 계정 저장: 올릴 모양, 비밀 값 가리기, 합치기 규칙, 두 기기 맞추기, 지우기, 오프라인 재시도, 표 없음, 로그아웃)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const S = require('../js/chatsync.js');
const U1 = 'u1u1u1u1', U2 = 'u2u2u2u2';
const UUID = '11111111-1111-4111-8111-111111111111';

// ---- 시험용 가짜 서버: 서버 규칙(마지막 수정이 이김, 100개 한도, 메시지 200개)을 흉내 낸다 ----
function makeServer(o) {
  const srv = { rows: {}, missing: !!(o && o.missing), offline: false, calls: [], limit: 100 };
  srv.of = (u) => (srv.rows[u] = srv.rows[u] || {});
  srv.client = (uid) => ({
    from() {
      const q = { op: 'select', f: [] };
      const b = {
        select() { return b; }, limit() { return b; },
        in(k, v) { q.f.push((r) => v.indexOf(r[k]) >= 0); return b; },
        eq(k, v) { q.f.push((r) => r[k] === v); return b; },
        lte(k, v) { q.f.push((r) => r[k] <= v); return b; },
        delete() { q.op = 'delete'; return b; },
        then(res, rej) {
          return new Promise((resolve, reject) => setImmediate(() => {
            if (srv.offline) return reject(new Error('network'));
            srv.calls.push(q.op);
            if (srv.missing) return resolve({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.taloric_chats' in the schema cache" } });
            const rows = srv.of(uid), hit = Object.keys(rows).filter((id) => q.f.every((f) => f(rows[id])));
            if (q.op === 'delete') { hit.forEach((id) => delete rows[id]); return resolve({ data: null, error: null }); }
            resolve({ data: hit.map((id) => Object.assign({}, rows[id])), error: null });
          })).then(res, rej);
        }
      };
      return b;
    },
    rpc(name, a) {
      return new Promise((resolve, reject) => setImmediate(() => {
        if (srv.offline) return reject(new Error('network'));
        srv.calls.push('rpc');
        if (srv.missing) return resolve({ data: null, error: { code: 'PGRST202', message: 'function not found' } });
        if (!Array.isArray(a.p_messages) || a.p_messages.length > 200) return resolve({ data: null, error: { code: 'P0001', message: 'taloric_chat_msgs' } });
        const rows = srv.of(uid), cur = rows[a.p_id];
        if (cur && cur.updated_ms > a.p_updated) return resolve({ data: 'stale', error: null });
        rows[a.p_id] = { id: a.p_id, kind: a.p_kind, project_id: a.p_project, title: a.p_title, updated_ms: a.p_updated, messages: JSON.parse(JSON.stringify(a.p_messages)) };
        const order = Object.keys(rows).sort((x, y) => rows[y].updated_ms - rows[x].updated_ms);
        order.slice(srv.limit).forEach((id) => delete rows[id]);
        resolve({ data: rows[a.p_id] ? 'ok' : 'pruned', error: null });
      }));
    }
  });
  return srv;
}

// ---- 시험용 기기: 화면 대신 convos 배열과 저장소(localStorage 모양)를 가진다 ----
function makeDevice(srv, uid, convos) {
  const d = { convos: convos || [], active: null, busy: false, timers: [], mem: {} };
  const store = { getItem: (k) => (k in d.mem ? d.mem[k] : null), setItem: (k, v) => { d.mem[k] = String(v); }, removeItem: (k) => { delete d.mem[k]; } };
  const host = {
    list: () => d.convos,
    apply(ch) {
      const skipped = [];
      (ch.upsert || []).forEach((raw) => {
        const cur = d.convos.filter((c) => c.id === raw.id)[0];
        if (cur && cur.id === d.active && d.busy) { skipped.push(raw.id); return; }
        const m = raw.messages.map((x) => ({ role: x.role, text: x.text, ts: x.ts, sources: x.sources, goalId: x.goalId }));
        if (cur) { cur.title = raw.title; cur.updated = raw.updated; cur.messages = S.mergeMessages(cur.messages, m); cur.projectId = raw.projectId; cur.meeting = raw.meeting; }
        else d.convos.push({ id: raw.id, title: raw.title, updated: raw.updated, messages: m, projectId: raw.projectId, meeting: raw.meeting });
      });
      (ch.drop || []).forEach((id) => { if (id === d.active && !ch.force) { skipped.push(id); return; } d.convos = d.convos.filter((c) => c.id !== id); });
      return skipped;
    }
  };
  d.eng = S.create({ host, store, client: () => Promise.resolve(srv.client(uid)), now: () => d.clock(), setTimeout: (f, ms) => { const t = { f, ms, on: true }; d.timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.on = false; } });
  d.clock = () => Date.now();
  // 가짜 시계의 타이머를 한 번에 돌린다(디바운스와 재시도)
  d.fire = async () => { const ts = d.timers.filter((t) => t.on); d.timers = []; for (const t of ts) { t.on = false; t.f(); } await d.eng.whenIdle(); await d.eng.whenIdle(); };
  d.sync = async () => { d.eng.refresh(0); await d.eng.whenIdle(); await d.eng.whenIdle(); };
  return d;
}
const conv = (id, updated, texts, extra) => Object.assign({ id, title: '대화 ' + id, updated, memN: 0, messages: texts.map((t, i) => ({ role: i % 2 ? 'bot' : 'user', text: t, ts: updated - 100 + i })) }, extra || {});
const ids = (d) => d.convos.map((c) => c.id).sort();

(async () => {
  // ---- 올릴 모양 ----
  const rich = conv('conv-rich-01', 5000, ['안녕', '답이에요'], { projectId: UUID });
  rich.messages[0].files = [{ name: '비밀.txt', kind: 'text' }];
  Object.assign(rich.messages[1], { docs: [{ name: 'a.md', text: 'x'.repeat(5000) }], snd: [{ x: 1 }], evidence: { v: 1 }, fb: { vote: 1 }, id: 'ansid1234', ba: 1, act: 1, memN: 3,
    sources: [{ title: '글', url: 'https://frenchfries777.com/a', license: 'CC', kind: 'site', extra: 'x' }], goalId: UUID });
  const row = S.rowOf(rich);
  ok(row.id === 'conv-rich-01' && row.kind === 'project' && row.project === UUID && row.updated === 5000 && row.messages.length === 2, '프로젝트 대화는 종류와 프로젝트 번호가 붙는다');
  const keys = row.messages.map((m) => Object.keys(m).sort().join());
  ok(keys[0] === 'role,text,ts' && keys[1] === 'goalId,role,sources,text,ts', '올리는 칸: ' + keys.join(' | '));
  ok(!JSON.stringify(row).match(/비밀\.txt|a\.md|snd|evidence|fb|ansid1234|"act"|"ba"|extra/), '파일 이름, 파일·소리 카드, 근거, 평가, 내부 표시는 올리지 않는다');
  ok(row.messages[1].sources[0].url === 'https://frenchfries777.com/a' && row.messages[1].sources[0].kind === 'site', '출처는 그대로');
  ok(S.rowOf(Object.assign({}, rich, { meeting: true, projectId: UUID })).kind === 'meeting', 'AI 회의 대화');
  ok(S.rowOf(conv('conv-plain-01', 9, ['a'])).kind === 'chat' && S.rowOf(conv('conv-plain-01', 9, ['a'])).project === null, '일반 대화');
  ok(S.rowOf(conv('conv-bad-pid-1', 9, ['a'], { projectId: 'not-a-uuid' })).kind === 'chat', '이상한 프로젝트 번호는 일반 대화로');
  ok(S.rowOf(conv('x', 9, ['a'])) === null && S.rowOf(conv('has space id', 9, ['a'])) === null, '서버가 못 받는 번호는 올리지 않는다');
  ok(S.rowOf(conv('conv-empty-01', 9, [])) === null && S.rowOf(null) === null, '빈 대화는 올리지 않는다');
  ok(S.rowOf(conv('conv-zero-001', 0, ['a'])).updated === 1, '수정 시각 0 은 1 로(서버는 0 을 거절한다)');
  const long = S.rowOf(conv('conv-long-001', 9, ['가'.repeat(9000)]));
  ok(long.messages[0].text.length === 4000, '글은 4,000자까지');
  const many = S.rowOf(conv('conv-many-001', 9, Array.from({ length: 300 }, (_, i) => 'm' + i)));
  ok(many.messages.length === 200 && many.messages[199].text === 'm299' && many.messages[0].text === 'm100', '메시지는 최근 200개');
  const big = S.rowOf(conv('conv-huge-001', 9, Array.from({ length: 200 }, () => '가'.repeat(4000))));
  ok(new TextEncoder().encode(JSON.stringify(big.messages)).length <= 262144 - 4096 + 10 && big.messages.length > 20 && big.messages.length < 200, '256KB 가 넘으면 오래된 말부터 뺀다: ' + big.messages.length);
  ok(big.messages[big.messages.length - 1].text.length === 4000, '가장 최근 말은 남는다');
  // 비밀 값 가리기
  ok(S.redact('키는 sk-abcdefghijklmnopqrstuvwx 입니다') === '키는 [비밀 값] 입니다', 'sk 키');
  ok(S.redact('ghp_abcdefghijklmnopqrstuv1234') === '[비밀 값]' && S.redact('AIzaSyabcdefghijklmnopqrstuv') === '[비밀 값]', 'ghp, AIza');
  ok(S.redact('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop') === '[비밀 값]', 'JWT');
  ok(S.redact('a'.repeat(5) + 'f'.repeat(40)).indexOf('[비밀 값]') >= 0, '긴 16진수');
  ok(S.redact('안녕하세요, 2024년 5월에 만나요. https://ko.wikipedia.org/wiki/세종대왕') === '안녕하세요, 2024년 5월에 만나요. https://ko.wikipedia.org/wiki/세종대왕', '평범한 글은 그대로');
  const red = S.rowOf(conv('conv-secret-01', 9, ['내 키 sk-abcdefghijklmnopqrstuvwx 야']));
  ok(red.messages[0].text === '내 키 [비밀 값] 야', '올릴 때 가려진다');

  // ---- 합치기 ----
  const local = [{ role: 'user', text: 'a', ts: 10 }, { role: 'bot', text: 'b', ts: 11, docs: [{ name: 'f' }], fb: { vote: 1 } }];
  const merged = S.mergeMessages(local, [{ role: 'user', text: 'a', ts: 10 }, { role: 'bot', text: 'b [비밀 값]', ts: 11 }, { role: 'user', text: 'c', ts: 12 }]);
  ok(merged[0] === local[0] && merged[1] === local[1] && merged[1].docs && merged[1].fb, '같은 말(역할+시각)은 이 기기의 객체를 그대로 쓴다(카드와 평가를 잃지 않는다)');
  ok(merged.length === 3 && merged[2].text === 'c', '새 말은 받는다');
  ok(S.mergeMessages([{ role: 'user', text: 'x', ts: 0 }], [{ role: 'user', text: 'x', ts: 0 }])[0].text === 'x', '시각이 없는 말도 안전');
  ok(S.mergeMessages(null, null).length === 0, 'null 도 안전');

  // ---- 계획 ----
  const L = (id, u) => conv(id, u, ['a']);
  const st0 = () => ({ s: {}, d: {}, c: 0 });
  let p = S.plan([L('conv-aaaaaa', 100)], [{ id: 'conv-bbbbbb', updated_ms: 50 }], st0(), {}, U1);
  ok(p.push.join() === 'conv-aaaaaa' && p.pull.join() === 'conv-bbbbbb' && p.drop.length === 0, '처음 로그인: 이 기기 것은 올리고 서버 것은 받는다(합치기)');
  p = S.plan([L('conv-aaaaaa', 100)], [{ id: 'conv-aaaaaa', updated_ms: 200 }], st0(), {}, U1);
  ok(p.pull.join() === 'conv-aaaaaa' && !p.push.length, '서버가 더 새로우면 받는다');
  p = S.plan([L('conv-aaaaaa', 300)], [{ id: 'conv-aaaaaa', updated_ms: 200 }], st0(), {}, U1);
  ok(p.push.join() === 'conv-aaaaaa' && !p.pull.length, '이 기기가 더 새로우면 올린다');
  p = S.plan([L('conv-aaaaaa', 200)], [{ id: 'conv-aaaaaa', updated_ms: 200 }], st0(), {}, U1);
  ok(!p.push.length && !p.pull.length && p.same['conv-aaaaaa'] === 200, '같으면 아무것도 안 한다');
  p = S.plan([L('conv-aaaaaa', 100)], [], { s: { 'conv-aaaaaa': 100 }, d: {}, c: 0 }, {}, U1);
  ok(p.drop.join() === 'conv-aaaaaa' && !p.push.length, '올렸던 것이 서버에서 사라졌으면 이 기기에서도 치운다');
  p = S.plan([L('conv-aaaaaa', 150)], [], { s: { 'conv-aaaaaa': 100 }, d: {}, c: 0 }, {}, U1);
  ok(p.push.join() === 'conv-aaaaaa' && !p.drop.length, '지워진 뒤에 이 기기에서 고쳤으면 다시 올린다(마지막 수정이 이긴다)');
  p = S.plan([], [{ id: 'conv-aaaaaa', updated_ms: 100 }], { s: {}, d: { 'conv-aaaaaa': 5 }, c: 0 }, {}, U1);
  ok(!p.pull.length, '이 기기에서 지우고 서버에서 아직 못 지운 것은 다시 받지 않는다');
  p = S.plan([], [{ id: 'conv-aaaaaa', updated_ms: 100 }, { id: 'conv-bbbbbb', updated_ms: 900 }], { s: {}, d: {}, c: 500 }, {}, U1);
  ok(p.pull.join() === 'conv-bbbbbb', '전부 지운 시각 이전 것은 받지 않고 이후 것은 받는다');
  p = S.plan([L('conv-aaaaaa', 100)], [], st0(), { 'conv-aaaaaa': U2 }, U1);
  ok(!p.push.length, '다른 계정 것으로 표시된 대화는 올리지 않는다');
  p = S.plan([L('conv-aaaaaa', 100)], [], st0(), { 'conv-aaaaaa': U1 }, U1);
  ok(p.push.join() === 'conv-aaaaaa', '내 계정 표시는 올린다');
  p = S.plan([conv('conv-empty-01', 100, [])], [], st0(), {}, U1);
  ok(!p.push.length && !p.drop.length, '빈 대화는 무시');

  // ---- 두 기기 ----
  {
    const srv = makeServer();
    // 기기 A: 로그인 전부터 쓰던 대화 2개(브라우저에만 있던 것)
    const A = makeDevice(srv, U1, [conv('conv-a-000001', 1000, ['안녕', '반가워요']), conv('conv-a-000002', 2000, ['둘째'], { meeting: true })]);
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    ok(Object.keys(srv.of(U1)).length === 2, '처음 로그인하면 이 브라우저 대화가 계정으로 합쳐진다');
    ok(ids(A).join() === 'conv-a-000001,conv-a-000002', '올리기 전에도 후에도 이 기기 것은 그대로');
    ok(srv.of(U1)['conv-a-000002'].kind === 'meeting', '회의 종류');
    ok(A.eng.state().st.s['conv-a-000001'] === 1000, '올린 시각을 기기에 적어 둔다');
    // 기기 B: 비어 있음 -> 받아 온다. 한 번 더 맞춰도 겹치지 않는다
    const B = makeDevice(srv, U1, []);
    B.eng.start(U1); await B.eng.whenIdle(); await B.eng.whenIdle();
    ok(ids(B).join() === 'conv-a-000001,conv-a-000002', '새 기기는 계정 대화를 받아 온다');
    ok(B.convos.filter((c) => c.id === 'conv-a-000002')[0].meeting === true && B.convos[0].messages.length >= 1, '종류와 메시지도 받는다');
    await B.sync(); await B.sync();
    ok(B.convos.length === 2 && Object.keys(srv.of(U1)).length === 2, '다시 맞춰도 겹치지 않는다');
    // A 에서 이어 쓰기 -> 디바운스 -> B 가 받아 간다
    const c1 = A.convos.filter((c) => c.id === 'conv-a-000001')[0];
    c1.messages.push({ role: 'user', text: '또 물어볼게요', ts: 3001 }); c1.updated = 3001;
    A.eng.dirty(); ok(A.timers.some((t) => t.on), '고치면 디바운스 타이머가 걸린다(바로 올리지 않는다)');
    const before = srv.calls.length; await A.fire();
    ok(srv.of(U1)['conv-a-000001'].messages.length === 3 && srv.of(U1)['conv-a-000001'].updated_ms === 3001, '조금 뒤 서버에 올라간다');
    ok(srv.calls.filter((x) => x === 'rpc').length >= 3 && srv.calls.length - before <= 3, '고친 대화 하나만 올린다(목록 전체를 다시 올리지 않는다): ' + (srv.calls.length - before));
    await B.sync();
    ok(B.convos.filter((c) => c.id === 'conv-a-000001')[0].messages.length === 3, '다른 기기가 새 말을 받는다');
    // 충돌: B 가 오래된 상태에서 고쳐도 서버의 더 새로운 쪽이 이긴다(stale 이면 받아 온다)
    const cb = B.convos.filter((c) => c.id === 'conv-a-000001')[0];
    cb.messages.push({ role: 'user', text: 'B에서 쓴 말', ts: 3500 }); cb.updated = 3500;
    const ca = A.convos.filter((c) => c.id === 'conv-a-000001')[0];
    ca.messages.push({ role: 'user', text: 'A에서 더 나중에 쓴 말', ts: 4000 }); ca.updated = 4000;
    A.eng.dirty(); await A.fire();
    B.eng.dirty(); await B.fire(); await B.sync();
    const sv = srv.of(U1)['conv-a-000001'];
    ok(sv.updated_ms === 4000 && sv.messages.some((m) => m.text.indexOf('A에서') === 0) && !sv.messages.some((m) => m.text.indexOf('B에서') === 0), '마지막 수정이 이긴다(더 오래된 쪽이 덮어쓰지 못한다)');
    ok(B.convos.filter((c) => c.id === 'conv-a-000001')[0].updated === 4000, '진 쪽은 이긴 쪽을 받는다');
    // 한 대화 지우기: 서버에서도, 다른 기기에서도 사라진다
    A.convos = A.convos.filter((c) => c.id !== 'conv-a-000002'); A.eng.removed('conv-a-000002'); await A.fire();
    ok(!srv.of(U1)['conv-a-000002'] && srv.of(U1)['conv-a-000001'], '하나만 지운다');
    await B.sync();
    ok(ids(B).join() === 'conv-a-000001', '다른 기기에서도 사라진다');
    ok(!('conv-a-000002' in A.eng.state().st.d), '지운 기록은 서버에서 지워진 뒤 정리된다');
    // 지운 뒤 다른 기기에서 고쳤다면 되살아난다(마지막 수정이 이긴다)
    const cb2 = B.convos.filter((c) => c.id === 'conv-a-000001')[0];
    cb2.messages.push({ role: 'user', text: '지우기 전에 B가 또 씀', ts: 9000 }); cb2.updated = 9000;
    B.eng.dirty(); await B.fire();
    A.clock = () => 5000;   // A 가 지운 시각(5000)보다 B 가 나중에(9000) 고쳤다
    A.convos = A.convos.filter((c) => c.id !== 'conv-a-000001'); A.eng.removed('conv-a-000001'); await A.fire();
    A.clock = () => Date.now();
    ok(srv.of(U1)['conv-a-000001'] && srv.of(U1)['conv-a-000001'].updated_ms === 9000, '지운 시각 뒤에 고쳐진 대화는 서버에서 지워지지 않는다');
    await A.sync();
    ok(ids(A).join() === 'conv-a-000001', '지운 기기도 더 새로운 대화는 다시 받는다');
    // 모든 대화 지우기
    const c3 = conv('conv-b-000003', 9500, ['셋']); B.convos.push(c3); B.eng.dirty(); await B.fire();
    ok(Object.keys(srv.of(U1)).length === 2, '대화 2개가 서버에 있다');
    B.convos = []; B.eng.cleared(); await B.fire();
    ok(Object.keys(srv.of(U1)).length === 0, '모든 대화 지우기는 서버에서도 지운다');
    await A.sync();
    ok(A.convos.length === 0, '다른 기기에서도 모두 사라진다');
    B.convos.push(conv('conv-b-000004', Date.now() + 1, ['지운 뒤 새 대화'])); B.eng.dirty(); await B.fire();
    ok(Object.keys(srv.of(U1)).length === 1, '지운 뒤에 만든 대화는 정상으로 올라간다');
  }

  // ---- 오프라인: 올리지 못해도 이 기기 대화는 그대로, 돌아오면 올라간다 ----
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-off-0001', 100, ['처음'])]);
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    ok(Object.keys(srv.of(U1)).length === 1, '먼저 한 번 맞춘다');
    srv.offline = true;
    const c = A.convos[0]; c.messages.push({ role: 'user', text: '오프라인에서 쓴 말', ts: 200 }); c.updated = 200;
    A.eng.dirty(); await A.fire();
    ok(srv.of(U1)['conv-off-0001'].updated_ms === 100 && A.convos[0].messages.length === 2, '못 올려도 이 기기 대화는 그대로');
    ok(A.timers.some((t) => t.on && t.ms >= 5000), '재시도가 예약된다(5초 이상 간격): ' + A.timers.map((t) => t.ms));
    A.convos.push(conv('conv-off-0002', 300, ['또 새 대화'])); A.eng.dirty(); await A.fire();
    srv.offline = false;
    await A.fire();
    ok(srv.of(U1)['conv-off-0001'].updated_ms === 200 && srv.of(U1)['conv-off-0002'], '인터넷이 돌아오면 쌓인 것이 올라간다');
    // 오프라인에서 지운 것도 나중에 서버에서 지운다
    srv.offline = true; A.convos = A.convos.filter((x) => x.id !== 'conv-off-0002'); A.eng.removed('conv-off-0002'); await A.fire();
    ok(srv.of(U1)['conv-off-0002'], '오프라인에서는 서버에 남아 있다');
    ok(JSON.parse(A.mem['taloric.v1.sync.' + U1]).d['conv-off-0002'] > 0, '지울 것을 기기에 적어 둔다(새로 고침해도 남는다)');
    srv.offline = false; await A.fire();
    ok(!srv.of(U1)['conv-off-0002'], '돌아오면 지워진다');
  }

  // ---- 로그인하지 않았을 때와 표가 없을 때: 서버에 아무것도 하지 않는다 ----
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-out-0001', 100, ['로그인 안 한 대화'])]);
    A.eng.dirty(); A.eng.removed('conv-out-0001'); A.eng.cleared(); A.eng.refresh(0); await A.fire();
    ok(srv.calls.length === 0 && A.convos.length === 1, '로그인 전에는 서버에 아무 요청도 가지 않는다');
    ok(Object.keys(A.mem).length === 0, '기기에도 맞춤 기록을 만들지 않는다');
    S.dirty(); S.removed('x'); S.cleared(); ok(true, '화면 쪽 창구는 붙지 않았을 때 아무 일도 안 한다');
    const m = makeServer({ missing: true });
    const M = makeDevice(m, U1, [conv('conv-miss-001', 100, ['표 없음'])]);
    M.eng.start(U1); await M.eng.whenIdle(); await M.eng.whenIdle();
    const calls0 = m.calls.length;
    M.convos[0].updated = 200; M.eng.dirty(); await M.fire(); M.eng.removed('conv-miss-001'); await M.fire();
    ok(calls0 === 1 && m.calls.length === 1, '표가 없으면 확인 한 번뿐이고 더는 부르지 않는다(SQL 적용 전에는 지금과 똑같다): ' + m.calls.length);
    ok(M.convos.length === 1 && M.convos[0].messages.length === 1, '이 브라우저 대화는 그대로');
    const t = makeDevice(makeServer(), U1, []);
    const srv2 = makeServer(); srv2.offline = true;
    const T = makeDevice(srv2, U1, [conv('conv-net-0001', 100, ['x'])]);
    T.eng.start(U1); await T.eng.whenIdle(); await T.eng.whenIdle();
    ok(T.convos.length === 1 && T.timers.some((x) => x.on), '네트워크 오류로 확인을 못 해도 대화는 그대로이고 다시 시도한다');
    srv2.offline = false; await T.fire(); await T.fire();
    ok(Object.keys(srv2.of(U1)).length === 1, '돌아오면 올라간다');
  }

  // ---- 지금 답을 쓰는 대화는 건드리지 않는다 ----
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-act-0001', 100, ['처음'])]);
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    const B = makeDevice(srv, U1, []); B.eng.start(U1); await B.eng.whenIdle(); await B.eng.whenIdle();
    B.convos[0].messages.push({ role: 'user', text: 'B의 새 말', ts: 500 }); B.convos[0].updated = 500; B.eng.dirty(); await B.fire();
    A.active = 'conv-act-0001'; A.busy = true;
    await A.sync();
    ok(A.convos[0].messages.length === 1 && A.eng.state().st.s['conv-act-0001'] === 100, '답을 쓰는 중인 대화는 건너뛰고, 올린 시각도 바꾸지 않는다');
    A.busy = false; await A.sync();
    ok(A.convos[0].messages.length === 2 && A.eng.state().st.s['conv-act-0001'] === 500, '끝나면 받는다');
    // 서버에서 사라진 대화도 지금 보는 중이면 치우지 않는다
    delete srv.of(U1)['conv-act-0001']; A.active = 'conv-act-0001';
    await A.sync(); ok(A.convos.length === 1, '보는 중인 대화는 치우지 않는다');
    A.active = null; await A.sync(); ok(A.convos.length === 0, '다른 대화로 옮기면 치운다');
  }

  // ---- 서버가 안 받는 대화는 건너뛰고 나머지는 계속 올린다 ----
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-bad-0001', 100, ['a']), conv('conv-ok-00001', 200, ['b'])]);
    const orig = srv.client(U1).rpc; const cl = srv.client(U1);
    const wrapped = (uid) => { const c = srv.client(uid); const r = c.rpc; c.rpc = (nm, a) => (a.p_id === 'conv-bad-0001' ? Promise.resolve({ data: null, error: { code: 'P0001', message: 'taloric_chat_size' } }) : r(nm, a)); return c; };
    A.eng = S.create({ host: { list: () => A.convos, apply: () => [] }, store: { getItem: () => null, setItem() {}, removeItem() {} }, client: () => Promise.resolve(wrapped(U1)), setTimeout: (f, ms) => { const t = { f, ms, on: true }; A.timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.on = false; } });
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    ok(!srv.of(U1)['conv-bad-0001'] && srv.of(U1)['conv-ok-00001'], '규칙에 안 맞는 대화 하나가 다른 대화의 저장을 막지 않는다');
    ok(!A.timers.some((t) => t.on && t.ms >= 5000), '그 오류로는 계속 재시도하지 않는다');
  }

  // ---- 로그아웃: 올라간 것만 이 기기에서 치우고, 서버 것은 그대로, 못 올린 것은 그 계정 것으로 표시 ----
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-lo-00001', 100, ['올라간 대화']), conv('conv-lo-00002', 200, ['곧 올릴 대화'])]);
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    A.convos.push(conv('conv-lo-00003', 300, ['끊기기 직전에 쓴 대화']));
    srv.offline = true;
    let outCalled = 0;
    const AUTH = { logout: () => { outCalled++; A.eng.stop(); return Promise.resolve(); } };   // 실제로는 로그아웃 이벤트가 stop 을 부른다
    await A.eng.logout(AUTH, 50);
    ok(outCalled === 1, '로그아웃은 한 번');
    ok(ids(A).join() === 'conv-lo-00003', '올라간 대화는 이 기기에서 치우고, 못 올린 대화는 남긴다: ' + ids(A));
    ok(Object.keys(srv.of(U1)).length === 2, '서버 것은 그대로');
    const own = JSON.parse(A.mem['taloric.v1.sync.own']);
    ok(own['conv-lo-00003'] === U1 && !own['conv-lo-00001'], '남은 대화는 그 계정 것으로 표시된다');
    ok(!('taloric.v1.sync.' + U1 in A.mem), '맞춤 기록은 지운다');
    // 같은 브라우저에서 다른 사람이 로그인해도 남은 대화는 그 사람 계정으로 올라가지 않는다
    srv.offline = false;
    const store = A.mem; const hostConvos = A.convos;
    const eng2 = S.create({ host: { list: () => hostConvos, apply: () => [] }, store: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }, client: () => Promise.resolve(srv.client(U2)), setTimeout: () => ({}), clearTimeout: () => {} });
    eng2.start(U2); await eng2.whenIdle(); await eng2.whenIdle();
    ok(Object.keys(srv.of(U2)).length === 0, '다른 계정으로 로그인해도 이전 사람의 대화는 올라가지 않는다');
    // 같은 사람이 다시 로그인하면 올라간다
    const eng1 = S.create({ host: { list: () => hostConvos, apply: () => [] }, store: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }, client: () => Promise.resolve(srv.client(U1)), setTimeout: () => ({}), clearTimeout: () => {} });
    eng1.start(U1); await eng1.whenIdle(); await eng1.whenIdle();
    ok(srv.of(U1)['conv-lo-00003'], '같은 사람이 다시 로그인하면 남은 대화가 올라간다');
  }
  // 올리고 나서(디바운스가 아직 안 돈 상태) 로그아웃하면 먼저 올리고 치운다
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-lo-10001', 100, ['처음'])]);
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    A.convos[0].messages.push({ role: 'user', text: '방금 쓴 말', ts: 150 }); A.convos[0].updated = 150; A.eng.dirty();
    await A.eng.logout({ logout: () => { A.eng.stop(); return Promise.resolve(); } }, 2000);
    ok(srv.of(U1)['conv-lo-10001'].updated_ms === 150 && A.convos.length === 0, '로그아웃 전에 방금 쓴 말까지 올리고 나서 치운다');
  }
  // 세션 만료로 끊긴 경우(명시적 로그아웃이 아님): 치우지는 않고 그 계정 것으로 표시만
  {
    const srv = makeServer();
    const A = makeDevice(srv, U1, [conv('conv-ex-00001', 100, ['x'])]);
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    A.eng.stop();
    ok(A.convos.length === 1 && JSON.parse(A.mem['taloric.v1.sync.own'])['conv-ex-00001'] === U1, '세션이 끊기면 대화는 남기고 계정 표시만 한다');
    A.eng.dirty(); A.eng.removed('conv-ex-00001'); A.eng.refresh(0); await A.fire();
    ok(srv.calls.length === srv.calls.length && Object.keys(srv.of(U1)).length === 1, '끊긴 뒤에는 서버를 건드리지 않는다');
  }

  // ---- 한도: 서버가 100개를 넘기면 오래된 것부터 지우고, 이 기기는 따라 치운다 ----
  {
    const srv = makeServer(); srv.limit = 3;
    const A = makeDevice(srv, U1, [1, 2, 3].map((i) => conv('conv-lim-0000' + i, i * 100, ['x' + i])));
    A.eng.start(U1); await A.eng.whenIdle(); await A.eng.whenIdle();
    A.convos.push(conv('conv-lim-00004', 400, ['new'])); A.eng.dirty(); await A.fire();
    ok(Object.keys(srv.of(U1)).sort().join() === 'conv-lim-00002,conv-lim-00003,conv-lim-00004', '서버는 가장 오래 고친 대화부터 정리한다');
    await A.sync();
    ok(ids(A).join() === 'conv-lim-00002,conv-lim-00003,conv-lim-00004', '이 기기도 같은 대화만 남는다');
  }

  // ---- 서버에서 온 글은 화면이 다시 거른다(여기서는 날것 모양만 확인) ----
  const raw = S.rawOf({ id: 'conv-raw-0001', kind: 'project', project_id: UUID, title: 't', updated_ms: '123', messages: [{ role: 'user', text: 'x', ts: 1 }] });
  ok(raw.projectId === UUID && raw.updated === 123 && raw.meeting === undefined && raw.messages.length === 1, '서버 행을 화면 모양으로');
  ok(S.rawOf({ id: 'conv-raw-0002', kind: 'meeting', title: null, updated_ms: 5, messages: null }).meeting === true && S.rawOf({ id: 'conv-raw-0002', kind: 'chat', messages: [] }).title === '새 대화', '회의와 빈 값');

  // 내 기록 코치 답(co)은 서버에 올리지 않는다: 글자 대신 자리표시, 숫자는 안 나간다
  const co = S.rowOf(conv('conv-coach-001', 5, ['실버까지 몇 판 남았어?', '랭크전은 골드까지 38점 남았어요']));
  const cc = conv('conv-coach-001', 5, ['실버까지 몇 판 남았어?', '랭크전은 골드까지 38점 남았어요']); cc.messages[1].co = 1;
  const cr = S.rowOf(cc);
  ok(co.messages[1].text.includes('38점') && !cr.messages[1].text.includes('38점') && /이 기기에만/.test(cr.messages[1].text) && cr.messages[0].text === '실버까지 몇 판 남았어?', '코치 답은 서버로 올리지 않는다');
  console.log('ok: chatsync ' + n + ' checks');
})().catch((e) => { console.error(e); process.exit(1); });
