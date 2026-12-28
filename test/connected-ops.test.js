'use strict';
// 실행: node test/connected-ops.test.js   (바깥에 접속하지 않는다) 연결 서비스 말 알아듣기 점검(Dec 24):
// 「분석해 줘」「이 글을 번역해 줘 Hello」「방금 요약 디스코드에 보내 줘」처럼 낱말 규칙이 놓치던 부탁을 AI 가 뜻으로 정하고, AI 가 안 될 때만 옛 규칙으로 넘어가는지.
// AI 와 서버(Ops.ai, Ops.post)는 가짜다. 실제 계정으로 해 본 것이 아니다.
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const Ops = globalThis.TaloricOps;
const D = require('../js/discord.js'), K = require('../js/kaggle.js'), H = require('../js/hf.js'), W = require('../js/weather.js'), T = require('../js/translate.js');
const G = require('../js/google.js'), DB = require('../js/dropbox.js'), SP = require('../js/spotify.js'), TD = require('../js/todoist.js');
const CH = require('../js/chess.js'), PA = require('../js/pubapps.js'), ST = require('../js/steam.js');
const realAi = Ops.ai, realPost = Ops.post;
// 첫 번째 AI 부름(뜻 정하기)은 intent 글을, 이어지는 부름(자료로 답하기)은 '답' 을 준다. calls 에 부른 길과 AI 글이 쌓인다.
function fake(intentJson, routes) {
  const calls = [], prompts = []; let aiN = 0;
  Ops.ai = async (p) => { prompts.push(p); aiN++; if (intentJson instanceof Error) throw intentJson; return aiN === 1 ? intentJson : '분석 답'; };
  Ops.post = async (path, b) => { calls.push([path, b]); const f = routes && routes[path]; return f ? (typeof f === 'function' ? f(b) : f) : { s: 200, j: {} }; };
  return { calls, prompts };
}
const done = () => { Ops.ai = realAi; Ops.post = realPost; };
const mine = (s) => ({ service: s });

