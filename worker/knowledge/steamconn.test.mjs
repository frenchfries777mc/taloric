// 실행: node worker/knowledge/steamconn.test.mjs   (Steam 은 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(ID, 프로필 주소, API키:ID), 키 있을 때·없을 때 게임 목록, 비공개, 시간 정리, 한도, 토큰 비노출.
import assert from 'node:assert';
import { db, call, install, json } from './connfake.mjs';
import { parseToken, summarize } from './steamconn.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const KEY = 'ABCDEF0123456789ABCDEF0123456789', ID = '76561198000000001', PRIV = '76561198000000002';
const calls = [];
const xmlGames = '<gamesList><games><game><appID>1</appID><name><![CDATA[Alpha]]></name><hoursLast2Weeks>2.5</hoursLast2Weeks><hoursOnRecord>1,234.5</hoursOnRecord></game><game><appID>2</appID><name><![CDATA[Beta <b>]]></name></game><game><appID>3</appID><name><![CDATA[Gamma]]></name><hoursOnRecord>10.0</hoursOnRecord></game></games></gamesList>';
install(async (url, init) => {
  const u = new URL(url); calls.push(url);
  if (u.hostname === 'api.steampowered.com') {
    if (u.searchParams.get('key') !== KEY) return json({}, 403);
    if (u.pathname.includes('ResolveVanityURL')) return json({ response: u.searchParams.get('vanityurl') === 'frai' ? { success: 1, steamid: ID } : { success: 42 } });
    if (u.pathname.includes('GetPlayerSummaries')) return json({ response: { players: u.searchParams.get('steamids') === ID ? [{ personaname: '프라이' }] : u.searchParams.get('steamids') === PRIV ? [{ personaname: '숨김' }] : [] } });
    if (u.pathname.includes('GetOwnedGames')) return json({ response: u.searchParams.get('steamid') === PRIV ? {} : { game_count: 3, games: [{ name: 'Alpha', playtime_forever: 600, playtime_2weeks: 90 }, { name: 'Beta', playtime_forever: 0 }, { name: 'Gamma', playtime_forever: 60 }, { playtime_forever: 5 }] } });
  }
  if (u.hostname === 'steamcommunity.com') {
    const who = u.pathname.split('/')[2];
    const known = who === ID || who === 'frai';
    if (u.pathname.endsWith('/games')) return known ? new Response(xmlGames) : new Response('<gamesList></gamesList>'.replace('<gamesList></gamesList>', '<response><error>private</error></response>'));
    if (who === PRIV) return new Response('<profile><steamID><![CDATA[숨김]]></steamID><privacyState>friendsonly</privacyState></profile>');
    return known ? new Response('<profile><steamID64>' + ID + '</steamID64><steamID><![CDATA[프라이]]></steamID><privacyState>public</privacyState></profile>') : new Response('<response><error><![CDATA[The specified profile could not be found.]]></error></response>');
  }
  return null;
});
ok(parseToken(ID).v === ID && !parseToken(ID).key && parseToken(KEY + ':' + ID).key === KEY && parseToken(KEY + ':frai').kind === 'vanity' && parseToken('https://steamcommunity.com/id/frai/').kind === 'vanity' && parseToken('https://steamcommunity.com/profiles/' + ID).v === ID, '토큰 모양');
ok(parseToken('https://evil.test/id/frai') === null && parseToken('https://steamcommunity.com/profiles/abc') === null && parseToken('12345') === null, '이상한 모양은 거절');
let r = await call('/connections/put', { service: 'steam', token: 'https://evil.test/id/frai' }); ok(r.j.error === 'rejected', '다른 주소는 거절');
r = await call('/connections/put', { service: 'steam', token: 'https://steamcommunity.com/id/nobody' }); ok(r.j.error === 'rejected', '없는 프로필');
r = await call('/connections/put', { service: 'steam', token: PRIV }); ok(r.j.error === 'rejected', '비공개 프로필은 연결하지 않는다');
r = await call('/connections/put', { service: 'steam', token: ID }); ok(r.j.ok && r.j.label === '프라이' && !calls.some((u) => /key=/.test(u) && u.includes('steamcommunity')), '키 없이 공개 프로필로 연결');
ok(!JSON.stringify(db.taloric_connections).includes(ID) && !JSON.stringify(r.j).includes(ID), 'Steam ID 는 암호문으로만 저장, 응답에 없다');
r = await call('/connections/steamlibrary', {}); ok(r.j.name === '프라이' && r.j.total === 3 && r.j.hours === 1245 && r.j.top[0].name === "Alpha" && r.j.top[0].hours === 1234.5 && r.j.top[0].recent === 2.5 && r.j.unplayed === 1 && r.j.recent[0].name === 'Alpha', '키 없이 xml 로 목록(쉼표 시간, 한 번도 안 한 게임)');
ok(r.j.unplayedNames[0] === 'Beta <b>', '이름은 글자 그대로');
r = await call('/connections/put', { service: 'steam', token: KEY + ':' + ID }); ok(r.j.ok && r.j.meta.keyed === true, 'API키:ID 로 연결');
r = await call('/connections/steamlibrary', {}); ok(r.j.total === 3 && r.j.top.length === 2 && r.j.top[0].hours === 10 && r.j.top[0].recent === 1.5, '키로 공식 API 목록(이름 없는 줄은 뺀다)');
r = await call('/connections/put', { service: 'steam', token: KEY + ':frai' }); ok(r.j.ok, '키 + 짧은 이름 으로 연결');
r = await call('/connections/put', { service: 'steam', token: 'a'.repeat(32) + ':' + ID }); ok(r.j.error === 'rejected', '틀린 키는 거절');
r = await call('/connections/put', { service: 'steam', token: KEY + ':' + PRIV }); ok(r.j.error === 'rejected', '키가 있어도 게임 공개가 아니면 거절');
ok(!JSON.stringify(db.taloric_connections).includes(KEY), '키는 암호문으로만');
const big = Array.from({ length: 100 }, (_, i) => ({ name: 'G' + i, min: (i + 1) * 60, recent: 0 }));
const s = summarize(big); ok(s.top.length === 40 && s.top[0].name === 'G99' && s.hours === 5050, '많이 한 순으로 40개');
for (let i = 0; i < 12; i++) await call('/connections/steamlibrary', {}); r = await call('/connections/steamlibrary', {}); ok(r.s === 429, '분당 한도');
await call('/connections/remove', { service: 'steam' }); r = await call('/connections/steamlibrary', {}); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('steamconn.test.mjs OK (' + n + ')');
