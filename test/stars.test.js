'use strict';
// 실행: node test/stars.test.js   (내 별자리 화면 쪽: 주제 뽑기 글, 별 자리 계산, 별 단추 누르기 흐름. 서버와 화면은 가짜)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
let signed = true, calls = [], server = null, agent = null;
globalThis.TaloricAuth = { state: () => ({ signedIn: signed }), token: async () => (signed ? 'tok.aaaaaaaaaaaaaaaaaaaaaaaa' : '') };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
globalThis.TaloricAgent = { complete: (p) => { calls.push({ ai: p }); return agent(p); } };
globalThis.fetch = async (url, init) => { calls.push({ url, init }); const r = server(url, init); return new Response(JSON.stringify(r.body), { status: r.status }); };

// ---- 아주 작은 가짜 화면 ----
function node(tag) {
  const e = { tag, children: [], attrs: {}, className: '', _t: '', hidden: false, disabled: false, parentNode: null, style: {} };
  e.classList = { toggle(c, on) { const s = new Set(e.className.split(' ').filter(Boolean)); if (on) s.add(c); else s.delete(c); e.className = [...s].join(' '); }, contains: (c) => e.className.split(' ').includes(c) };
  Object.defineProperty(e, 'textContent', { get() { return e._t + e.children.map((c) => c.textContent).join(''); }, set(v) { e._t = String(v); e.children.forEach((c) => { c.parentNode = null; }); e.children = []; } });
  Object.defineProperty(e, 'nextSibling', { get() { const i = e.parentNode ? e.parentNode.children.indexOf(e) : -1; return i >= 0 ? e.parentNode.children[i + 1] || null : null; } });
  e.appendChild = (c) => { c.parentNode = e; e.children.push(c); return c; };
  e.insertBefore = (c, ref) => { c.parentNode = e; const i = ref ? e.children.indexOf(ref) : -1; if (i < 0) e.children.push(c); else e.children.splice(i, 0, c); return c; };
  e.removeChild = (c) => { e.children = e.children.filter((x) => x !== c); c.parentNode = null; return c; };
  e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
  e.findAll = (cls) => { let out = []; for (const c of e.children) { const cs = c.className.split(' '); if (cls.split('.').filter(Boolean).every((k) => cs.includes(k))) out.push(c); out = out.concat(c.findAll(cls)); } return out; };
  e.querySelector = (sel) => e.findAll(sel.replace(/^\./, ''))[0] || null;
  return e;
}
globalThis.document = { createElement: node, createElementNS: (ns, t) => node(t), addEventListener() {}, removeEventListener() {} };
const S = require('../js/stars.js');
const settle = () => new Promise((r) => setTimeout(r, 20));