(async () => {
  // ---------- Discord ----------
  let f = fake('{"intent":"last","text":""}');
  let r = await D.flow('이 요약 디스코드에 보내 줘', { kind: 'ask' }, mine('discord'), null, [{ role: 'user', text: '요약해 줘' }, { role: 'bot', text: '요약 글' }, { role: 'user', text: '이 요약 디스코드에 보내 줘' }]);
  ok(f.calls[0][0] === 'discordplan' && f.calls[0][1].text === '요약 글', '「이 요약」처럼 옛 낱말에 없는 말도 AI 가 방금 답으로 알아듣는다');
  f = fake('{"intent":"text","text":"오늘 8시에 모여요"}');
  await D.flow('디스코드에 오늘 8시에 모여요 라고 보내 줘', { kind: 'ask' }, mine('discord'), null, []);
  ok(f.calls[0][1].text === '오늘 8시에 모여요', '따옴표 없이 적은 글은 AI 가 골라낸다');
  f = fake('{"intent":"text","text":"바뀐 글"}');
  await D.flow('디스코드에 「원문 그대로」 보내 줘', { kind: 'ask' }, mine('discord'), null, []);
  ok(f.calls[0][1].text === '원문 그대로' && !/원문 그대로/.test(f.prompts[0]), '「」 안의 글은 AI 를 거치지 않고 글자 그대로');
  f = fake('{"intent":"none"}'); r = await D.flow('디스코드 웹훅 어떻게 만들어', { kind: 'ask' }, mine('discord'));
  ok(r === null && !f.calls.length, '사용법 질문은 평소 채팅으로');
  f = fake('{"intent":"last"}'); r = await D.flow('디스코드로 보내 줘', { kind: 'ask' }, null);
  ok(r.action === 'connect:discord' && !f.calls.length, '연결 전이면 AI 가 보내는 말이라고 한 뒤에만 연결 안내');
  f = fake(new Error('noai')); r = await D.flow('디스코드로 방금 답 보내 줘', { kind: 'ask' }, mine('discord'), null, [{ role: 'bot', text: '답' }, { role: 'user', text: 'x' }]);
  ok(f.calls[0] && f.calls[0][1].text === '답', 'AI 가 안 되면 옛 규칙으로');
  ok(Ops.classify('디스코드가 뭐야').svc === 'discord' && Ops.classify('오늘 날씨 어때').svc === 'weather', '낱말이 있으면 후보');

  // ---------- Kaggle ----------
  f = fake('{"intent":"status","slug":"lora-train"}', { kagglelist: { s: 200, j: { user: 'me', items: [{ slug: 'lora-train', ref: 'me/lora-train', title: 'LoRA' }] } }, kagglestatus: { s: 200, j: { ref: 'me/lora-train', status: 'running', message: '' } } });
  r = await K.flow('캐글 lora-train 돌고 있어?', { kind: 'ask' }, mine('kaggle'));
  ok(f.calls[1][0] === 'kagglestatus' && /실행 중/.test(r.lead), '캐글 상태');
  f = fake('{"intent":"none"}'); ok((await K.flow('캐글 대회 추천해 줘', { kind: 'ask' }, mine('kaggle'))) === null, '캐글 일이 아니면 null');
  f = fake('{"intent":"list"}'); r = await K.flow('캐글 내 거 뭐 있나 보여줘', { kind: 'ask' }, null); ok(r.action === 'connect:kaggle', '연결 전 안내');

  // ---------- Hugging Face ----------
  f = fake('{"intent":"search","type":"model","q":"korean summarization"}', { hfsearch: { s: 200, j: { type: 'model', q: 'korean summarization', items: [{ id: 'a/b' }] } } });
  r = await H.flow('허깅페이스에 한국어 요약 잘하는 거 있어?', { kind: 'ask' }, null);
  ok(f.calls[0][0] === 'hfsearch' && f.calls[0][1].q === 'korean summarization' && r.card.type === 'hfsearch', '검색은 연결 없이, 말투가 달라도 AI 가 고른 낱말로');
  f = fake('{"intent":"create","type":"dataset","name":"my-data","private":true}', { hfplan: { s: 200, j: { status: 'plan', plan_id: 'p', hash: 'h', kind: 'create', user: 'me', type: 'dataset', name: 'my-data', repo: 'me/my-data', private: true } } });
  r = await H.flow('허깅페이스에 my-data 데이터셋 하나 파 줘', { kind: 'ask' }, mine('huggingface'));
  ok(f.calls[0][1].kind === 'create' && f.calls[0][1].name === 'my-data' && f.calls[0][1].private === true && r.card.type === 'hfplan', '만들기 계획');
  f = fake('{"intent":"create","name":"bad name!"}'); r = await H.flow('허깅페이스에 저장소 만들어 줘', { kind: 'ask' }, mine('huggingface'));
  ok(/이름/.test(r.lead) && !f.calls.length, 'AI 가 준 이름이 규칙에 안 맞으면 되묻는다');
  f = fake('{"intent":"mine"}'); r = await H.flow('허깅페이스 내 거 보여줘', { kind: 'ask' }, null); ok(r.action === 'connect:huggingface', '내 저장소는 연결 필요');
  f = fake('{"intent":"visibility","repo":"me/pet","private":false}', { hfplan: { s: 200, j: { status: 'plan', plan_id: 'p', hash: 'h', kind: 'visibility', user: 'me', type: 'model', repo: 'me/pet', private: false, red: true } } });
  await H.flow('허깅페이스 me/pet 열어 줘', { kind: 'ask' }, mine('huggingface')); ok(f.calls[0][1].repo === 'me/pet' && f.calls[0][1].private === false, '공개로 바꾸기 계획');
  f = fake('{"intent":"none"}'); ok((await H.flow('허깅페이스가 뭐야', { kind: 'ask' }, mine('huggingface'))) === null, '설명 질문은 null');

  // ---------- 날씨 ----------
  f = fake('{"intent":"now","place":"부산 해운대"}', { weather: { s: 200, j: { place: '해운대구', temp: 3 } } });
  r = await W.flow('오늘 해운대 우산 챙겨야 돼?', { kind: 'ask' }, null);
  ok(f.calls[0][1].place === '부산 해운대' && r.card.type === 'wx', '지역은 AI 가 뽑는다');
  f = fake('{"intent":"none"}'); ok((await W.flow('내일 서울 날씨 어때', { kind: 'ask' }, null)) === null && !f.calls.length, '내일 날씨는 평소 채팅으로');
  f = fake(new Error('x'), { weather: { s: 200, j: { place: '서울', temp: 1 } } }); r = await W.flow('서울 날씨', { kind: 'ask' }, null); ok(f.calls[0][1].place === '서울', 'AI 가 안 되면 옛 규칙');
  f = fake('{"intent":"now","place":""}'); r = await W.flow('지금 날씨 어때?', { kind: 'ask' }, null); ok(/어느 지역/.test(r.lead), '지역이 없으면 되묻는다');

  // ---------- 번역 ----------
  f = fake('{"intent":"translate","target":"ko","engine":"","text":"Hello world, nice to meet you"}', { translate: { s: 200, j: { ok: true, engine: 'deepl', text: '안녕하세요' } } });
  r = await T.flow('Hello world, nice to meet you 이거 한국어로 번역해줘', { kind: 'ask' }, null);
  ok(f.calls[0][1].text === 'Hello world, nice to meet you' && f.calls[0][1].target === 'ko' && r.card.type === 'trres', '따옴표 없이 붙인 글도 AI 가 번역할 글로 골라낸다');
  f = fake('{"intent":"translate","target":"en","text":"바뀐"}', { translate: { s: 200, j: { ok: true, engine: 'deepl', text: 'x' } } });
  await T.flow('영어로 번역해 줘 「안녕하세요 반갑습니다」', { kind: 'ask' }, null); ok(f.calls[0][1].text === '안녕하세요 반갑습니다', '「」 안의 글은 글자 그대로');
  f = fake('{"intent":"translate","target":"일본어","text":"안녕"}', { translate: { s: 200, j: { ok: true, engine: 'papago', text: 'x' } } });
  await T.flow('안녕 일본어로 파파고로 번역', { kind: 'ask' }, null); ok(f.calls[0][1].target === 'ja' && f.calls[0][1].engine === 'papago', '언어 이름·서비스 이름도 알아듣는다');
  f = fake('{"intent":"none"}'); ok((await T.flow('번역 앱 뭐가 좋아', { kind: 'ask' }, null)) === null, '번역을 시키는 말이 아니면 null');
  f = fake('{"intent":"translate","target":"","text":"hi"}'); r = await T.flow('이거 번역해 줘 hi', { kind: 'ask' }, null); ok(/어느 말로/.test(r.lead), '목적 언어가 없으면 되묻는다');

  // ---------- Google ----------
  ok(G.classify('내 드라이브 오사카 일정표 분석해줘').kind === 'google' && G.classify('구글 시트 월별 매출 분석해 줘').kind === 'google', '「분석」도 후보');
  f = fake('{"svc":"none"}'); ok((await G.flow('캘린더 앱 뭐가 좋아', { kind: 'google' }, mine('google'))) === null, '구글 일이 아니면 null');
  f = fake('{"svc":"docs","op":"analyze","name":"계약서"}', { googledrive: { s: 200, j: { items: [{ id: 'a'.repeat(25), name: '계약서' }] } }, googledocs: { s: 200, j: { name: '계약서', text: '환불은 7일 이내', cut: false } } });
  r = await G.flow('내 계약서 문서에서 환불 규정이 뭐야', { kind: 'google' }, mine('google'));
  ok(r.lead === '분석 답' && /환불 규정이 뭐야/.test(f.prompts[1]) && /환불은 7일/.test(f.prompts[1]) && r.card.type === 'gtext', '문서 질문은 요약이 아니라 질문에 답한다');
  f = fake('{"svc":"sheets","op":"analyze","name":"매출"}', { googledrive: { s: 200, j: { items: [{ id: 'b'.repeat(25), name: '매출' }] } }, googlesheets: { s: 200, j: { name: '매출', range: 'A1:B2', rows: [['월', '매출'], ['1월', '100']], more: 0 } } });
  r = await G.flow('매출 시트 분석해줘', { kind: 'google' }, mine('google'));
  ok(r.lead === '분석 답' && /1월 \| 100/.test(f.prompts[1]) && r.card.type === 'gsheet', '시트 분석');
  f = fake('{"svc":"gmail","op":"analyze","q":"is:unread"}', { googlegmail: (b) => b.op === 'search' ? { s: 200, j: { items: [{ id: 'm1', subject: 'S', from: 'F', date: 'D', snippet: 's' }] } } : { s: 200, j: { subject: 'S', from: 'F', date: 'D', text: '본문' } } });
  r = await G.flow('안 읽은 메일 중에 급한 거 있어?', { kind: 'google' }, mine('google')); ok(r.lead === '분석 답' && /본문/.test(f.prompts[1]), '메일 분석');
  f = fake('{"svc":"docs","op":"read","name":"x"}', { googledrive: { s: 200, j: { items: [{ id: 'c'.repeat(25), name: 'x' }] } }, googledocs: { s: 200, j: { error: 'unlinked' } } });
  r = await G.flow('구글 문서 x 읽어 줘', { kind: 'google' }, null); ok(r.action === 'connect:google' || /연결/.test(r.lead), '연결 전이면 연결 안내(noConn 이어도)');

  // ---------- Dropbox ----------
  f = fake('{"intent":"analyze","path":"","name":"notes.txt"}', { dropboxread: { s: 200, j: { status: 'ok', name: 'notes.txt', path: '/notes.txt', text: '오늘 할 일', cut: false } } });
  r = await DB.flow('드롭박스 notes.txt 분석해줘', { kind: 'ask' }, mine('dropbox'));
  ok(f.calls[0][0] === 'dropboxread' && f.calls[0][1].q === 'notes.txt' && r.lead === '분석 답' && r.card.type === 'dbxfile', '이름으로 찾아 읽고 AI 가 분석');
  f = fake('{"intent":"read","path":"/메모/a.md"}', { dropboxread: { s: 200, j: { status: 'ok', name: 'a.md', path: '/메모/a.md', text: '글', cut: true } } });
  r = await DB.flow('드롭박스 /메모/a.md 읽어 줘', { kind: 'ask' }, mine('dropbox')); ok(f.calls[0][1].path === '/메모/a.md' && r.card.cut === true && !f.prompts[1], '읽기는 AI 로 바꾸지 않고 그대로 보여 준다');
  f = fake('{"intent":"read","path":"/a.txt"}', { dropboxread: { s: 200, j: { error: 'denied' } } }); r = await DB.flow('드롭박스 a.txt 읽어', { kind: 'ask' }, mine('dropbox')); ok(/files\.content\.read/.test(r.lead), '권한이 모자라면 무엇을 켜야 하는지 말한다');
  f = fake('{"intent":"read"}'); r = await DB.flow('드롭박스 파일 읽어 줘', { kind: 'ask' }, mine('dropbox')); ok(/어느 파일/.test(r.lead) && !f.calls.length, '파일을 말하지 않으면 되묻는다');

  // ---------- Spotify / Todoist / Chess / 공개 앱 ----------
  f = fake('{"intent":"analyze"}', { spotifyread: { s: 200, j: { status: 'recent', items: [{ name: 'Song', artists: 'Band', album: 'Alb' }] } } });
  r = await SP.flow('스포티파이 내 취향 분석해줘', { kind: 'ask' }, mine('spotify')); ok(f.calls[0][1].kind === 'recent' && r.lead === '분석 답' && /Song — Band/.test(f.prompts[1]), '스포티파이 분석');
  f = fake('{"intent":"analyze","filter":""}', { todoistread: { s: 200, j: { items: [{ content: '보고서', due: '내일', project: '일', priority: 1 }] } } });
  r = await TD.flow('투두이스트 오늘 뭐부터 해야 돼?', { kind: 'ask' }, mine('todoist')); ok(f.calls[0][1].filter === 'today | overdue' && r.lead === '분석 답' && /보고서/.test(f.prompts[1]), '할 일 분석(기본 오늘+밀린 것)');
  f = fake('{"intent":"analyze"}', { chesscomread: (b) => b.kind === 'stats' ? { s: 200, j: { name: 'me', perfs: [{ name: 'Rapid', rating: 1200, games: 50 }], record: { win: 10, loss: 8, draw: 2 }, puzzle: 1500 } } : { s: 200, j: { items: [{ result: 'loss', opp: 'x', oppRating: 1300, speed: 'rapid', rating: 1200 }] } } });
  r = await CH.chesscom.flow('체스닷컴 내 약점 분석해줘', { kind: 'ask' }, mine('chesscom')); ok(r.lead === '분석 답' && /Rapid 레이팅 1200/.test(f.prompts[1]) && /패 vs x/.test(f.prompts[1]) && r.card.type === 'chstats', '체스 분석(전적+최근 판)');
  f = fake('{"intent":"analyze","q":""}', { codeforcesread: (b) => ({ s: 200, j: { title: 'cf', rows: [['레이팅', b.kind]], items: [{ t: '문제', m: 'OK' }] } }) });
  r = await PA.codeforces.flow('코드포시스 내 실력 분석해줘', { kind: 'ask' }, mine('codeforces')); ok(f.calls.length === 2 && r.lead === '분석 답' && r.card.type === 'pub', '공개 앱 분석(기록 두 가지를 읽는다)');
  f = fake('{"intent":"analyze","q":""}'); r = await PA.codeforces.flow('코드포시스 분석', { kind: 'ask' }, null); ok(r.action === 'connect:codeforces', '연결 전 안내');

  // ---------- Steam ----------
  ok(ST.classify('내 스팀 제일 오래 한 게임').kind === 'ask' && ST.classify('내 스팀 게임 보여 줘').kind === 'library' && ST.classify('스팀에서 내가 어떤 사람인지 알려줘').kind === 'ask', '낱말에 안 걸린 말은 후보(ask)');
  ok(ST.classify('스팀') === null && ST.classify('스팀이 뭐야') === null, '스팀만 말하거나 설명 질문은 무시');
  f = fake('{"intent":"library"}', { steamlibrary: { s: 200, j: { name: 'me', total: 3, played: 2, hours: 10, top: [{ name: 'G', hours: 10, recent: 0 }], recent: [], unplayedNames: [], all: [] } } });
  r = await ST.flow('스팀 내 게임 어때', { kind: 'ask' }, mine('steam')); ok(r.card && r.card.type === 'stlib', '무엇인지 AI 가 정해 라이브러리를 보여 준다');
  f = fake('{"intent":"none"}'); ok((await ST.flow('스팀 오늘 뭐함', { kind: 'ask' }, mine('steam'))) === null, '아니면 null');
  f = fake('{"intent":"coach"}'); r = await ST.flow('스팀 내 성향 좀', { kind: 'ask' }, null); ok(r.action === 'connect:steam', '연결 전이면 연결 안내');

  done();
  console.log('connected-ops.test: ' + n + ' ok');
})().catch((e) => { done(); console.error(e); process.exit(1); });
