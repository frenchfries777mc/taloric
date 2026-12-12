'use strict';
// 실행: node test/google.test.js   (바깥에 접속하지 않는다) Google 말 알아보기(js/google.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const G = require('../js/google.js'), Ops = globalThis.TaloricOps;
const yes = ['지메일에서 어제 온 메일 요약해 줘', 'Gmail 안 읽은 메일 보여 줘', '받은 메일 검색해 줘 회의', '메일함에서 홍길동 메일 찾아 줘', '드라이브에서 기획서 찾아 줘', '구글 드라이브에 뭐 있어?', '내 드라이브에서 발표 자료 찾아줘', '구글 문서 읽어 줘 https://docs.google.com/document/d/' + 'a'.repeat(30) + '/edit', '스프레드시트 읽어 줘', '구글 시트에 「사과, 3」 한 줄 추가해 줘', 'https://docs.google.com/spreadsheets/d/' + 'b'.repeat(30) + '/edit 내용 알려 줘', '구글 독스에 오늘 한 일 덧붙여 줘 「운동」'];
yes.push('내 구글 드라이브에 아무 txt파일이나 넣어줘', '구글 드라이브에 메모 파일 만들어 줘', '드라이브에 오늘 일기 txt 저장해 줘');
yes.forEach((q) => ok(G.classify(q) && G.classify(q).kind === 'google', '후보: ' + q));
const no = ['메일 보내 줘', '지메일로 답장 써서 보내 줘', '받은 메일 삭제해 줘', '지메일 스팸 라벨 달아 줘', '지메일 api 키 발급 방법', '드라이브 요금이 어떻게 돼', '구글 시트가 뭐야', '안녕', '오늘 날씨', '이메일 주소 형식 알려 줘', '드라이브 파일 공유해 줘', '시트 지워 줘'];
no.push('구글 드라이브 파일 삭제해 줘', '드라이브 파일 지워 줘');
no.forEach((q) => ok(G.classify(q) === null, '무시: ' + q));
['내일 일정 알려 줘', '이번 주 일정 보여 줘', '구글 캘린더에 내일 3시 치과 일정 잡아 줘', '다음 주 월요일 회의 일정 추가해 줘', '캘린더에서 오늘 뭐 있는지 확인해 줘', '슬라이드 요약해 줘 https://docs.google.com/presentation/d/' + 'a'.repeat(30) + '/edit', '구글 슬라이드 읽어 줘', '내 슬라이드 요약해 줘'].forEach((q) => ok(G.classify(q) && G.classify(q).kind === 'google', '후보: ' + q));
['여행 일정 짜 줘', '일본 3박 4일 여행 일정 만들어 줘', '캘린더 앱 뭐가 좋아', '일정 관리 방법', '캘린더 일정 삭제해 줘', '슬라이드 디자인 팁 알려 줘', '파워포인트 슬라이드 만드는 법', '내 일정 취소해 줘'].forEach((q) => ok(G.classify(q) === null, '무시: ' + q));
ok(G.idFromUrl('x https://docs.google.com/document/d/' + 'a'.repeat(30) + '/edit') === 'a'.repeat(30) && G.idFromUrl('https://drive.google.com/file/d/' + 'c'.repeat(25) + '/view') === 'c'.repeat(25) && G.idFromUrl('https://evil.test/d/' + 'a'.repeat(30)) === '', '주소에서 id');
ok(Ops.classify('지메일 메일 요약해 줘').svc === 'google', 'ops 에 서비스로 등록돼 있다');

