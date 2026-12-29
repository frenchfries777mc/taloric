/* 파일 카드: AI가 만든 문서, 코드, 표를 대화 안에 파일처럼 붙여 보여 준다. (TaloricArtifact)
   AI는 답 글 안에 <taloric-file name="이름.md"> … </taloric-file> 로 파일 내용을 적는다. 이 파일이 그것을 떼어 내
   카드(이름, 종류, 미리보기, 펼치기, 복사, 받기)로 그린다. AI의 글은 믿지 않는다.
   - 미리보기는 전부 textContent 로만 넣는다. 마크다운은 js/markdown.js(DOM 노드만 만든다)로만 그린다.
   - HTML 파일은 카드를 펼치면 격리 문서(sandbox/html.html, <iframe sandbox="allow-scripts">: same-origin 없음, 외부 요청은 CSP 로 전부 막힘)에서 실행해 보여 준다.
     카드를 접거나 「원문」으로 바꾸면 iframe 을 지워 실행을 끝낸다. 부모는 그 iframe 창에서 온 'ready' 메시지만 믿고 받는 값은 없다.
   - 자동으로 내려받지 않는다. 받기와 복사는 사용자가 누를 때만 한다.
   - 이름은 걸러서 쓴다(경로, 제어 문자, 방향 바꾸는 문자 제거. 실행 파일이 될 만한 확장자는 .txt 로).
   - 한 파일 3만 자, 한 답에 3개까지. 저장한 대화에도 남는다(msg.docs).
   순수 함수(parse, safeName, toDocs, toBlocks ...)는 Node 에서도 돌아간다(test/artifact.test.js). */
