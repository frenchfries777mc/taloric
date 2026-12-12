// 실행: node worker/knowledge/pastekey.test.mjs
// 복사한 그대로 붙여 넣은 토큰·키를 서버(pastekey.js)와 브라우저(js/aikey.js)가 똑같이 다듬는지 본다.
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { cleanKey } from './pastekey.js';
const require = createRequire(import.meta.url);
const B = require('../../js/aikey.js');

const C = (...cps) => String.fromCharCode(...cps);
const LQ = C(0x201c), RQ = C(0x201d), LS = C(0x2018), RS = C(0x2019);
const ZW = C(0x200b), BOM = C(0xfeff), NBSP = C(0xa0), LSEP = C(0x2028);
const T = 'abcDEF123_xyz-789.TOKENvalue';
const SBP = ['sbp', 'x'.repeat(40)].join('_'); // 진짜 토큰처럼 보이지 않게 실행할 때 만든다

// [입력, 서비스, 기대]
const cases = [
  [T, '', T],
  ['  ' + T + '\n', '', T],
  ['"' + T + '"', '', T],
  ["'" + T + "'", '', T],
  ['`' + T + '`', '', T],
  [LQ + T + RQ, '', T],
  [LS + T + RS, '', T],
  ['Bearer ' + T, '', T],
  ['bearer   ' + T, '', T],
  ['Token ' + T, '', T],
  ['Authorization: Bearer ' + T, '', T],
  ['HF_TOKEN=' + T, 'huggingface', T],
  ['export HF_TOKEN="' + T + '"', 'huggingface', T],
  ['CLOUDFLARE_API_TOKEN=' + T, '', T],
  ['api_key: ' + T, '', T],
  ['x-api-key: ' + T, '', T],
  [T.slice(0, 10) + '\n' + T.slice(10), '', T],
  [T.slice(0, 10) + ' ' + T.slice(10, 20) + '  ' + T.slice(20), '', T],
  [ZW + T + BOM, '', T],
  [NBSP + T + LSEP, '', T],
  [T + ';', '', T],
  ['{"token":"' + T + '"}', '', T],
  ['{ "api_key": "' + T + '" }', '', T],
  ['{"access_token":"' + T + '","token_type":"bearer"}', '', T],
  // Kaggle: kaggle.json 통째로, "user: key", user:key
  ['{"username":"neo","key":"0123456789abcdef0123456789abcdef"}', 'kaggle', 'neo:0123456789abcdef0123456789abcdef'],
  ['{\n  "username": "neo",\n  "key": "0123456789abcdef0123456789abcdef"\n}\n', 'kaggle', 'neo:0123456789abcdef0123456789abcdef'],
  ['neo:0123456789abcdef0123456789abcdef', 'kaggle', 'neo:0123456789abcdef0123456789abcdef'],
  // 콜론으로 이은 꼴은 그대로
  ['0123456789abcdef0123456789abcdef:' + T, 'cloudflare', '0123456789abcdef0123456789abcdef:' + T],
  ['"0123456789abcdef0123456789abcdef:' + T + '"', 'cloudflare', '0123456789abcdef0123456789abcdef:' + T],
  ['Bearer ' + T, 'cloudflare', T],
  ['clientId123:secretXYZ9', 'papago', 'clientId123:secretXYZ9'],
  ['appkey1:appsecret2:refreshTok3', 'dropbox', 'appkey1:appsecret2:refreshTok3'],
  ['123-abc.apps.googleusercontent.com:GOCSPX-sec:1//refresh', 'google', '123-abc.apps.googleusercontent.com:GOCSPX-sec:1//refresh'],
  ['https://steamcommunity.com/profiles/76561198000000000', 'steam', 'https://steamcommunity.com/profiles/76561198000000000'],
  ['ABCDEF0123456789ABCDEF0123456789:76561198000000000', 'steam', 'ABCDEF0123456789ABCDEF0123456789:76561198000000000'],
  [SBP, 'supabase', SBP],
  ['@neo@mastodon.social', 'mastodon', 'neo@mastodon.social'],
  ['neo@mastodon.social', 'mastodon', 'neo@mastodon.social'],
  ['@neo.bsky.social', 'bluesky', 'neo.bsky.social'],
  [' Hikaru ', 'chesscom', 'Hikaru'],
  ['DeepL-Auth-Key 0123abcd-ef01-2345-6789-abcdef012345:fx', 'deepl', '0123abcd-ef01-2345-6789-abcdef012345:fx'],
  ['sk-ant-api03-ABCDEFGHIJKLMNOP9f2a', '', 'sk-ant-api03-ABCDEFGHIJKLMNOP9f2a'],
  ['ANTHROPIC_API_KEY=sk-ant-api03-ABCDEFGHIJKLMNOP9f2a', '', 'sk-ant-api03-ABCDEFGHIJKLMNOP9f2a'],
  ['# my key\nOPENAI_API_KEY=sk-proj-abc123def456\n', '', 'sk-proj-abc123def456'],
  ['', '', ''],
  [null, '', ''],
];

let n = 0;
for (const [input, svc, want] of cases) {
  const got = cleanKey(input, svc);
  assert.strictEqual(got, want, 'server ' + JSON.stringify(input) + ' (' + svc + ') -> ' + JSON.stringify(got));
  const gotB = B.cleanKey(input, svc);
  assert.strictEqual(gotB, got, 'browser differs on ' + JSON.stringify(input) + ' (' + svc + '): ' + JSON.stringify(gotB));
  n += 2;
}

// 구글 앱 파일(client_secret.json)에서 필드 고르기
const gjson = JSON.stringify({ installed: { client_id: '123-abc.apps.googleusercontent.com', client_secret: 'GOCSPX-xyz', project_id: 'p' } });
assert.strictEqual(cleanKey(gjson, 'field:client_id'), '123-abc.apps.googleusercontent.com'); n++;
assert.strictEqual(cleanKey(gjson, 'field:client_secret'), 'GOCSPX-xyz'); n++;
assert.strictEqual(cleanKey('  "GOCSPX-xyz"\n', 'field:client_secret'), 'GOCSPX-xyz'); n++;

// 모양이 틀린 건 다듬어도 틀린 채로 남아 뒤의 검사가 거절한다
assert.ok(/[!<>]/.test(cleanKey('has!bang' + 'a'.repeat(20), ''))); n++;
// 키가 여러 줄에 섞여 있으면 고르지 않는다(엉뚱한 값을 고르지 않게)
assert.ok(/\s/.test(cleanKey('A_KEY=one111\nB_KEY=two222', '')) && /\s/.test(B.cleanKey('A_KEY=one111\nB_KEY=two222', ''))); n++;

console.log('pastekey.test.mjs OK (' + n + ')');
