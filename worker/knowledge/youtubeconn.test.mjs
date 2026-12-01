// 실행: node worker/knowledge/youtubeconn.test.mjs   (YouTube 는 가짜)
// 링크 풀기, 자막 고르기(사람이 단 한국어 > 자동 자막), 자막 없음·못 보는 영상, 영상 페이지 대체 경로, 키(선택) 연결, 한도, 이상한 자막 주소 거절.
import assert from 'node:assert';
import { db, call, install, json } from './connfake.mjs';
import { videoId, textOfJson3 } from './youtubeconn.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const KEY = 'AIza' + 'b'.repeat(35);
const cap = (lang, auto, extra) => ({ baseUrl: 'https://www.youtube.com/api/timedtext?v=x&lang=' + lang + (extra || ''), languageCode: lang, ...(auto ? { kind: 'asr' } : {}) });
const vids = {
  AAAAAAAAAAA: { videoDetails: { title: '강의 1', author: '채널', lengthSeconds: '600' }, playabilityStatus: { status: 'OK' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [cap('en', false), cap('ko', true), cap('ko', false)] } } },
  BBBBBBBBBBB: { videoDetails: { title: '자막 없는 영상' }, playabilityStatus: { status: 'OK' } },
  CCCCCCCCCCC: { playabilityStatus: { status: 'LOGIN_REQUIRED' } },
  DDDDDDDDDDD: { videoDetails: { title: '이상한 주소' }, playabilityStatus: { status: 'OK' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://evil.test/x', languageCode: 'ko' }] } } }
};
const seen = []; let blockPlayer = false;
install(async (url, init) => {
  const u = new URL(url); seen.push(url);
  if (u.hostname === 'www.youtube.com' && u.pathname === '/youtubei/v1/player') { if (blockPlayer) return json({}, 403); const b = JSON.parse(init.body); return vids[b.videoId] ? json(vids[b.videoId]) : json({ playabilityStatus: { status: 'ERROR' } }); }
  if (u.hostname === 'www.youtube.com' && u.pathname === '/watch') return new Response('<html><script>var ytInitialPlayerResponse = ' + JSON.stringify(vids[u.searchParams.get('v')] || {}) + ';var meta = 1;</script></html>');
  if (u.hostname === 'www.youtube.com' && u.pathname === '/api/timedtext') {
    if (u.searchParams.get('fmt') !== 'json3') return new Response('', { status: 400 });
    const manual = u.searchParams.get('lang') === 'ko' && !/asr/.test(url);
    return json({ events: [{ segs: [{ utf8: '안녕하세요' }, { utf8: '\n' }] }, { tStartMs: 1 }, { segs: [{ utf8: '오늘은 ' + (u.searchParams.get('lang')) + ' 강의' }] }] });
  }
  if (u.hostname === 'www.googleapis.com') return u.searchParams.get('key') === KEY ? json({ items: [{ snippet: { title: 'API 제목', channelTitle: 'API 채널' }, contentDetails: { duration: 'PT1H2M3S' } }] }) : json({ error: {} }, 400);
  return null;
});
ok(videoId('https://www.youtube.com/watch?v=AAAAAAAAAAA&t=5') === 'AAAAAAAAAAA' && videoId('https://youtu.be/AAAAAAAAAAA?si=x') === 'AAAAAAAAAAA' && videoId('https://youtube.com/shorts/AAAAAAAAAAA') === 'AAAAAAAAAAA' && videoId('https://m.youtube.com/embed/AAAAAAAAAAA') === 'AAAAAAAAAAA' && videoId('AAAAAAAAAAA') === 'AAAAAAAAAAA', '링크에서 아이디');
ok(videoId('https://evil.test/watch?v=AAAAAAAAAAA') === '' && videoId('http://youtube.com/watch?v=AAAAAAAAAAA') === '' && videoId('https://www.youtube.com/watch?v=짧') === '' && videoId('') === '', '이상한 링크는 비움');
ok(textOfJson3({ events: [{ segs: [{ utf8: 'a ' }, { utf8: 'b' }] }, {}, { segs: [{ utf8: '\nc' }] }] }) === 'a b c', 'json3 → 줄글');
let r = await call('/connections/youtubecaps', { url: 'https://youtu.be/AAAAAAAAAAA' });
ok(r.j.status === 'ok' && r.j.title === '강의 1' && r.j.channel === '채널' && r.j.seconds === 600 && r.j.lang === 'ko' && r.j.auto === false && /안녕하세요 오늘은 ko 강의/.test(r.j.text), '연결 없이도 자막(사람이 단 한국어를 고름)');
r = await call('/connections/youtubecaps', { url: 'https://youtu.be/BBBBBBBBBBB' }); ok(r.j.status === 'nocaps' && r.j.title === '자막 없는 영상' && !r.j.text, '자막이 없으면 없다고(지어내지 않는다)');
r = await call('/connections/youtubecaps', { url: 'https://youtu.be/CCCCCCCCCCC' }); ok(r.j.error === 'unavailable', '볼 수 없는 영상');
r = await call('/connections/youtubecaps', { url: 'https://youtu.be/DDDDDDDDDDD' }); ok(r.j.error === 'upstream' && !seen.some((u) => u.includes('evil.test')), 'YouTube 가 아닌 자막 주소는 부르지 않는다');
r = await call('/connections/youtubecaps', { url: 'https://evil.test/x' }); ok(r.s === 400, '다른 사이트 링크 거절');
blockPlayer = true; r = await call('/connections/youtubecaps', { url: 'https://youtu.be/AAAAAAAAAAA' }); ok(r.j.status === 'ok' && r.j.title === '강의 1', '플레이어가 막히면 영상 페이지로 대신');
blockPlayer = false;
r = await call('/connections/put', { service: 'youtube', token: 'AIza' + 'z'.repeat(35) }); ok(r.j.error === 'rejected', '틀린 키');
r = await call('/connections/put', { service: 'youtube', token: KEY }); ok(r.j.ok, 'Data API 키 연결(선택)');
ok(!JSON.stringify(db.taloric_connections).includes(KEY), '키는 암호문으로만');
r = await call('/connections/youtubecaps', { url: 'https://youtu.be/AAAAAAAAAAA' }); ok(r.j.title === 'API 제목' && r.j.channel === 'API 채널' && r.j.seconds === 3723, '키가 있으면 제목·채널·길이를 API 에서');
r = await call('/connections/put', { service: 'youtube', token: KEY }); 
for (let i = 0; i < 10; i++) await call('/connections/youtubecaps', { url: 'https://youtu.be/AAAAAAAAAAA' }); r = await call('/connections/youtubecaps', { url: 'https://youtu.be/AAAAAAAAAAA' }); ok(r.s === 429, '분당 한도');
console.log('youtubeconn.test.mjs OK (' + n + ')');