(function (root) {
  'use strict';

  var LIMITS = { files: 3, chars: 30000, name: 60, lines: 8, history: 12000 };
  var EXT = 'md txt csv tsv json html css js ts py xml yaml yml sql log bs docx xlsx pptx pdf'.split(' ');
  var OFFICE = { docx: 1, xlsx: 1, pptx: 1, pdf: 1 };   // 글로 적어 두고, 받을 때 진짜 파일로 만든다(js/office-make.js, pdf 는 js/pdfmake.js)
  var EXT_SET = {}; EXT.forEach(function (e) { EXT_SET[e] = 1; });
  var TAG = '<taloric-file', CLOSE = '</taloric-file>';
  var OPEN = /<taloric-file\s+name\s*=\s*"([^"\n<>]{1,120})"\s*>/;
  var RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

  // ---- 이름 ----
  function safeName(raw) {
    var s = String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g, '')   // 제어 문자, 안 보이는 문자, 글자 방향을 바꾸는 문자
      .split(/[\\/]/).pop()
      .replace(/[:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim()
      .replace(/^\.+/, '').replace(/[. ]+$/, '');
    var m = /^(.*?)(?:\.([A-Za-z0-9]{1,8}))?$/.exec(s), base = m[1], ext = (m[2] || '').toLowerCase();
    if (!ext || !EXT_SET[ext]) { base = s; ext = 'txt'; }   // 모르는 확장자(exe, bat ...)는 뒤에 .txt 를 붙여 그냥 글자 파일로 만든다
    base = base.slice(0, LIMITS.name).replace(/[. ]+$/, '');
    if (!base) base = '파일';
    if (RESERVED.test(base)) base = '_' + base;
    return base + '.' + ext;
  }
  function extOf(name) { var m = /\.([a-z0-9]+)$/.exec(String(name)); return m ? m[1] : 'txt'; }

  // ---- 답 글에서 파일 떼어 내기 ----
  // 코드 블록(```)으로 한 번 더 싼 내용은 벗긴다. 내용 안에 다른 코드 블록 줄이 또 있으면 문서의 일부이니 그대로 둔다.
  function unfence(c, done) {
    var f = /^(`{3,}|~{3,})[\w+.-]*[ \t]*\n/.exec(c);
    if (!f) return c;
    var inner = c.slice(f[0].length), closed = /\n?(`{3,}|~{3,})[ \t]*$/.exec(inner);
    if (done && !closed) return c;
    if (closed) inner = inner.slice(0, closed.index);
    return /^(`{3,}|~{3,})/m.test(inner) ? c : inner;
  }
  function isPartialOpen(t) { return t.length <= 140 && (TAG.indexOf(t) === 0 || (t.indexOf(TAG) === 0 && t.indexOf('>') < 0)); }

  // final=false 는 글이 아직 오는 중: 덜 온 여는 태그와 닫는 태그 조각은 화면에 내지 않는다.
  // 돌려주는 값: {text: 파일을 뺀 글, files: [{name, ext, text, done, cut}]}
  function parse(input, final) {
    var s = String(input == null ? '' : input).replace(/\r\n?/g, '\n'), prose = '', files = [], pos = 0, over = 0;
    for (;;) {
      var rest = s.slice(pos), m = OPEN.exec(rest);
      if (!m) {
        var lt = rest.lastIndexOf('<');
        if (!final && lt >= 0 && isPartialOpen(rest.slice(lt))) rest = rest.slice(0, lt);
        prose += rest;
        break;
      }
      prose += rest.slice(0, m.index);
      var from = pos + m.index + m[0].length, end = s.indexOf(CLOSE, from), done = end >= 0;
      var body = done ? s.slice(from, end) : s.slice(from);
      if (!done && !final) { var i = body.lastIndexOf('<'); if (i >= 0 && CLOSE.indexOf(body.slice(i)) === 0) body = body.slice(0, i); }
      pos = done ? end + CLOSE.length : s.length;
      body = unfence(body.replace(/^\n+/, '').replace(/\s+$/, ''), done).replace(/\s+$/, '');
      if (files.length >= LIMITS.files) over++;
      else {
        var cut = !done && !!final;   // 닫는 태그 없이 끝났다: 답이 중간에 잘렸다
        if (body.length > LIMITS.chars) { body = body.slice(0, LIMITS.chars); cut = true; }
        var name = safeName(m[1]);
        files.push({ name: name, ext: extOf(name), text: body, done: done, cut: cut });
      }
      if (!done) break;
    }
    if (over) prose += '\n\n(파일은 한 번에 ' + LIMITS.files + '개까지만 보여 드려요.)';
    return { text: prose.replace(/\n{3,}/g, '\n\n').trim(), files: files };
  }

  // 저장용({name, text, cut}). 불러올 때도 같은 걸러내기를 거친다.
  function toDocs(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (f) {
      if (out.length >= LIMITS.files || !f || typeof f.name !== 'string' || typeof f.text !== 'string') return;
      var name = safeName(f.name), d = { name: name, text: f.text.slice(0, LIMITS.chars) };
      if (f.cut || f.text.length > LIMITS.chars) d.cut = true;
      if (f.gone) { d.gone = true; d.text = ''; if (f.removed) d.removed = true; }
      out.push(d);
    });
    return out;
  }

  // 이전 답에 만든 파일을 AI 가 다시 볼 수 있게 하는 글(고쳐 달라는 부탁에 필요하다). 너무 길면 뒤를 자른다.
  function toBlocks(docs) {
    var budget = LIMITS.history, out = '';
    (Array.isArray(docs) ? docs : []).forEach(function (d) {
      if (!d || !d.text || budget <= 0) return;
      var t = d.text.slice(0, budget), note = t.length < d.text.length ? '\n(이 뒤는 줄였어요)' : '';
      budget -= t.length;
      out += '\n\n' + TAG + ' name="' + d.name + '">\n' + t.replace(/<\/taloric-file>/gi, '<\\/taloric-file>') + note + '\n' + CLOSE;
    });
    return out;
  }

  // ---- 설정(기본은 켜짐). 끄면 AI 에게 파일 만드는 법을 알려 주지 않는다. 이미 만든 카드와 AI가 보낸 파일 글은 계속 카드로 보인다. ----
  function enabled() { return true; }   // 설정 스위치를 없앴다: 예전에 저장된 꺼짐 값은 무시한다

  // 코딩·파일 부탁인지 글자 규칙으로 후보만 모은다(AI 를 더 부르지 않는다). 파일로 줄지 말지는 안내를 받은 모델이 정한다.
  // 고른 모델(Metis·Fledge)은 폴더·Haiku 길과 달리 방금 보낸 말 앞에 붙는 안내를 못 받아서, 후보일 때만 안내를 자료 칸에 넣는다(js/agent.js).
  // 돌려주는 값: 'code'(코드를 짜 달라는 말), 'file'(파일 이름·형식을 말했거나 앞서 만든 파일을 고치는 말), '' (해당 없음)
  var CODE_NOUN = /(코드|코딩|프로그램|스크립트|함수|클래스|알고리즘|웹\s*페이지|홈페이지|웹\s*사이트|웹앱|앱|애플리케이션|게임|계산기|위젯|봇|html|css|javascript|python|typescript|react|sql|bash|파이썬|자바\s*스크립트|리액트|c\+\+|rust)/i;
  var BEACON = /beacon\s?script|비콘\s?스크립트|\.bs\b|비콘\s?폴.*(?:모드|스크립트)/i;   // 비콘폴 모드 언어(BeaconScript)
  var BUILD = /(짜\s*(?:줘|주|봐|달)|짜줘|만들|작성|써\s*(?:줘|주|봐)|구현|개발|생성|제작|코딩해)/;
  var FILE_FMT = /(파일|\b(?:html|txt|csv|json|md|docx|xlsx|pptx)\b|워드|엑셀|파워\s*포인트|ppt|다운로드|내려\s*받)/i;
  var ASK = /(줘|주세요|주라|달라|해\s*봐|해봐|부탁)/;
  function wants(text, prevDocs) {
    var t = String(text == null ? '' : text);
    if (!t.trim()) return '';
    if ((CODE_NOUN.test(t) || BEACON.test(t)) && BUILD.test(t)) return 'code';
    if (FILE_FMT.test(t) && (BUILD.test(t) || ASK.test(t))) return 'file';
    return prevDocs ? 'file' : '';
  }
  var CODE_RULE = /*i18n-skip*/ '코드를 짜 달라는 부탁이면 답 본문에는 코드를 쓰지 말고(길면 글자 수 제한에 잘려요) 반드시 위 모양의 파일 하나로 주세요. ' +
    /*i18n-skip*/ '웹 화면이나 자바스크립트로 돌아가는 것은 html 한 파일에 모두 넣고, 다른 언어는 py, js, ts, sql 처럼 알맞은 확장자로, 잘 모르겠으면 txt 로 하세요. ' +
    /*i18n-skip*/ 'BeaconScript(비콘폴 모드 언어) 코드는 이름.bs 파일로 주세요. ' +
    /*i18n-skip*/ '파일 앞뒤에는 한두 문장으로 무엇인지만 쓰고, 파일 안의 코드를 설명 글에 또 쓰지 마세요.';
  // kind 가 'code' 이면 「코드는 파일로」 줄을 더한다.
  function instructionFor(kind) { return instruction() + (kind === 'code' ? '\n' + CODE_RULE : ''); }

  // 서버 AI 에게 보내는 안내(방금 보낸 말 앞에 붙는다).
  function instruction() {
    return '[파일 만들기 켜짐: 사용자가 문서, 코드, 표(CSV), JSON 처럼 따로 저장할 만한 결과물을 부탁하면 답 글 안에 아래 모양으로 파일을 넣으세요. 짧은 답이나 설명에는 쓰지 마세요. ' +
      '<taloric-file name="이름.확장자"> 줄바꿈 파일 내용 줄바꿈 </taloric-file> ' +
      '이름은 짧게, 확장자는 ' + EXT.join(', ') + /*i18n-skip*/ ' 중에서 고르세요. ' +
      /*i18n-skip*/ '워드·엑셀·파워포인트·PDF 파일이 필요하면 docx, xlsx, pptx, pdf 로 이름을 짓고 내용은 글로 쓰세요(받을 때 진짜 파일이 돼요): ' +
      /*i18n-skip*/ 'docx 와 pdf 는 마크다운(# 제목, - 목록, 1. 번호, | 표 |, **굵게**), ' +
      /*i18n-skip*/ 'xlsx 는 CSV(첫 줄은 머리글, 쉼표가 든 칸은 큰따옴표로 감싸기, 시트를 나눌 땐 한 줄에 === 시트: 이름, 합계 같은 계산은 =SUM(B2:B9) 수식으로 쓰고 숫자에는 단위 글자를 붙이지 마세요), ' +
      /*i18n-skip*/ 'pptx 는 슬라이드마다 --- 줄로 나누고 첫 줄은 # 제목, 아래는 - 글머리(한 슬라이드에 6줄 안쪽, 첫 슬라이드는 # 제목과 한 줄 부제만). ' + '파일 안에는 이 태그를 다시 쓰지 마세요. 한 답에 파일은 ' + LIMITS.files + '개까지, 한 파일은 ' + LIMITS.chars + '자 안으로 쓰세요. ' +
      /*i18n-skip*/'html 파일은 카드를 펼치면 바로 실행돼 보이지만 인터넷에 접속하지 못하니(외부 스크립트, 글꼴, 이미지 주소 금지) 스타일과 스크립트를 한 파일 안에 모두 넣고, 그림은 SVG 나 data: 주소로 넣으세요. ' +
      '파일 앞뒤에는 한두 문장으로 무엇인지만 설명하고, 파일 내용을 설명 글에 또 쓰지 마세요. 폴더가 연결돼 있고 사용자가 폴더에 저장하라고 했을 때는 folder_write 를 쓰세요.]';
  }

  // ---- 화면 ----
  function doc() { return root.document; }
  function el(tag, cls, text) { var e = doc().createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kb(n) { return n < 1024 ? n + 'B' : (n / 1024).toFixed(1) + 'KB'; }
  function bytes(t) { try { return new Blob([t]).size; } catch (e) { return t.length; } }
  function lineCount(t) { return t ? t.split('\n').length : 0; }
  var ICON = '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9.5 13h6M9.5 16.5h6"/>';

  function icon() {
    var NS = 'http://www.w3.org/2000/svg', box = el('span', 'fc-ic'), svg = doc().createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICON;   // 위의 고정 문자열만 넣는다
    box.appendChild(svg);
    return box;
  }

  function copyText(t) {
    var nav = root.navigator;
    if (nav && nav.clipboard && nav.clipboard.writeText) return nav.clipboard.writeText(t);
    return new Promise(function (ok, no) {
      var ta = el('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      doc().body.appendChild(ta); ta.select();
      var yes = false; try { yes = doc().execCommand('copy'); } catch (e) { /* 아래에서 실패로 */ }
      ta.remove();
      if (yes) ok(); else no(new Error('copy'));
    });
  }

  function download(f) {
    if (OFFICE[f.ext] && root.TaloricOfficeUI) return root.TaloricOfficeUI.download(f.ext, f.text, f.name);
    var data = f.text + (f.text ? '\n' : '');
    if (f.ext === 'csv' || f.ext === 'tsv') data = '﻿' + data;   // 엑셀이 한글을 깨뜨리지 않게
    var url = root.URL.createObjectURL(new Blob([data], { type: 'text/plain;charset=utf-8' }));
    var a = el('a'); a.href = url; a.download = f.name; a.rel = 'noopener'; a.hidden = true;
    doc().body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { root.URL.revokeObjectURL(url); }, 10000);
  }

  // ---- HTML 실행 미리보기 ----
  var RUN_PATH = 'sandbox/html.html', runners = [], listening = false;
  function onRunMsg(ev) {
    var m = ev.data;
    if (!m || m.k !== 'ready') return;
    for (var i = 0; i < runners.length; i++) {
      var r = runners[i];
      if (r.frame.contentWindow && ev.source === r.frame.contentWindow && !r.sent) { r.sent = true; r.frame.contentWindow.postMessage({ k: 'show', html: r.html }, '*'); }
    }
  }
  // 격리 iframe 을 만든다. box 에 붙이고 stop() 을 돌려준다(iframe 을 지우면 안의 스크립트도 함께 끝난다).
  function startRun(box, html) {
    if (!listening) { root.addEventListener('message', onRunMsg); listening = true; }
    var f = doc().createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');   // allow-same-origin, allow-popups, allow-top-navigation, allow-forms 는 절대 주지 않는다
    f.setAttribute('referrerpolicy', 'no-referrer'); f.setAttribute('title', 'HTML 실행 미리보기'); f.className = 'fc-frame';
    var r = { frame: f, html: html, sent: false };
    runners.push(r);
    f.src = RUN_PATH;
    box.appendChild(f);
    return function stop() { var i = runners.indexOf(r); if (i >= 0) runners.splice(i, 1); try { f.remove(); } catch (e) { /* 이미 없음 */ } };
  }

  function buildCard() {
    var card = el('div', 'file-card'), st = { open: false, raw: false, f: null, timer: null }, id = 'fc' + Math.random().toString(36).slice(2, 8);
    var head = el('div', 'fc-head'), t = el('div', 'fc-t'), name = el('b', 'fc-name'), meta = el('span', 'fc-meta'), acts = el('div', 'fc-acts');
    t.appendChild(name); t.appendChild(meta);
    var tog = el('button', 'fc-btn fc-toggle', '펼치기'), mode = el('button', 'fc-btn fc-mode', '원문'), cp = el('button', 'fc-btn fc-copy', '복사'), dl = el('button', 'fc-btn fc-dl', '받기'), ok = el('span', 'fc-ok');
    [tog, mode, cp, dl].forEach(function (b) { b.type = 'button'; });
    tog.setAttribute('aria-expanded', 'false'); tog.setAttribute('aria-controls', id);
    ok.setAttribute('role', 'status');
    acts.appendChild(tog); acts.appendChild(mode); acts.appendChild(cp); acts.appendChild(dl); acts.appendChild(ok);
    head.appendChild(icon()); head.appendChild(t); head.appendChild(acts);
    var pre = el('pre', 'fc-prev'), code = el('code'), md = el('div', 'bubble md fc-md'), run = el('div', 'fc-run');
    pre.id = id; pre.appendChild(code); pre.tabIndex = 0; pre.setAttribute('aria-label', '파일 내용');
    card.appendChild(head); card.appendChild(pre); card.appendChild(md); card.appendChild(run);
    var stopRun = null, ranText = null;

    function say(msg) { ok.textContent = msg; clearTimeout(st.timer); st.timer = setTimeout(function () { ok.textContent = ''; }, 2200); }
    tog.addEventListener('click', function () { st.open = !st.open; paint(); });
    mode.addEventListener('click', function () { st.raw = !st.raw; paint(); });
    cp.addEventListener('click', function () { copyText(st.f.text).then(function () { say('복사했어요'); }, function () { say('복사하지 못했어요'); }); });
    dl.addEventListener('click', function () { try { Promise.resolve(download(st.f)).then(function () { say('내려받았어요'); }, function () { say('내려받지 못했어요'); }); } catch (e) { say('내려받지 못했어요'); } });

    function paint() {
      var f = st.f, live = !f.done && !f.final, gone = !!f.gone, rendered = (f.ext === 'md' || f.ext === 'docx' || f.ext === 'pdf') && st.open && !st.raw && !live && !gone && !!root.TaloricMarkdown;
      var running = f.ext === 'html' && st.open && !st.raw && !live && !gone && !!f.text && typeof root.addEventListener === 'function';
      card.dataset.state = gone ? 'gone' : live ? 'live' : 'done';
      card.classList.toggle('open', st.open);
      name.textContent = f.name; name.title = f.name;
      var n = lineCount(f.text);
      meta.textContent = gone ? (f.removed ? '되돌리기로 지웠어요' : '저장 공간이 모자라 내용이 지워졌어요') :
        live ? '파일 만드는 중' :
        f.ext.toUpperCase() + ' · ' + (OFFICE[f.ext] && root.TaloricOfficeUI && root.TaloricOfficeUI.info(f.ext, f.text) || n + '줄') + (OFFICE[f.ext] ? '' : ' · ' + kb(bytes(f.text))) + (f.cut ? ' · 일부만 있을 수 있어요' : '');
      tog.textContent = st.open ? '접기' : '펼치기'; tog.setAttribute('aria-expanded', String(st.open));
      tog.hidden = gone;
      mode.hidden = !((f.ext === 'md' || f.ext === 'docx' || f.ext === 'pdf' || f.ext === 'html') && st.open && !live && !gone); mode.textContent = st.raw ? (f.ext === 'html' ? '실행' : '미리보기') : '원문';
      cp.disabled = dl.disabled = live || gone || !f.text;
      pre.hidden = rendered || running || gone; md.hidden = !rendered; run.hidden = !running;
      if (!running || ranText !== f.text) { if (stopRun) { stopRun(); stopRun = null; } ranText = null; }
      if (running && !stopRun) { stopRun = startRun(run, f.text); ranText = f.text; }
      if (!pre.hidden) {
        var shown = st.open ? f.text : f.text.split('\n', LIMITS.lines + 1).slice(0, LIMITS.lines).join('\n');
        if (code.textContent !== shown) code.textContent = shown;
        pre.classList.toggle('more', !st.open && n > LIMITS.lines);   // 줄임 표시는 CSS 가 그린다
      }
      if (rendered && md.getAttribute('data-src') !== f.text) { root.TaloricMarkdown.render(md, f.text); md.setAttribute('data-src', f.text); }
    }
    card._set = function (f) { st.f = f; paint(); };
    return card;
  }

  // node(.msg) 안의 파일 카드 묶음을 files 에 맞춘다. 이미 있는 카드는 펼친 상태를 그대로 두고 내용만 바꾼다.
  // final=true 는 글이 끝났다는 뜻(닫는 태그 없이 끝난 파일은 "일부만 있을 수 있어요").
  function sync(node, files, final) {
    var box = node.querySelector(':scope > .files');
    if (!files || !files.length) { if (box) box.remove(); return; }
    if (!box) {
      box = el('div', 'files'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'AI가 만든 파일');
      var b = node.firstChild;
      node.insertBefore(box, b ? b.nextSibling : null);
    }
    files.forEach(function (f, i) {
      var card = box.children[i];
      if (!card) { card = buildCard(); box.appendChild(card); }
      card._set({ name: f.name, ext: f.ext || extOf(f.name), text: f.text || '', done: f.done !== false, cut: !!f.cut, gone: !!f.gone, removed: !!f.removed, final: !!final });
    });
    while (box.children.length > files.length) box.lastChild.remove();
  }

  var api = {
    LIMITS: LIMITS, EXT: EXT, parse: parse, safeName: safeName, toDocs: toDocs, toBlocks: toBlocks, enabled: enabled,
    instruction: instruction, instructionFor: instructionFor, wants: wants, sync: sync, _copy: copyText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TaloricArtifact = api;
})(typeof window !== 'undefined' ? window : globalThis);
