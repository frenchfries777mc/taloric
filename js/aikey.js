/* AI 키 (Claude, GPT, Gemini): 프롬프트 대행에 쓰는 사용자 자신의 API 키. 설계: /taloric-connectors/design.md §5.
   키는 이 브라우저에만 있다. 서버에 저장하지 않는다. 글자 그대로 저장하지 않고, 이 브라우저의 IndexedDB 에 둔 꺼낼 수 없는 AES 키로 암호화한 글만 localStorage 에 둔다.
   (IndexedDB 를 못 쓰는 브라우저에서는 이 탭을 닫을 때까지만 기억한다.) 화면에는 끝 4자리만 보인다.
   Claude 는 브라우저가 Anthropic 에 직접 부른다(키가 Taloric 서버를 지나지 않는다). GPT·Gemini 는 브라우저에서 직접 부를 수 있는지 확인하지 못해서
   Taloric Worker 의 /connections/delegate 중계를 지나간다(요청에만 실리고 저장·기록하지 않는다). */
(function (root) {
  'use strict';
  var META = 'taloric.v1.aikeys', DB = 'taloric-aikey', IV_LEN = 12;
  var PROVIDERS = [
    { id: 'claude', name: 'Claude', model: 'claude-sonnet-5-5', direct: true },
    { id: 'openai', name: 'GPT', model: '', direct: false },
    { id: 'gemini', name: 'Gemini', model: '', direct: false }
  ];
  // 어림 가격(1백만 토큰당 달러, [입력, 출력]). 아는 모델만 적고, 모르면 비용 대신 토큰 상한만 보여 준다.
  var PRICE = { 'claude-haiku-5-5': [0.10, 0.50], 'claude-sonnet-5-5': [2, 10] };
  var KEY_RE = /^[\w.\-]{16,300}$/, MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$/;
  var ANTHROPIC = 'https://api.anthropic.com/v1/', VERSION = '2023-06-01';

  function provider(id) { for (var i = 0; i < PROVIDERS.length; i++) if (PROVIDERS[i].id === id) return PROVIDERS[i]; return null; }
  function ls() { try { return root.localStorage; } catch (e) { return null; } }
  function readMeta() { var s = ls(); try { var o = JSON.parse((s && s.getItem(META)) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function writeMeta(o) { var s = ls(); try { if (s) s.setItem(META, JSON.stringify(o)); } catch (e) { /* 저장이 막혀도 이번 탭에서는 동작하게 메모리에 둔다 */ } memMeta = o; }
  var memMeta = null;
  function meta() { var m = readMeta(); return Object.keys(m).length || !memMeta ? m : memMeta; }

  // ---- 암호 키(꺼낼 수 없음). 테스트에서는 _backend 로 바꿔 끼운다 ----
  var memKey = null, backend = null;
  function idb() { return root.indexedDB || null; }
  function idbKey(create) {
    return new Promise(function (resolve) {
      var db = idb(); if (!db) return resolve(null);
      var req; try { req = db.open(DB, 1); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function () { try { req.result.createObjectStore('k'); } catch (e) { /* 이미 있다 */ } };
      req.onerror = function () { resolve(null); };
      req.onsuccess = function () {
        var d = req.result;
        try {
          var get = d.transaction('k', 'readonly').objectStore('k').get('main');
          get.onerror = function () { d.close(); resolve(null); };
          get.onsuccess = function () {
            if (get.result || !create) { d.close(); return resolve(get.result || null); }
            root.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']).then(function (k) {
              try {
                var tx = d.transaction('k', 'readwrite'); tx.objectStore('k').put(k, 'main');
                tx.oncomplete = function () { d.close(); resolve(k); }; tx.onerror = function () { d.close(); resolve(null); };
              } catch (e) { d.close(); resolve(null); }
            }, function () { d.close(); resolve(null); });
          };
        } catch (e) { try { d.close(); } catch (x) { /* 무시 */ } resolve(null); }
      };
    });
  }
  function getCryptoKey(create) {
    if (backend) return backend.get(create);
    if (memKey) return Promise.resolve(memKey);
    return idbKey(create).then(function (k) {
      if (k || !create) return k;
      return root.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']).then(function (m) { memKey = m; return m; });   // IndexedDB 가 없으면 이 탭에서만
    });
  }
  function b64(buf) { var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return root.btoa(s); }
  function unb64(s) { var bin = root.atob(s), b = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; }
  function seal(text) {
    return getCryptoKey(true).then(function (k) {
      if (!k) throw new Error('nocrypto');
      var iv = root.crypto.getRandomValues(new Uint8Array(IV_LEN));
      return root.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(text)).then(function (ct) { return { iv: b64(iv), ct: b64(ct) }; });
    });
  }
  function open(rec) {
    return getCryptoKey(false).then(function (k) {
      if (!k || !rec || !rec.iv || !rec.ct) return null;
      return root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, k, unb64(rec.ct)).then(function (p) { return new TextDecoder().decode(p); }, function () { return null; });
    }).catch(function () { return null; });
  }

  // ---- 목록·저장·꺼내기 ----
  // 화면용 목록. 키 글자는 들어 있지 않다.
  function list() {
    var m = meta();
    return PROVIDERS.filter(function (p) { return m[p.id]; }).map(function (p) { return { provider: p.id, name: p.name, last4: String(m[p.id].last4 || ''), model: String(m[p.id].model || '') }; });
  }
  function has(id) { return !!meta()[id]; }
  // 저장. Claude 는 키가 맞는지 모델 목록(무료)으로 먼저 확인한다. 돌려주는 값: { ok: true } 또는 { error: 'provider'|'key'|'model'|'net'|'store' }
  function save(id, key, model, signal) {
    var p = provider(id); key = String(key || '').trim(); model = String(model || (p && p.model) || '').trim();
    if (!p) return Promise.resolve({ error: 'provider' });
    if (!KEY_RE.test(key)) return Promise.resolve({ error: 'key' });
    if (!MODEL_RE.test(model)) return Promise.resolve({ error: 'model' });
    var check = p.direct ? fetch(ANTHROPIC + 'models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': VERSION, 'anthropic-dangerous-direct-browser-access': 'true' }, signal: signal }).then(function (r) { return r.status === 401 || r.status === 403 ? { error: 'key' } : null; }, function () { return { error: 'net' }; }) : Promise.resolve(null);
    return check.then(function (bad) {
      if (bad) return bad;
      return seal(key).then(function (rec) {
        var m = meta(); m[id] = { iv: rec.iv, ct: rec.ct, last4: key.slice(-4), model: model, t: Date.now() };
        writeMeta(m); return { ok: true };
      }, function () { return { error: 'store' }; });
    });
  }
  function get(id) {
    var m = meta()[id]; if (!m) return Promise.resolve(null);
    return open(m).then(function (k) { return k ? { key: k, model: String(m.model || '') } : null; });
  }
  function remove(id) { var m = meta(); delete m[id]; writeMeta(m); return Promise.resolve(true); }

  // ---- 비용 어림 ----
  function money(v) { return v < 0.01 ? '$0.01 미만' : '$' + (Math.round(v * 100) / 100).toFixed(2); }
  // 글자 수 하나를 토큰 하나로 쳐서 넉넉하게 잡는다(영어는 실제로 더 적다). 가격을 모르는 모델은 cost 가 null.
  function estimate(model, promptChars, maxOut) {
    var inTok = Math.max(1, Math.ceil(promptChars)), pr = PRICE[String(model || '')] || null;
    return { inTok: inTok, outTok: maxOut, cost: pr ? (inTok * pr[0] + maxOut * pr[1]) / 1e6 : null, text: pr ? money((inTok * pr[0] + maxOut * pr[1]) / 1e6) : '' };
  }

  // ---- 보내기 ----
  // opts: { provider, key, model, prompt, maxTokens, signal }. 돌려주는 값: { ok: true, text, usage: {in, out}, cut } 또는 { ok: false, error: 'key'|'model'|'limit'|'upstream'|'net'|'login'|'empty'|'rate' }
  function send(opts) {
    var p = provider(opts.provider); if (!p) return Promise.resolve({ ok: false, error: 'provider' });
    var max = Math.min(Math.max(parseInt(opts.maxTokens, 10) || 1024, 16), 8000);
    if (p.direct) {
      return fetch(ANTHROPIC + 'messages', {
        method: 'POST', signal: opts.signal,
        headers: { 'x-api-key': opts.key, 'anthropic-version': VERSION, 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' },
        body: JSON.stringify({ model: opts.model, max_tokens: max, messages: [{ role: 'user', content: opts.prompt }] })
      }).then(function (r) {
        if (r.status === 401 || r.status === 403) return { ok: false, error: 'key' };
        if (r.status === 404 || r.status === 400) return { ok: false, error: 'model' };
        if (r.status === 429) return { ok: false, error: 'limit' };
        if (!r.ok) return { ok: false, error: 'upstream' };
        return r.json().then(function (j) {
          var text = (Array.isArray(j.content) ? j.content : []).map(function (c) { return c && c.type === 'text' && typeof c.text === 'string' ? c.text : ''; }).join('');
          if (!text) return { ok: false, error: 'empty' };
          return { ok: true, text: text, usage: { in: Number(j.usage && j.usage.input_tokens) || 0, out: Number(j.usage && j.usage.output_tokens) || 0 }, cut: j.stop_reason === 'max_tokens' };
        });
      }, function () { return { ok: false, error: 'net' }; }).catch(function () { return { ok: false, error: 'upstream' }; });
    }
    var A = root.TaloricAuth, C = root.TALORIC_CONFIG || {}, base = String(C.knowledgeUrl || '').replace(/\/+$/, '');
    return (A && A.token ? A.token() : Promise.resolve('')).then(function (t) {
      if (!t || !base) return { ok: false, error: 'login' };
      return fetch(base + '/connections/delegate', { method: 'POST', signal: opts.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ provider: p.id, key: opts.key, model: opts.model, prompt: opts.prompt, max_tokens: max }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (r.status === 429) return { ok: false, error: 'rate' }; if (r.status === 401) return { ok: false, error: 'login' }; return j && j.ok ? j : { ok: false, error: (j && j.error) || 'upstream' }; }); }, function () { return { ok: false, error: 'net' }; });
    });
  }

  var ERR = { key: 'API 키가 맞지 않아요. 연결을 다시 해 주세요.', model: '모델 이름이 맞지 않아요.', limit: '이 키의 사용 한도에 걸렸어요.', upstream: '상대 서비스가 응답하지 않아요. 잠시 뒤에 다시 해 주세요.', net: '인터넷 연결이 끊겼어요.', login: '먼저 로그인해 주세요.', empty: '빈 답이 왔어요.', rate: '잠시 뒤에 다시 해 주세요.', provider: '지원하지 않는 서비스예요.', store: '이 브라우저에 키를 저장하지 못했어요.' };
  function errText(code) { return ERR[code] || '보내지 못했어요. 잠시 뒤에 다시 해 주세요.'; }

  var api = { PROVIDERS: PROVIDERS, provider: provider, list: list, has: has, save: save, get: get, remove: remove, estimate: estimate, send: send, errText: errText, KEY_RE: KEY_RE, MODEL_RE: MODEL_RE, META: META, _backend: function (b) { backend = b; }, _reset: function () { memKey = null; memMeta = null; backend = null; } };
  root.TaloricAIKey = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
