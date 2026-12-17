/* 채팅 말투(인격). 요일 이름으로 7가지: 기본(Lunes) 농담친구(Martes) 시인(Miercoles) 게임 NPC(Jueves) 친구(Viernes) E(Sabado) 싸가지 없는 놈(Domingo). (TaloricPersona)
   말투만 바꾼다. 사실, 숫자, 계산, 도구 결과, 출처는 그대로다. AI 를 더 부르지 않고, 지시문 끝에 짧은 말투 블록(지시 + 말투 예시)만 붙인다.
   말투 지시와 예시는 data/persona.json 에 있다(사장님이 채우는 자료). 고른 값은 이 브라우저에 저장한다(모델 고르기와 같은 방식). 기본은 Lunes 이고, 기본일 때는 아무것도 붙이지 않아 예전과 똑같다.
   서버(라마 길)에는 id 만 보내고, 글은 Worker 가 자기 사본(worker/knowledge/persona-data.js)에서 만든다. 블록 만드는 규칙은 worker/knowledge/persona.js 와 같아야 한다(test/persona.test.js 가 비교). */
(function (root) {
  'use strict';
  var KEY = 'taloric.persona';
  var LIST = [
    { id: 'lunes', name: '기본', day: 'Lunes', desc: '기본 모델' }, { id: 'martes', name: '농담친구', day: 'Martes', desc: '지식에 재미는 덤' }, { id: 'miercoles', name: '시인', day: 'Miercoles', desc: '시인' },
    { id: 'jueves', name: '게임 NPC', day: 'Jueves', desc: '익숙한 NPC노인' }, { id: 'viernes', name: '친구', day: 'Viernes', desc: '다정한 친구' }, { id: 'sabado', name: 'E', day: 'Sabado', desc: '극 E들을 위한 모델' },
    { id: 'domingo', name: '싸가지 없는 놈', day: 'Domingo', desc: '10,000 스코빌짜리 모델' }
  ];
  var TAIL = '지킬 것: 사실, 숫자, 계산, 도구 결과, 출처는 말투와 상관없이 [자료]와 똑같이 쓰고 바꾸지 마. 말투 때문에 답이 길어지지 않게 해. [자료]는 질문이 직접 묻는 내용에만 쓰고, 질문과 상관없는 자료는 끼워 넣거나 소개하듯 늘어놓지 마. 자료를 쓸 때도 이 말투를 끝까지 지키고, 밋밋한 설명체로 돌아가지 마.';
  var data = null, loading = null;
  function idOk(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return true; return false; }
  function read() { try { return root.localStorage.getItem(KEY); } catch (e) { return null; } }
  var cur = idOk(read()) ? read() : 'lunes';
  // 질문의 글자로 언어를 알아낸다(AI 를 부르지 않는다): 한글이 있으면 ko, 가나가 있으면 ja, 알파벳이 있으면 en, 그 밖에는 ko.
  function langOf(q) { q = String(q || ''); if (/[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/.test(q)) return 'ko'; if (/[\u3040-\u30FF]/.test(q)) return 'ja'; return /[A-Za-z]/.test(q) ? 'en' : 'ko'; }
  // 단어 칸: 배열이면 ko 칸이고, 객체면 질문 언어 칸(비었으면 ko 칸)을 쓴다.
  function wordsOf(w, q) { if (Array.isArray(w)) return w; if (!w || typeof w !== 'object') return []; var l = langOf(q); return Array.isArray(w[l]) && w[l].length ? w[l] : (Array.isArray(w.ko) ? w.ko : []); }
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function str(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, n) : ''; }
  function hash(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  // 말투 블록. 기본(lunes)이나 모르는 id 면 ''. 예시가 4개를 넘으면 질문 글로 정한 자리부터 3개를 쓴다.
  function block(d, id, q) {
    if (id === 'lunes') return '';
    var meta = find(LIST, id), p = d && Array.isArray(d.personas) ? find(d.personas, id) : null;
    if (!meta || !p) return '';
    var rule = str(p.rule, 1000), shots = (Array.isArray(p.shots) ? p.shots : []).map(function (s) { return { q: str(s && s.q, 120), a: str(s && s.a, 400) }; }).filter(function (s) { return s.q && s.a; });
    if (shots.length > 4) { var at = hash(q) % shots.length; shots = [0, 1, 2].map(function (k) { return shots[(at + k) % shots.length]; }); }
    var words = wordsOf(p.words, q).map(function (w) { return str(w, 40); }).filter(Boolean).slice(0, 200);
    if (words.length > 12) { var wa = hash(q) % words.length; words = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (k) { return words[(wa + k) % words.length]; }); }
    var mean = p.meanings && typeof p.meanings === 'object' ? p.meanings : {};   // 단어마다 사장님이 쓴 뜻(있으면 단어 뒤에 괄호로 붙인다)
    words = words.map(function (w) { var m = str(mean[w], 70).replace(/,/g, ' '); return m ? w + '(' + m + ')' : w; });
    var out = '[말투: ' + meta.name + ' (' + meta.day + ')] 기본 해요체 대신 이 말투로 답해.\n' + (rule ? rule + '\n' : '');
    if (shots.length) out += '말투 예시(말투만 따라 하고 내용은 따라 하지 마):\n' + shots.map(function (s) { return '질문: ' + s.q + '\n답: ' + s.a; }).join('\n') + '\n';
    if (words.length) out += '자주 쓰는 말(이 중 지금 말에 딱 맞는 것만 한두 개 섞어 써. 안 맞으면 하나도 안 써도 돼. 억지로 끼워 넣지 마): ' + words.join(', ') + '\n';
    return out + TAIL;
  }
  function load() {
    if (data) return Promise.resolve(data);
    if (loading) return loading;
    if (!root.fetch) { data = { personas: [] }; return Promise.resolve(data); }
    loading = root.fetch('data/persona.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('http')); })
      .then(function (d) { data = d && Array.isArray(d.personas) ? d : { personas: [] }; return data; }, function () { data = { personas: [] }; return data; });
    return loading;
  }
  function set(id) { cur = idOk(id) ? id : 'lunes'; try { root.localStorage.setItem(KEY, cur); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } if (root.document && root.dispatchEvent) root.dispatchEvent(new root.CustomEvent('taloric:persona')); }
  // 게임 NPC(Jueves)의 답 밑에 "-> 수락한다" "-> 거절한다" 두 줄을 글자로만 붙인다. 단추가 아니라서 눌러도 아무 일도 없다. 다른 말투에서는 아무것도 하지 않는다.
  function attachChoices(node) {
    var ch = api.choices(), doc = root.document;
    if (!doc || !node || !ch.length || node.querySelector(':scope > .npc-choices')) return null;
    if (/수락한다[\s\S]{0,20}거절한다\s*$/.test(String(node.textContent || ''))) return null;   // 모델이 두 줄을 직접 써 버렸으면(스트레스 시험: 고마워 → 두 번 보임) 화면이 또 붙이지 않는다
    var box = doc.createElement('div'); box.className = 'npc-choices';
    ch.forEach(function (t) { var l = doc.createElement('div'); l.textContent = '-> ' + t; box.appendChild(l); });
    node.appendChild(box); return box;
  }
  var api = {
    lang: langOf, list: LIST, get: function () { return cur; }, set: set, ready: load, block: block,
    meta: function (id) { return find(LIST, id || cur) || LIST[0]; },
    // 지금 고른 말투 블록(질문 글은 예시 고르기에만 쓴다). 자료를 아직 못 읽었으면 ''.
    current: function (q) { return block(data, cur, q); },
    attachChoices: attachChoices,
    // 농담친구(Martes)는 평소 답 끝에도 개그 은행(data/jokes.json)의 아재개그 하나를 그대로 덧붙인다(모델이 짓지 않는다). 그 개그를 고를지 여부.
    wantsJoke: function () { return cur === 'martes'; },
    jokeText: function (j) { return j && j.q && j.a ? '\n\n덤으로 아재개그 하나!\n' + j.q + '\n답: ' + j.a : ''; },
    // 빈 화면 캐릭터 밑 한 줄: 고른 말투의 hello 중 무작위 하나. 그 말투에 hello 가 없으면 기본 것을 쓴다. 자료를 못 읽었으면 ''.
    hello: function (id, src) {   // src: 시험용으로 자료를 직접 넘길 때
      var d = (src || data) && Array.isArray((src || data).personas) ? (src || data).personas : [], p = find(d, id || cur), h = p && Array.isArray(p.hello) && p.hello.length ? p.hello : (find(d, 'lunes') || {}).hello;
      if (!Array.isArray(h) || !h.length) return '';
      return str(h[Math.floor(Math.random() * h.length)], 80);
    },
    choices: function () { return cur === 'jueves' ? ['수락한다', '거절한다'] : []; }
  };
  root.TaloricPersona = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.document) load();
})(typeof window !== 'undefined' ? window : globalThis);
