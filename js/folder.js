/* 사용자가 고른 폴더 안의 글자 파일을 읽고, 만들고, 고친다. (TaloricFolder)
   - 크롬·엣지(PC): File System Access API 로 그 폴더에 직접 쓴다.
   - 그 밖의 브라우저: 폴더를 읽기만 하고(메모리에 올림), 고친 파일은 다운로드로 내려 준다.
   쓰기는 항상 prepareWrite(미리보기 만들기) → 사용자 승인 → commitWrite 순서이고, 덮어쓰기 전에는 옛 파일을 백업한다.
   경로 검사와 줄 비교는 folder-core.js 에 있다. */
(function () {
  'use strict';
  var Core = window.TaloricFolderCore, L = Core.LIMITS;
  var LEDGER_KEY = 'taloric.v1.undo', LEDGER_MAX = 50, LOCAL_KEEP = 20;

  var ad = null, folderName = '';

  function err(msg, code) { var e = new Error(msg); e.code = code || 'folder'; return e; }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 공간이 막혀도 이 탭에서는 계속 */ } }
  var ledger = (lsGet(LEDGER_KEY) || []).filter(function (x) { return x && typeof x.id === 'string'; });
  function saveLedger() { if (ledger.length > LEDGER_MAX) ledger.length = LEDGER_MAX; lsSet(LEDGER_KEY, ledger); }

  // ---- 어댑터: 진짜 폴더 ----
  function realAdapter(h) {
    var a = {
      kind: 'real',
      dir: function (parts, create) {
        var d = Promise.resolve(h);
        parts.forEach(function (p) { d = d.then(function (x) { return x.getDirectoryHandle(p, { create: !!create }); }); });
        return d;
      },
      listDir: function (parts) {
        return a.dir(parts, false).then(function (d) {
          var out = [], it = d.entries();
          function next() {
            return it.next().then(function (r) {
              if (r.done) return out;
              out.push({ name: r.value[0], isDir: r.value[1].kind === 'directory', handle: r.value[1] });
              return next();
            });
          }
          return next();
        });
      },
      getBytes: function (parts) {
        return a.dir(parts.slice(0, -1), false).then(function (d) { return d.getFileHandle(parts[parts.length - 1]); })
          .then(function (fh) { return fh.getFile(); })
          .then(function (f) {
            if (f.size > L.readBytes) throw err('파일이 너무 커요 (최대 1MB)', 'big');
            return f.arrayBuffer().then(function (b) { return new Uint8Array(b); });
          })
          .catch(function (e) { if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null; throw e; });
      },
      putBytes: function (parts, bytes) {
        return a.dir(parts.slice(0, -1), true).then(function (d) { return d.getFileHandle(parts[parts.length - 1], { create: true }); })
          .then(function (fh) { return fh.createWritable(); })
          .then(function (w) { return w.write(bytes).then(function () { return w.close(); }); });
      },
      removeFile: function (parts) {
        return a.dir(parts.slice(0, -1), false).then(function (d) { return d.removeEntry(parts[parts.length - 1]); });
      },
      removeDir: function (parts) {
        return a.dir(parts.slice(0, -1), false).then(function (d) { return d.removeEntry(parts[parts.length - 1], { recursive: true }); });
      },
      dirExists: function (parts) {
        return a.dir(parts, false).then(function () { return true; }, function (e) { if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return false; throw e; });
      },
      ensurePerm: function (write) {
        if (!h.queryPermission) return Promise.resolve(true);
        var o = { mode: write ? 'readwrite' : 'read' };
        return h.queryPermission(o).then(function (s) {
          if (s === 'granted') return true;
          return h.requestPermission(o).then(function (s2) { return s2 === 'granted'; });
        });
      }
    };
    return a;
  }

  // ---- 어댑터: 읽기만 되는 폴더(Firefox, Safari 등). 고친 파일은 다운로드로 내려 준다 ----
  function virtualAdapter(files) {   // files: Map 경로 → File 또는 Uint8Array
    var a = {
      kind: 'virtual',
      listDir: function (parts) {
        var pre = parts.length ? parts.join('/') + '/' : '', seen = {}, out = [];
        files.forEach(function (_, p) {
          if (p.indexOf(pre) !== 0) return;
          var rest = p.slice(pre.length), i = rest.indexOf('/'), name = i < 0 ? rest : rest.slice(0, i);
          if (seen[name]) return; seen[name] = 1;
          out.push({ name: name, isDir: i >= 0 });
        });
        return Promise.resolve(out);
      },
      getBytes: function (parts) {
        var f = files.get(parts.join('/'));
        if (!f) return Promise.resolve(null);
        if (f instanceof Uint8Array) return Promise.resolve(f);
        if (f.size > L.readBytes) return Promise.reject(err('파일이 너무 커요 (최대 1MB)', 'big'));
        return f.arrayBuffer().then(function (b) { return new Uint8Array(b); });
      },
      putBytes: function (parts, bytes) {
        files.set(parts.join('/'), bytes);
        var blob = new Blob([bytes], { type: 'text/plain;charset=utf-8' }), url = URL.createObjectURL(blob), x = document.createElement('a');
        x.href = url; x.download = parts[parts.length - 1]; x.style.display = 'none';
        document.body.appendChild(x); x.click();
        setTimeout(function () { URL.revokeObjectURL(url); x.remove(); }, 4000);
        return Promise.resolve();
      },
      removeFile: function () { return Promise.reject(err('이 브라우저에서는 지울 수 없어요')); },
      removeDir: function () { return Promise.resolve(); },
      dirExists: function (parts) { return a.listDir(parts).then(function (l) { return l.length > 0; }); },
      ensurePerm: function () { return Promise.resolve(true); }
    };
    return a;
  }

  // ---- 연결 ----
  function supported() { return typeof window.showDirectoryPicker === 'function'; }

  function setHandle(h, name) { ad = realAdapter(h); folderName = name || h.name || '폴더'; return folderName; }

  function pickReal() {
    return window.showDirectoryPicker({ mode: 'readwrite', id: 'taloric' }).then(function (h) { return setHandle(h, h.name); });
  }

  function pickVirtual() {
    return new Promise(function (res, rej) {
      var i = document.createElement('input');
      i.type = 'file'; i.multiple = true; i.setAttribute('webkitdirectory', ''); i.style.display = 'none';
      document.body.appendChild(i);
      i.addEventListener('cancel', function () { i.remove(); var e = new Error('취소'); e.name = 'AbortError'; rej(e); });
      i.addEventListener('change', function () {
        var map = new Map(), name = '폴더', n = 0;
        Array.prototype.forEach.call(i.files, function (f) {
          var rel = f.webkitRelativePath || f.name, parts = rel.split('/');
          if (parts.length > 1) { name = parts[0]; parts = parts.slice(1); }
          var r = Core.filePath(parts.join('/'));
          if (!r.ok || f.size > L.readBytes || n >= 2000) return;
          map.set(r.path, f); n++;
        });
        i.remove();
        if (!n) { var e = new Error('읽을 수 있는 글자 파일이 없어요'); e.code = 'empty'; rej(e); return; }
        ad = virtualAdapter(map); folderName = name; res(name);
      });
      i.click();
    });
  }

  function pick() { return supported() ? pickReal() : pickVirtual(); }
  function disconnect() { ad = null; folderName = ''; }
  function connected() { return !!ad; }
  function mode() { return ad ? ad.kind : (supported() ? 'real' : 'virtual'); }
  function name() { return folderName; }
  function need() { if (!ad) throw err('먼저 폴더를 연결해 주세요', 'nofolder'); return ad; }

  // ---- 목록과 읽기 ----
  function list(path) {
    var a, d;
    try { a = need(); d = Core.dirPath(path); } catch (e) { return Promise.reject(e); }
    if (!d.ok) return Promise.reject(err(d.why, 'path'));
    var out = [], truncated = false;
    function walk(parts, depth) {
      return a.listDir(parts).then(function (items) {
        items = items.filter(function (it) { return Core.visibleName(it.name, it.isDir); })
          .sort(function (x, y) { return x.isDir === y.isDir ? (x.name < y.name ? -1 : 1) : (x.isDir ? -1 : 1); });
        var chain = Promise.resolve();
        items.forEach(function (it) {
          chain = chain.then(function () {
            if (out.length >= L.listEntries) { truncated = true; return; }
            var p = parts.concat(it.name).join('/');
            if (it.isDir) {
              out.push({ path: p + '/', type: 'dir' });
              return depth < L.listDepth ? walk(parts.concat(it.name), depth + 1) : undefined;
            }
            return a.getBytes(parts.concat(it.name)).then(function (b) { out.push({ path: p, type: 'file', bytes: b ? b.length : 0 }); }, function () { out.push({ path: p, type: 'file', bytes: -1 }); });
          });
        });
        return chain;
      });
    }
    return a.ensurePerm(false).then(function (ok) {
      if (!ok) throw err('폴더를 읽을 권한이 없어요', 'perm');
      return a.dirExists(d.parts);
    }).then(function (ex) {
      if (!ex && d.parts.length) throw err('그런 폴더가 없어요', 'missing');
      return walk(d.parts, 1);
    }).then(function () { return { entries: out, truncated: truncated }; });
  }

  function readFile(parts) {
    return need().getBytes(parts).then(function (b) {
      if (!b) return null;
      var dec = Core.decode(b);
      if (!dec) throw err('글자(UTF-8) 파일이 아니라서 열지 않았어요', 'encoding');
      return Core.sha256(b).then(function (h) { return { text: dec.text, bom: dec.bom, hash: h, size: b.length }; });
    });
  }

  function read(path) {
    var f = Core.filePath(path), a;
    if (!f.ok) return Promise.reject(err(f.why, 'path'));
    try { a = need(); } catch (e) { return Promise.reject(e); }
    return a.ensurePerm(false).then(function (ok) {
      if (!ok) throw err('폴더를 읽을 권한이 없어요', 'perm');
      return readFile(f.parts);
    }).then(function (r) {
      if (!r) throw err('그런 파일이 없어요', 'missing');
      var c = Core.cutForModel(r.text);
      return { path: f.path, text: c.text, cut: c.cut, chars: r.text.length, bytes: r.size };
    });
  }

  // ---- 쓰기: 미리보기 만들기 ----
  function prepareWrite(path, newText) {
    var f = Core.filePath(path), a;
    if (!f.ok) return Promise.reject(err(f.why, 'path'));
    if (typeof newText !== 'string') return Promise.reject(err('쓸 내용이 글자가 아니에요', 'content'));
    try { a = need(); } catch (e) { return Promise.reject(e); }
    return a.ensurePerm(false).then(function (ok) {
      if (!ok) throw err('폴더를 읽을 권한이 없어요', 'perm');
      return readFile(f.parts);
    }).then(function (old) {
      if (old && old.text.length > L.modelChars) throw err('파일이 너무 커서 통째로 덮어쓸 수 없어요. 새 이름으로 저장해 달라고 해 주세요', 'big');
      var text = Core.matchEol(old ? old.text : '', newText), bom = old ? old.bom : false;
      var bytes = Core.encode(text, bom);
      if (bytes.length > L.writeBytes) throw err('내용이 너무 길어요 (최대 1MB)', 'big');
      if (old && old.text === text) return { unchanged: true, path: f.path };
      return a.dirExists(f.parts.slice(0, -1)).then(function (dirOk) {
        return Core.sha256(bytes).then(function (nh) {
          return {
            path: f.path, parts: f.parts, name: f.name, exists: !!old, createsDirs: f.parts.length > 1 && !dirOk,
            oldText: old ? old.text : '', oldHash: old ? old.hash : '', bom: bom,
            newText: text, newHash: nh, diff: Core.diffLines(old ? old.text : '', text), bytes: bytes.length
          };
        });
      });
    });
  }

  // ---- 쓰기: 백업 ----
  function stamp(d) { function p(n) { return ('0' + n).slice(-2); } return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }

  function pruneLocal(a) {
    return a.listDir([Core.BACKUP_DIR]).then(function (items) {
      var names = items.filter(function (i) { return i.isDir; }).map(function (i) { return i.name; }).sort();
      var drop = names.slice(0, Math.max(0, names.length - LOCAL_KEEP)), chain = Promise.resolve();
      drop.forEach(function (n) { chain = chain.then(function () { return a.removeDir([Core.BACKUP_DIR, n]); }); });
      return chain;
    }).catch(function () { /* 정리는 못 해도 괜찮다 */ });
  }

  // 옛 내용을 서버(로그인했을 때)에 두고, 안 되면 폴더 안 .taloric-backup 에 둔다. 둘 다 안 되면 쓰지 않는다.
  function backup(a, parts, path, oldBytes, oldText, bom, server) {
    var tryServer = server && server.available && server.available()
      ? server.put({ folder: folderName, path: path, content: oldText, bom: bom }).then(function (id) { return { kind: 'server', id: id }; }, function () { return null; })
      : Promise.resolve(null);
    return tryServer.then(function (b) {
      if (b) return b;
      if (a.kind !== 'real') throw err('백업을 만들 수 없어서 쓰지 않았어요', 'backup');
      var dir = stamp(new Date()) + '-' + Math.random().toString(36).slice(2, 6);   // 같은 초에 두 번 백업해도 서로 덮지 않게
      return a.putBytes([Core.BACKUP_DIR, dir].concat(parts), oldBytes).then(function () { return pruneLocal(a); }).then(function () {
        return { kind: 'local', path: Core.BACKUP_DIR + '/' + dir + '/' + parts.join('/') };
      }, function () { throw err('백업을 만들 수 없어서 쓰지 않았어요', 'backup'); });
    });
  }

  function newId() { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // ---- 쓰기: 실제로 쓰기 (사용자가 승인한 뒤에만 부른다) ----
  function commitWrite(prep, opts) {
    opts = opts || {};
    var a;
    try { a = need(); } catch (e) { return Promise.reject(e); }
    if (!prep || !prep.parts) return Promise.reject(err('쓸 준비가 안 됐어요'));
    return a.ensurePerm(true).then(function (ok) {
      if (!ok) throw err('이 폴더에 쓸 권한을 주지 않았어요', 'perm');
      return a.getBytes(prep.parts);
    }).then(function (cur) {
      // 미리보기를 만든 뒤 파일이 바뀌었으면 쓰지 않는다
      var curDec = cur && Core.decode(cur);
      if (prep.exists) {
        if (!cur || !curDec) throw err('파일이 그 사이에 바뀌었어요. 다시 읽고 시도해 주세요', 'stale');
        return Core.sha256(cur).then(function (h) {
          if (h !== prep.oldHash) throw err('파일이 그 사이에 바뀌어서 쓰지 않았어요. 다시 읽고 시도해 주세요', 'stale');
          return backup(a, prep.parts, prep.path, cur, curDec.text, curDec.bom, opts.server);
        });
      }
      if (cur) throw err('같은 이름의 파일이 그 사이에 생겨서 쓰지 않았어요', 'stale');
      return null;
    }).then(function (bk) {
      return a.putBytes(prep.parts, Core.encode(prep.newText, prep.bom)).then(function () { return bk; });
    }).then(function (bk) {
      if (a.kind !== 'real') return bk;
      return a.getBytes(prep.parts).then(function (b) { return b && Core.sha256(b); }).then(function (h) {
        if (h !== prep.newHash) throw err('쓴 뒤 확인에서 내용이 달라요. 파일을 직접 확인해 주세요', 'verify');
        return bk;
      });
    }).then(function (bk) {
      var entry = { id: newId(), t: Date.now(), folder: folderName, path: prep.path, kind: prep.exists ? 'overwrite' : 'create',
        newHash: prep.newHash, backup: bk, mode: a.kind, undone: false };
      if (a.kind === 'real') { ledger.unshift(entry); saveLedger(); }
      return entry;
    });
  }

  // ---- 되돌리기 ----
  function backupText(entry, server) {
    var b = entry.backup;
    if (!b) return Promise.reject(err('이 변경에는 되돌릴 백업이 없어요'));
    if (b.kind === 'server') {
      if (!server || !server.get) return Promise.reject(err('서버 백업을 가져올 수 없어요', 'backup'));
      return server.get(b.id).then(function (r) { return { text: r.content, bom: !!r.bom }; });
    }
    var parts = b.path.split('/');
    return need().getBytes(parts).then(function (bytes) {
      if (!bytes) throw err('폴더 안 백업 파일이 없어요 (지웠나요?)', 'backup');
      var dec = Core.decode(bytes);
      if (!dec) throw err('백업을 읽지 못했어요', 'backup');
      return { text: dec.text, bom: dec.bom };
    });
  }

  function undo(entry, opts) {
    opts = opts || {};
    var a, f = Core.filePath(entry.path);
    try { a = need(); } catch (e) { return Promise.reject(e); }
    if (a.kind !== 'real') return Promise.reject(err('이 브라우저에서는 되돌릴 수 없어요'));
    if (!f.ok) return Promise.reject(err(f.why, 'path'));
    if (entry.folder && entry.folder !== folderName) return Promise.reject(err('"' + entry.folder + '" 폴더를 연결한 뒤에 되돌려 주세요', 'folder'));
    return a.ensurePerm(true).then(function (ok) {
      if (!ok) throw err('이 폴더에 쓸 권한을 주지 않았어요', 'perm');
      return a.getBytes(f.parts);
    }).then(function (cur) {
      if (!cur) throw err('그 파일이 지금 없어서 되돌릴 게 없어요', 'missing');
      return Core.sha256(cur).then(function (h) {
        if (h !== entry.newHash) throw err('그 뒤에 파일이 또 바뀌어서 그대로 두었어요', 'stale');
        var curDec = Core.decode(cur);
        // 되돌리기도 지금 상태를 백업해 둔다
        return backup(a, f.parts, f.path, cur, curDec ? curDec.text : '', curDec ? curDec.bom : false, opts.server).then(function (bk) {
          if (entry.kind === 'create') return a.removeFile(f.parts).then(function () { return bk; });
          return backupText(entry, opts.server).then(function (old) {
            return a.putBytes(f.parts, Core.encode(old.text, old.bom)).then(function () { return bk; });
          });
        });
      });
    }).then(function (bk) {
      entry.undone = true; saveLedger();
      return { ok: true, backup: bk };
    });
  }

  function recent() { return ledger.filter(function (e) { return !e.undone; }).slice(0, 10); }
  function clearLedger() { ledger = []; saveLedger(); }

  // ---- 그림 고르기용(스킬 프로필 사진): 읽기만 한다. 글자 파일 도구와 별개라서 AI에게는 안 보인다 ----
  var IMG_EXT = { png: 1, jpg: 1, jpeg: 1, webp: 1 };
  function imgExt(name) { var m = /\.([A-Za-z0-9]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }
  function listImages() {
    var a;
    try { a = need(); } catch (e) { return Promise.reject(e); }
    var out = [], MAX = 60;
    function walk(parts, depth) {
      return a.listDir(parts).then(function (items) {
        items = items.filter(function (it) { return Core.visibleName(it.name, it.isDir) || (!it.isDir && it.name.charAt(0) !== '.' && IMG_EXT[imgExt(it.name)]); })
          .sort(function (x, y) { return x.isDir === y.isDir ? (x.name < y.name ? -1 : 1) : (x.isDir ? -1 : 1); });
        var chain = Promise.resolve();
        items.forEach(function (it) {
          chain = chain.then(function () {
            if (out.length >= MAX) return;
            var p = parts.concat(it.name);
            if (it.isDir) return depth < 2 ? walk(p, depth + 1) : undefined;
            if (IMG_EXT[imgExt(it.name)]) out.push(p.join('/'));
          });
        });
        return chain;
      });
    }
    return a.ensurePerm(false).then(function (ok) {
      if (!ok) throw err('폴더를 읽을 권한이 없어요', 'perm');
      return walk([], 1);
    }).then(function () { return out; });
  }
  // 그림 파일 하나의 바이트(1MB까지). png·jpg·webp 만.
  function readImage(path) {
    var r = Core.normalizePath(path), a;
    if (!r.ok) return Promise.reject(err(r.why, 'path'));
    if (!IMG_EXT[imgExt(r.parts[r.parts.length - 1])]) return Promise.reject(err('png, jpg, webp 그림만 고를 수 있어요', 'type'));
    try { a = need(); } catch (e) { return Promise.reject(e); }
    return a.ensurePerm(false).then(function (ok) {
      if (!ok) throw err('폴더를 읽을 권한이 없어요', 'perm');
      return a.getBytes(r.parts);
    }).then(function (b) { if (!b) throw err('그런 파일이 없어요', 'missing'); return b; });
  }

  window.TaloricFolder = {
    supported: supported, pick: pick, setHandle: setHandle, disconnect: disconnect, connected: connected, mode: mode, name: name,
    list: list, listImages: listImages, readImage: readImage, read: read, prepareWrite: prepareWrite, commitWrite: commitWrite, undo: undo, recent: recent, clearLedger: clearLedger,
    LIMITS: L
  };
})();