// 「찾아서 요약해 줘」는 찾기에서 멈추지 않고 읽어서 요약한다 (AI 가 name 을 비우고 q 만 줘도)
(async () => {
  
  const run = async (aiJson, items, read) => {
    const calls = [], ai = []; const o0 = { ai: Ops.ai, post: Ops.post };
    Ops.ai = async (p) => { ai.push(p); return ai.length === 1 ? JSON.stringify(aiJson) : '요약 결과'; };
    Ops.post = async (path, b) => { calls.push([path, b]); if (path === 'googledrive' && b.op === 'read') return read(b); if (path === 'googledrive') return { s: 200, j: { items } }; return { s: 200, j: {} }; };
    try { const flow = G.flow; return { res: await flow('내 구글 드라이브에 오사카 일정표 찾아서 요약해줘', {}, {}, undefined), calls, ai }; } finally { Ops.ai = o0.ai; Ops.post = o0.post; }
  };
  const items = [{ id: 'A'.repeat(25), name: '오사카 일정표', modified: '2026-11-22T00:00:00Z', link: '' }];
  const okRead = (b) => ({ s: 200, j: { id: b.id, name: '오사카 일정표', text: '1일차 도톤보리', cut: false } });
  let r = await run({ svc: 'drive', op: 'summarize', q: '오사카 일정표', name: '' }, items, okRead);
  ok(r.calls.some((c) => c[1].op === 'read') && !r.res.card && /요약/.test(r.res.lead) && /요약 결과/.test(r.res.lead), 'name 이 비어도 summarize 는 읽고 요약한다, 요약 글은 답 글에 들어 있다(카드는 다시 열면 사라진다)');
  r = await run({ svc: 'drive', op: 'search', q: '오사카 일정표' }, items, okRead);
  ok(!r.calls.some((c) => c[1].op === 'read') && !r.res.card && /오사카 일정표/.test(r.res.lead) && /2026-11-22/.test(r.res.lead), 'search 는 목록만, 파일 이름은 답 글에 들어 있다');
  r = await run({ svc: 'drive', op: 'read', name: '오사카 일정표' }, [{ id: 'B'.repeat(25), name: '사진.png' }, items[0]], (b) => (b.id[0] === 'B' ? { s: 200, j: { error: 'type', name: '사진.png' } } : okRead(b)));
  ok(r.res.card && r.res.card.title === '오사카 일정표', '이름이 맞는 파일을 먼저 읽는다');
  r = await run({ svc: 'drive', op: 'summarize', q: '일정' }, [{ id: 'C'.repeat(25), name: '사진.png' }, { id: 'D'.repeat(25), name: '일정표' }], (b) => (b.id[0] === 'C' ? { s: 200, j: { error: 'type', name: '사진.png' } } : okRead(b)));
  ok(/일정표/.test(r.res.lead) && /요약 결과/.test(r.res.lead), '읽을 수 없는 형식이면 다음 후보로 넘어간다');
  // 일정: 개수만이 아니라 시간·제목·장소가 답 글에 들어 있다
  {
    const o0 = { ai: Ops.ai, post: Ops.post };
    Ops.ai = async () => JSON.stringify({ svc: 'calendar', op: 'list' });
    Ops.post = async () => ({ s: 200, j: { items: [{ title: '오사카 *출발*', start: '2026-12-05T15:00:00+09:00', end: '2026-12-05T16:30:00+09:00', where: '인천공항' }] } });
    try { const res = await G.flow('내일 일정 알려줘', {}, {}, undefined); ok(!res.card && /일정 1개/.test(res.lead) && /12\/05 15:00~16:30 오사카 출발 · 인천공항/.test(res.lead), '일정 제목·시간·장소를 답 글에 쓴다'); } finally { Ops.ai = o0.ai; Ops.post = o0.post; }
  }
  // 이름 뒤 을/를
  eq(['Steam', 'Slack', 'Notion', 'Kaggle', 'Google', 'DeepL', 'Chess.com', 'GitHub', 'Spotify', 'Supabase', 'Dropbox', '카카오', '네이버'].map(Ops.eul), ['Steam을', 'Slack을', 'Notion을', 'Kaggle을', 'Google을', 'DeepL을', 'Chess.com을', 'GitHub를', 'Spotify를', 'Supabase를', 'Dropbox를', '카카오를', '네이버를'], '을/를');
  // 권한에 없는 일은 안내하지 않고, 메일을 물으면 「권한을 더해 다시 연결」이 아니라 못 한다고 답한다
  G._setAb(null); let cl = G.capLine();
  ok(!/Gmail 메일 검색/.test(cl) && /새 글 파일/.test(cl) && /Calendar/.test(cl) && /못 해요/.test(cl), '연결 상태를 모를 때도 Gmail 읽기를 할 수 있다고 하지 않는다');
  G._setAb({ put: 'rw', docs: 'rw', sheets: 'r', calendar: '', slides: 'r', gmail: false, drive: false }); cl = G.capLine();
  ok(/Docs 읽기와 덧붙이기/.test(cl) && /Sheets 읽기(?!와)/.test(cl) && !/Calendar/.test(cl) && !/Gmail 메일 검색/.test(cl), '연결된 권한대로만 적는다');
  G._setAb({ gmail: true, drive: true }); cl = G.capLine();
  ok(/Gmail 메일 검색/.test(cl) && /Drive 파일 이름으로/.test(cl) && !/못 해요/.test(cl), '권한에 있으면 적는다');
  G._setAb(false); ok(/아직 연결 안 됨/.test(G.capLine()), '연결 전이면 그렇게 적는다');
  {
    const o0 = { ai: Ops.ai, post: Ops.post };
    Ops.ai = async () => JSON.stringify({ svc: 'gmail', op: 'search', q: 'in:inbox' });
    Ops.post = async () => ({ s: 200, j: { error: 'scope', need: 'gmail' } });
    try { const res = await G.flow('최근에 받은 메일 있어?', {}, {}, undefined); ok(/읽지 못해요/.test(res.lead) && !/권한을 더해|다시 연결/.test(res.lead), '메일 질문에 권한을 더하라고 하지 않는다'); } finally { Ops.ai = o0.ai; Ops.post = o0.post; }
  }
})().then(() => console.log('google drive flow ok'), (e) => { console.error(e); process.exit(1); });
console.log('google.test: ' + n + ' ok');
