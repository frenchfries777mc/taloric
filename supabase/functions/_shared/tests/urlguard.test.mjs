import test from 'node:test';
import assert from 'node:assert/strict';
import { checkUrl, isPrivateIp, urlKey } from '../urlguard.js';

test('일반 웹 주소는 통과하고 조각(#)은 지운다', () => {
  const r = checkUrl('https://Example.com/a?b=1#frag');
  assert.equal(r.ok, true);
  assert.equal(r.url, 'https://example.com/a?b=1');
  assert.equal(checkUrl('http://shop.example.co.kr:80/x').ok, true);
  assert.equal(checkUrl('https://한글.kr/').ok, true);
});

test('내부 주소와 IP 직접 입력은 막는다', () => {
  const bad = [
    'http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/', 'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.5/', 'http://192.168.0.1/', 'http://[fe80::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://metadata.google.internal/', 'http://printer.local/', 'http://intranet/', 'http://a.localhost/', 'http://8.8.8.8/', 'http://0.0.0.0/'
  ];
  for (const u of bad) assert.equal(checkUrl(u).ok, false, u);
});

test('다른 방식 주소, 계정 정보, 이상한 포트는 막는다', () => {
  for (const u of ['ftp://example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'https://user:pw@example.com/', 'http://example.com:8080/', 'http://example.com:22/', 'not a url', '', 'https://exa mple.com/'])
    assert.equal(checkUrl(u).ok, false, u);
  assert.equal(checkUrl('https://example.com/' + 'a'.repeat(3000)).reason, 'too-long');
  assert.equal(checkUrl(null).ok, false);
});

test('사설 IP 판별', () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::1', 'garbage'])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])
    assert.equal(isPrivateIp(ip), false, ip);
});

test('urlKey는 같은 주소면 같고 다르면 다르다', async () => {
  assert.equal(await urlKey('https://a.com/x'), await urlKey('https://a.com/x'));
  assert.notEqual(await urlKey('https://a.com/x'), await urlKey('https://a.com/y'));
  assert.equal((await urlKey('https://a.com/x')).length, 32);
});
