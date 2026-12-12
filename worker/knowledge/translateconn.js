// 번역 연결 (/connections/translate). DeepL 또는 Papago(네이버 클라우드) 키를 사용자가 붙여넣는다. 번역은 읽기라서 확인 카드가 없다(글은 번역 서비스에만 간다).
// 키 모양: DeepL = 인증 키(끝이 :fx 면 무료 서버), Papago = 「클라이언트ID:시크릿」. 부를 곳은 api(-free).deepl.com 과 papago.apigw.ntruss.com 으로 고정이다.
// 확인 못 한 것: 실제 계정 시험(경로·헤더는 각 공식 문서를 따랐다), Papago 한도.
import { registerProvider, registerRoute, loadToken } from './connections.js';

export const TR_LIMITS = { textMax: 5000, perMin: 20, timeoutMs: 30000 };
const recent = new Map();
const DEEPL = { ko: 'KO', en: 'EN-US', ja: 'JA', 'zh-CN': 'ZH-HANS', 'zh-TW': 'ZH-HANT', fr: 'FR', es: 'ES', de: 'DE', it: 'IT', ru: 'RU', id: 'ID' };
const PAPAGO = ['ko', 'en', 'ja', 'zh-CN', 'zh-TW', 'vi', 'th', 'id', 'fr', 'es', 'ru', 'de', 'it'];
export const LANGS = PAPAGO;
const deeplHost = (key) => (/:fx$/.test(key) ? 'https://api-free.deepl.com' : 'https://api.deepl.com');
const PAPAGO_RE = /^([A-Za-z0-9_-]{6,40}):([A-Za-z0-9_-]{6,60})$/;
async function post(url, headers, body) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TR_LIMITS.timeoutMs);
  try { const r = await fetch(url, { method: 'POST', headers, body, signal: ctl.signal, redirect: 'manual' }); return { s: r.status, j: await r.json().catch(() => null) }; } catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
const failOf = (s) => (s === 401 || s === 403 ? 'denied' : s === 456 || s === 429 ? 'limit' : s === 0 ? 'net' : 'upstream');
const deepl = (key, p) => post(deeplHost(key) + '/v2/translate', { authorization: 'DeepL-Auth-Key ' + key, 'content-type': 'application/json' }, JSON.stringify({ text: [p.text], target_lang: DEEPL[p.target], ...(p.source && p.source !== 'auto' && DEEPL[p.source] ? { source_lang: DEEPL[p.source].split('-')[0] } : {}) }));
const papago = (key, p) => { const m = PAPAGO_RE.exec(key); return post('https://papago.apigw.ntruss.com/nmt/v1/translation', { 'X-NCP-APIGW-API-KEY-ID': m[1], 'X-NCP-APIGW-API-KEY': m[2], 'content-type': 'application/json' }, JSON.stringify({ source: p.source || 'auto', target: p.target, text: p.text })); };

registerProvider('deepl', { name: 'DeepL', async check(token) {
  if (!/^[0-9a-fA-F-]{20,60}(:fx)?$/.test(token)) throw new Error('shape');
  const r = await fetch(deeplHost(token) + '/v2/usage', { headers: { authorization: 'DeepL-Auth-Key ' + token }, redirect: 'manual' });
  if (r.status !== 200) throw new Error('rejected');
  return { label: /:fx$/.test(token) ? 'DeepL 무료' : 'DeepL Pro', meta: {} };
} });
registerProvider('papago', { name: 'Papago', async check(token) {
  if (!PAPAGO_RE.test(token)) throw new Error('shape');
  const r = await papago(token, { text: '안녕', source: 'ko', target: 'en' });
  if (r.s !== 200 || !r.j || !r.j.message) throw new Error('rejected');
  return { label: 'Papago', meta: {} };
} });

async function translate(env, d, uid, b) {
  const target = String(b.target || ''), source = String(b.source || 'auto'), text = typeof b.text === 'string' ? b.text : '';
  if (!PAPAGO.includes(target) || (source !== 'auto' && !PAPAGO.includes(source))) return { s: 400, body: { error: 'lang' } };
  if (!text.trim()) return { s: 400, body: { error: 'empty' } };
  if (text.length > TR_LIMITS.textMax) return { body: { error: 'long', max: TR_LIMITS.textMax } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= TR_LIMITS.perMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const want = b.engine === 'papago' || b.engine === 'deepl' ? [b.engine] : ['deepl', 'papago'];
  for (const eng of want) {
    const c = await loadToken(env, d, uid, eng);
    if (!c) continue;
    if (eng === 'deepl' && !DEEPL[target]) continue;   // DeepL 이 못 하는 말(베트남어·태국어)은 Papago 로
    const r = await (eng === 'deepl' ? deepl : papago)(c.token, { text, source, target });
    const out = eng === 'deepl' ? (r.j && Array.isArray(r.j.translations) && r.j.translations[0] && r.j.translations[0].text) : (r.j && r.j.message && r.j.message.result && r.j.message.result.translatedText);
    if (r.s === 200 && typeof out === 'string' && out) return { body: { ok: true, engine: eng, text: out.slice(0, 20000) } };
    if (want.length === 1) return { body: { error: failOf(r.s) } };
  }
  return { body: { error: 'unlinked' } };
}
registerRoute('translate', translate);