(async () => {
  // ---- 주제 뽑기 ----
  ok(S.parseTopic('{"topic":"마인크래프트 레드스톤","group":"게임"}').group === '게임', '정상');
  ok(S.parseTopic('```json\n{"topic":" 파이썬  반복문 ","group":"코딩"}\n```').topic === '파이썬 반복문', '코드 울타리와 공백');
  ok(S.parseTopic('{"topic":"가나다","group":"요리"}').group === '기타' && S.parseTopic('{"topic":"가나다"}').group === '기타', '모르는 묶음은 기타');
  ok(S.parseTopic('{"topic":"' + '가'.repeat(30) + '","group":"게임"}').topic.length === 14, '14자까지');
  ok(S.parseTopic('죄송하지만 도와드릴 수 없어요') === null && S.parseTopic('{"topic":5}') === null && S.parseTopic('{"topic":"<>"}') === null && S.parseTopic('{깨진') === null && S.parseTopic(null) === null, '모양이 이상하면 null');
  const pr = S.topicPrompt('레드스톤 타이머 만드는 법', '리피터를 이어 붙이면 돼요');
  ok(pr.includes('레드스톤 타이머 만드는 법') && pr.includes('게임|코딩') && pr.includes('JSON'), '묻는 글에 질문과 묶음 목록이 있다');
  // ---- 시간 ----
  const now = Date.parse('2026-12-07T12:00:00Z');
  ok(S.ago('2026-12-07T01:00:00Z', now) === '오늘' && S.ago('2026-12-06T11:00:00Z', now) === '어제' && S.ago('2026-12-04T00:00:00Z', now) === '3일 전' && S.ago('2026-11-20T00:00:00Z', now) === '2주 전' && S.ago('2026-09-01T00:00:00Z', now) === '3달 전' && S.ago('x', now) === '', '며칠 전');
  // ---- 걸러내기 ----
  const id1 = 'a0000001-0000-4000-8000-000000000000', id2 = 'a0000002-0000-4000-8000-000000000000', id3 = 'a0000003-0000-4000-8000-000000000000';
  ok(S.cleanStar(null) === null && S.cleanStar({ id: 'x', topic: 'a' }) === null && S.cleanStar({ id: id1, topic: 5 }) === null, '이상한 별은 null');
  const cs = S.cleanStar({ id: id1, topic: '가나', group: '??', count: 0, questions: ['a', 5, 'b', 'c', 'd'], last: 'x', evil: 1 });
  ok(cs.group === '기타' && cs.count === 1 && cs.questions.length === 3 && !('evil' in cs), '별 하나 다시 거르기');
  ok(S.edgesOf([[id1, id2, 0.9], [id1, 'zz'], 'x'], [{ id: id1 }, { id: id2 }]).length === 1, '없는 별로 가는 선은 뺀다');
  // ---- 자리 ----
  const mk = (id, g, created, count) => ({ id, group: g, created, count: count || 1 });
  const a = [mk(id1, '게임', '2026-01-01', 9), mk(id2, '게임', '2026-01-02', 1), mk(id3, '코딩', '2026-01-03', 2)];
  const L1 = S.layout(a, 900, 560), L2 = S.layout(a.concat([mk('a0000004-0000-4000-8000-000000000000', '게임', '2026-02-01', 20)]), 900, 560);
  ok(JSON.stringify(L1.pos[id1]) === JSON.stringify(L2.pos[id1]) && JSON.stringify(L1.pos[id2]) === JSON.stringify(L2.pos[id2]) && JSON.stringify(L1.pos[id3]) === JSON.stringify(L2.pos[id3]), '별이 늘거나 횟수가 바뀌어도 기존 별은 제자리');
  ok(L1.groups.length === 2 && L1.groups.map((g) => g.name).join() === '게임,코딩', '쓰는 묶음만 이름이 뜬다');
  const many = []; for (let i = 0; i < 200; i++) many.push(mk('b' + String(i).padStart(7, '0') + '-0000-4000-8000-000000000000', S.GROUPS[i % 9], '2026-01-01T00:00:' + String(i % 60).padStart(2, '0'), 1));
  for (const [W, H] of [[900, 560], [390, 700], [320, 480]]) { const L = S.layout(many, W, H); ok(many.every((s) => { const p = L.pos[s.id]; return p && p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H; }), '별 200개가 모두 창 안에 있다 ' + W + 'x' + H); }
  ok(S.layout([], 900, 560).groups.length === 0 && S.sizeOf(1) < S.sizeOf(9) && S.sizeOf(99) === S.sizeOf(9), '빈 하늘, 크기는 9번에서 멈춤');

  // ---- 단추 ----
  const star = { id: id1, topic: '마인크래프트 레드스톤', group: '게임', count: 1, questions: ['레드스톤 타이머 만드는 법'], last: '2026-12-07T00:00:00Z', created: '2026-12-07T00:00:00Z' };
  const makeBox = () => { const parent = node('div'), box = node('div'), note = node('span'); box.className = 'fb'; note.className = 'fb-note'; box.appendChild(node('button')); box.appendChild(note); parent.appendChild(box); return { parent, box, note }; };
  server = (url, init) => (init.method === 'POST' && /\/stars$/.test(url) ? { status: 201, body: { star, created: true, near: [{ id: id2, topic: '파이썬 반복문', group: '코딩', count: 3, score: 0.6 }] } } : { status: 200, body: { ok: true, gone: true } });
  agent = async () => '{"topic":"마인크래프트 레드스톤","group":"게임"}';
  let saves = 0; const ctx = { question: () => '레드스톤 타이머 만드는 법', save: () => { saves++; } };
  let { parent, box, note } = makeBox(), msg = { id: 'ans-1234', text: '리피터를 이어 붙이면 돼요', fb: {} };
  const btn = S.attach(box, msg, ctx);
  ok(btn && box.children[1] === btn && box.children[2] === note && btn.className.includes('star') && btn.attrs['aria-label'] === '내 별자리에 달기', '별 단추는 👍/👎 뒤, 안내 글 앞');
  ok(S.attach(box, msg, ctx) === null, '두 번 붙이지 않는다');
  btn.onclick(); await settle();
  const post = calls.find((c) => c.url && /\/stars$/.test(c.url));
  const body = JSON.parse(post.init.body);
  ok(post.url === 'https://k.test/stars' && body.topic === '마인크래프트 레드스톤' && body.group === '게임' && body.question === '레드스톤 타이머 만드는 법' && Object.keys(body).sort().join() === 'group,question,topic', '주제, 묶음, 질문만 보낸다');
  ok(post.init.headers.authorization.startsWith('Bearer tok.') && calls.find((c) => c.ai).ai.includes('레드스톤 타이머 만드는 법'), '로그인 토큰, Haiku 에는 질문');
  ok(msg.st === id1 && saves === 1 && btn.classList.contains('on') && btn.attrs['aria-pressed'] === 'true' && note.textContent === '별을 달았어요', '별 번호가 기록에 남고 단추가 눌린다');
  const mini = parent.findAll('cs-mini')[0];
  ok(mini && parent.children[1] === mini && mini.textContent.includes('마인크래프트 레드스톤') && mini.textContent.includes('질문 1번 · 게임') && mini.findAll('cs-map').length === 1, '답 아래에 작은 카드가 붙는다');
  mini.findAll('cs-x')[0].onclick();
  ok(parent.findAll('cs-mini').length === 0 && msg.st === id1, '카드를 닫아도 별은 그대로');
  btn.onclick(); await settle();
  const undo = calls.filter((c) => c.url && /\/undo$/.test(c.url))[0];
  ok(undo.url === 'https://k.test/stars/' + id1 + '/undo' && undo.init.method === 'POST' && msg.st === null && saves === 2 && !btn.classList.contains('on') && note.textContent === '별을 뺐어요', '다시 누르면 되돌린다');
  // 이미 단 답은 눌린 채로 보인다
  ({ box, note } = makeBox()); const m2 = { id: 'ans-5678', st: id1, fb: {} };
  ok(S.attach(box, m2, ctx).classList.contains('on'), '다시 열어도 눌린 표시');
  // Haiku 가 실패하면 질문 앞부분으로 달린다
  agent = async () => { throw new Error('x'); }; calls = [];
  ({ box, note } = makeBox()); const m3 = { id: 'ans-9999', fb: {} }, b3 = S.attach(box, m3, { question: () => '레드스톤으로 시계 회로 만들기 정말 궁금해요', save() {} });
  b3.onclick(); await settle();
  ok(JSON.parse(calls.find((c) => c.url && /\/stars$/.test(c.url)).init.body).topic === Array.from('레드스톤으로 시계 회로 만들기 정말 궁금해요').slice(0, 14).join(''), 'Haiku 실패: 질문의 앞 14자로 단다');
  // 서버가 거절하면 이유가 보인다
  server = () => ({ status: 429, body: { error: 'day', message: '오늘 달 수 있는 별을 다 썼어요.' } });
  ({ box, note } = makeBox()); const m4 = { id: 'ans-1111', fb: {} }, b4 = S.attach(box, m4, ctx);
  b4.onclick(); await settle();
  ok(m4.st === undefined && note.textContent === '오늘 달 수 있는 별을 다 썼어요.' && !b4.disabled && !b4.classList.contains('on'), '거절: 이유를 보여 주고 다시 누를 수 있다');
  // 질문을 못 찾으면 서버에 묻지 않는다
  calls = []; ({ box, note } = makeBox()); const b5 = S.attach(box, { id: 'ans-2222', fb: {} }, { question: () => '', save() {} });
  b5.onclick(); await settle();
  ok(calls.length === 0 && note.textContent === '질문을 찾지 못했어요', '질문이 없으면 아무것도 보내지 않는다');
  // 로그인 안 했으면 붙이지 않는다
  signed = false; ok(S.attach(makeBox().box, { id: 'ans-3333', fb: {} }, ctx) === null, '로그인 전에는 단추 없음'); signed = true;

  // ---- 흐린 별(다음 별) ----
  const sg = [{ id: id1, topic: '삼국 통일', group: '역사', count: 3, last: '2026-12-07' }, { id: id2, topic: '파이썬 반복문', group: '코딩', count: 2, last: '2026-12-06' }, { id: id3, topic: '레드스톤', group: '게임', count: 1, last: '2026-12-05' }];
  const gp = S.ghostPrompt(sg, ['임진왜란']);
  ok(gp.includes('삼국 통일(역사)') && gp.includes('JSON') && gp.includes('임진왜란') && gp.includes('이미 뺀'), '흐린 별 묻는 글: 내 별과 뺀 주제');
  ok(S.sigOf(sg) === S.sigOf(sg.slice().reverse()) && S.sigOf(sg) !== S.sigOf(sg.map((s) => Object.assign({}, s, { count: s.count + 1 }))), '지문: 순서와 상관없고 횟수가 바뀌면 달라진다');
  const raw = '```json\n[{"from":"삼국 통일","topic":"신라의 율령","group":"역사"},{"from":"파이썬 반복문","topic":"파이썬 반복문 문법","group":"코딩"},{"from":"없는 별","topic":"리스트 컴프리헨션","group":"코딩"},{"from":"삼국 통일","topic":"임진왜란","group":"역사"},{"topic":5},{"from":"x","topic":"<b>","group":"?"}]\n```';
  const pg = S.parseGhosts(raw, sg, ['임진왜란']);
  ok(pg.map((g) => g.topic).join() === '신라의 율령,리스트 컴프리헨션,b', '이미 있는 별(포함 포함)과 뺀 주제, 이상한 줄은 버린다: ' + pg.map((g) => g.topic));
  ok(pg[0].from === id1 && pg[1].from === id2 && pg[2].group === '기타', '길잡이 별: 이름이 맞으면 그 별, 아니면 같은 묶음의 별');
  ok(S.parseGhosts('모르겠어요', sg, []).length === 0 && S.parseGhosts('[깨짐', sg, []).length === 0 && S.parseGhosts(raw, [], []).length === 0, '모양이 이상하면 빈 목록');
  const kg = S.keepGhosts([pg[0], pg[1], { id: 'gh-1', topic: '삼국통일', group: '역사', from: id1 }, { id: 'gh-2', topic: '떠난 별', group: '역사', from: 'zz' }, null, { topic: 5 }], sg);
  ok(kg.length === 2 && kg.every((g) => g.id !== 'gh-1') && kg[0].topic === '신라의 율령', '진짜 별이 된 것·길잡이가 없는 것은 뺀다');
  const pos = { [id1]: [200, 200], [id2]: [600, 300] };
  const pl = S.placeGhosts(kg, pos, 900, 560), pl2 = S.placeGhosts(kg, pos, 900, 560);
  ok(JSON.stringify(pl) === JSON.stringify(pl2) && kg.every((g) => pl[g.id] && pl[g.id][0] >= 0 && pl[g.id][0] <= 900 && pl[g.id][1] >= 0 && pl[g.id][1] <= 560), '흐린 별 자리는 늘 같고 하늘 안');
  ok(kg.every((g) => Object.values(pos).every((p) => Math.abs(p[0] - pl[g.id][0]) > 34 || Math.abs(p[1] - pl[g.id][1]) > 34)), '진짜 별과 겹치지 않는다');

  // 흐린 별을 물어서 달면: 이름과 묶음을 그대로 쓰고 Haiku 는 부르지 않으며, 저장된 흐린 별은 사라진다
  const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  store['taloric.stars.ghost.v1'] = JSON.stringify({ sig: 'x', items: [{ id: 'gh-77', topic: '신라의 율령', group: '역사', from: id1 }, { id: 'gh-88', topic: '발해', group: '역사', from: id1 }], no: [] });
  calls = []; agent = async () => { throw new Error('부르면 안 돼요'); };
  server = (url, init) => ({ status: 201, body: { star: Object.assign({}, star, { topic: '신라의 율령', group: '역사' }), created: true, near: [] } });
  ({ parent, box, note } = makeBox());
  const bg = S.attach(box, { id: 'ans-7777', text: '율령은 법이에요', fb: {} }, { question: () => '신라의 율령 에 대해 더 알려줘', save() {} });
  bg.onclick(); await settle();
  const gb = JSON.parse(calls.find((c) => c.url && /\/stars$/.test(c.url)).init.body);
  ok(!calls.some((c) => c.ai) && gb.topic === '신라의 율령' && gb.group === '역사', '흐린 별 이름 그대로, AI 호출 없음');
  const left = JSON.parse(store['taloric.stars.ghost.v1']).items;
  ok(left.length === 1 && left[0].topic === '발해', '켜진 흐린 별만 저장에서 빠진다');
  ok(parent.findAll('cs-mini')[0].textContent.includes('흐린 별이 켜졌어요'), '작은 카드에 켜졌다고 보인다');
  delete globalThis.localStorage;
  console.log('stars client: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
