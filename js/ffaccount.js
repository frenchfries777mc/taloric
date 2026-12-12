/* Frenchfries777 계정 도우미 (TaloricFF). 화면과 서버 없이 돌아가는 순수 함수만 모았다(시험하기 쉽게).
   Frenchfries777 사이트의 계정은 Taloric 구글 로그인과 같은 Supabase 프로젝트의 사용자다.
   아이디 계정은 <아이디>@frenchfries777.com 이라는 이메일 모양으로 저장돼 있어서, 아이디·비밀번호로 로그인하면
   사이트와 같은 사용자 번호(id)를 받는다. 그래서 기억·감시·사용량 한도가 별도 작업 없이 그대로 이어진다.
   프로필: 닉네임은 profiles.display_name, 사진은 ff_avatar.pick(사이트 games/avatars/ 아래 그림). */
(function (root) {
  'use strict';
  var ID_DOM = 'frenchfries777.com';
  var ID_DOM_OLD = ['arenaclash.local', 'dumbduck.local'];   // 예전 계정 이메일 꼬리(사이트 로그인도 같이 받아 준다)
  var AVATAR_BASE = 'https://frenchfries777.com/games/avatars/';
  var LOCK_KEY = 'taloric.v1.ffLock', LOCK_WIN = 300000, LOCK_MAX = 5;   // 5분 안에 5번 틀리면 5분 막기(이 기기 기준)

  function idLocal(u) { return String(u == null ? '' : u).trim().toLowerCase().replace(/[^a-z0-9_]/g, ''); }
  function idOk(u) { var s = idLocal(u); return s.length >= 3 && s.length <= 16; }

  function emails(u) {
    var l = idLocal(u), out = [l + '@' + ID_DOM];
    ID_DOM_OLD.forEach(function (d) { out.push(l + '@' + d); });
    return out;
  }

  // 사이트와 같은 방식: 한글 키보드의 ₩ 와 \ 가 섞이거나 보이지 않는 글자가 붙은 비밀번호도 한 번 더 시도한다. 중복은 뺀다.
  function pwVariants(p) {
    p = String(p == null ? '' : p);
    var out = [p];
    function add(x) { if (x && out.indexOf(x) < 0) out.push(x); }
    var clean = p.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ''), trimmed = clean.trim(), nfkc = trimmed.normalize('NFKC');
    add(clean); add(trimmed); add(nfkc);
    function swap(x) { return x.replace(/[\u20A9\u005C]/g, function (c) { return c === '\u20A9' ? '\u005C' : '\u20A9'; }); }
    if (/[\u20A9\u005C]/.test(p)) { add(swap(p)); add(swap(trimmed)); add(swap(nfkc)); }
    return out.slice(0, 6);
  }

  // ---- 틀린 횟수 막기 (store 는 localStorage 모양: getItem/setItem) ----
  function lockGet(store) {
    try { var o = JSON.parse(store.getItem(LOCK_KEY) || 'null'); if (o && Array.isArray(o.f)) return o; } catch (e) { /* 저장소가 막혀 있으면 막기 없이 */ }
    return { f: [], u: 0 };
  }
  function lockSet(store, o) { try { store.setItem(LOCK_KEY, JSON.stringify(o)); } catch (e) { /* 무시 */ } }
  function lockLeft(store, now) { var o = lockGet(store); now = now == null ? Date.now() : now; return o.u > now ? o.u - now : 0; }
  function lockFail(store, now) {
    var o = lockGet(store); now = now == null ? Date.now() : now;
    o.f = o.f.filter(function (t) { return now - t < LOCK_WIN; });
    o.f.push(now);
    if (o.f.length >= LOCK_MAX) { o.u = now + LOCK_WIN; o.f = []; }
    lockSet(store, o);
  }
  function lockClear(store) { lockSet(store, { f: [], u: 0 }); }
  function lockText(ms) {
    var s = Math.max(1, Math.ceil(ms / 1000));
    return '로그인을 너무 많이 틀렸어요. ' + (s >= 60 ? Math.ceil(s / 60) + '분' : s + '초') + ' 뒤에 다시 해 주세요.';
  }

  // ---- 프로필 ----
  function avatarUrl(pick) {
    var id = String(pick || '');
    if (!/^[A-Za-z0-9_]{1,40}$/.test(id)) return '';   // 주소에 넣어도 되는 글자만
    return (root.TaloricHost ? root.TaloricHost.map(AVATAR_BASE) : AVATAR_BASE) + id + (/^(stk|ce|bf|ip|dp|vk)_/.test(id) ? '.png' : '.svg');
  }
  function color(c, dflt) { return /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? String(c) : dflt; }
  function isFFId(user) { return /@(frenchfries777\.com|arenaclash\.local|dumbduck\.local)$/i.test(String((user && user.email) || '')); }

  // user: Supabase 사용자, row: profiles 한 줄({username, display_name, stats}) 또는 null, pick: ff_avatar.pick 또는 null
  function profileOf(user, row, pick) {
    var md = (user && user.user_metadata) || {}, r = row || {}, av = (r.stats && r.stats.avatar) || {};
    var name = String(r.display_name || r.username || md.full_name || md.name || '').trim().slice(0, 30);
    return {
      ff: !!row || isFFId(user),
      name: name,
      avatar: avatarUrl(pick),
      bg: color(av.bg, '#274d3a'),
      color: color(av.color, '#3fe0c5')
    };
  }
  function initial(name) { var c = Array.from(String(name || '').trim())[0]; return c ? c.toUpperCase() : '?'; }

  var api = { emails: emails, idOk: idOk, idLocal: idLocal, pwVariants: pwVariants,
    lockLeft: lockLeft, lockFail: lockFail, lockClear: lockClear, lockText: lockText,
    avatarUrl: avatarUrl, profileOf: profileOf, initial: initial, isFFId: isFFId };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricFF = api;
})(typeof window !== 'undefined' ? window : globalThis);
