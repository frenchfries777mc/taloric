/* BeaconScript(.bs) 검사기 (TaloricBeacon). 비콘폴이 .bs 글을 읽을 때 쓰는 규칙(자료: knowledge 서고의 BeaconScript 명령 목록)을 코드로 옮겨 글 한 줄씩 맞는지 본다.
   두 기능이 이 검사기 하나를 같이 쓴다.
   - 만들고 검증: "BeaconScript 로 총 모드 짜 줘" → AI 가 쓴 코드를 검사하고, 틀린 줄은 고쳐서 「통과 N줄 · 고친 곳 M줄」을 붙인다.
   - 코드 검수: 사용자가 붙인 코드의 틀린 줄을 빨갛게 보여 주고 고친 코드를 준다.
   고치는 순서: ① 코드가 확실히 아는 것(줄 끝 주석, 변수 중괄호, 아이템 대문자, 숫자 범위)은 코드가 직접 고친다. ② 남은 것만 AI(Haiku)에게 오류 목록과 함께 맡기고, 돌아온 글은 다시 검사해 더 나쁘지 않을 때만 쓴다.
   이 코드를 부를지(코드 요청인지, 붙여 넣은 코드인지)는 글자 규칙이 아니라 하이쿠가 정한다(js/router.js). 여기 있는 wanted 는 후보만 모은다.
   순수 함수 위주라 Node 에서도 돈다(test/beacon.test.js). 이 검사기가 모르는 드문 문법은 "맞다"고 보지 않고 오류로 알려 주므로, 검사 결과는 읽기 코드가 아니라 자료 기준이다. */
(function (root) {
  'use strict';

  // ---- 이름표: 아이템 id 429개(일반 297 + 갑옷 132)와 한글 이름 ----
  var IDS = 'stick bench sapling log plank stone iron gold copper rwood riron rcopper rgold pickaxe_log pickaxe_stone pickaxe_rwood pickaxe_iron pickaxe_copper pickaxe_riron pickaxe_gold pickaxe_rcopper pickaxe_rgold axe_log axe_stone axe_rwood axe_iron axe_copper axe_riron axe_gold axe_rcopper axe_rgold sword_log sword_stone sword_rwood sword_iron sword_copper sword_riron sword_gold sword_rcopper sword_rgold dagger_log dagger_stone dagger_rwood dagger_iron dagger_copper dagger_riron dagger_gold dagger_rcopper dagger_rgold hoe_log hoe_stone hoe_rwood hoe_iron hoe_copper hoe_riron hoe_gold hoe_rcopper hoe_rgold rune_fire rune_ice rune_venom rune_life pot_heal pot_swift pot_might pot_guard pot_night pot_breath alchemy runetable trap hut balloon diving pearl coral stall mailbox gpil arch spire monument feller_log feller_stone feller_rwood feller_iron feller_copper feller_riron feller_gold feller_rcopper feller_rgold miner_log miner_stone miner_rwood miner_iron miner_copper miner_riron miner_gold miner_rcopper miner_rgold bread baked_potato popcorn stew egg fried_egg milk raw_meat steak iron_ingot copper_ingot gold_ingot boat armorbench leaf feather thread rod_log rod_stone rod_rwood rod_iron rod_copper rod_riron rod_gold rod_rcopper rod_rgold bow_log bow_stone bow_rwood bow_iron bow_copper bow_riron bow_gold bow_rcopper bow_rgold arrow_f arrow anchovy mackerel seabream flounder tuna pufferfish marlin crucian minnow trout catfish carp sturgeon goldcarp grilled_fish hammer_log hammer_stone hammer_rwood hammer_iron hammer_copper hammer_riron hammer_gold hammer_rcopper hammer_rgold riron_plate anvil slime snake_fang leather bone ash glue frost cactus_fiber rubber mangrove_root resin clay obsidian crystal cactus_juice fire_potion antidote torch brick conveyor paper compass island_map bag trash circuit sorter rcopper_plate rgold_plate circuit_device bell rsd gauge controller zinc zinc_ingot obsidian_ingot rzinc rzinc_plate brass brass_plate rgold_c rgold_cp rcopper_c rcopper_cp riron_c riron_cp brass_c brass_cp circuit_crystal ult_signal wave_device beacon crafter relay gear clock tele port guard coin flag rstone sbrick bwall bwin aquarium horse cart tradepost door roof carpet table chair shelf bucket bucket_w fence oven furnace wheat_seed potato corn bed chest rl_bwolf rl_bscorp rl_bmagma rl_bspider rl_bsnake rl_bgolem rl_bcroc rl_byeti void_essence vkey_a vkey_b voidcore pot seafood_stew feast marlin_dish goldcarp_dish wheat hammock fishtrap dinoskel soulwisp dino_bone rail train banner station void_ingot void_ore sigtower repel recall rchest lbench oredet tgate sofa lamp frame mirror straw gunpowder bomb shield void_glass void_lantern void_fruit autofurnace'.split(' ');
  var KOPAIRS = 'stick=나뭇가지;bench=작업대;sapling=묘목;log=통나무;plank=판자;stone=돌;iron=철;gold=금;copper=구리;rwood=강화목재;riron=강화철;rcopper=강화구리;rgold=강화금;pickaxe_log=통나무곡괭이;pickaxe_stone=돌곡괭이;pickaxe_rwood=강화목재곡괭이;pickaxe_iron=철곡괭이;pickaxe_copper=구리곡괭이;pickaxe_riron=강화철곡괭이;pickaxe_gold=금곡괭이;pickaxe_rcopper=강화구리곡괭이;pickaxe_rgold=강화금곡괭이;axe_log=통나무도끼;axe_stone=돌도끼;axe_rwood=강화목재도끼;axe_iron=철도끼;axe_copper=구리도끼;axe_riron=강화철도끼;axe_gold=금도끼;axe_rcopper=강화구리도끼;axe_rgold=강화금도끼;sword_log=통나무장검;sword_stone=돌장검;sword_rwood=강화목재장검;sword_iron=철장검;sword_copper=구리장검;sword_riron=강화철장검;sword_gold=금장검;sword_rcopper=강화구리장검;sword_rgold=강화금장검;dagger_log=통나무단검;dagger_stone=돌단검;dagger_rwood=강화목재단검;dagger_iron=철단검;dagger_copper=구리단검;dagger_riron=강화철단검;dagger_gold=금단검;dagger_rcopper=강화구리단검;dagger_rgold=강화금단검;hoe_log=통나무괭이;hoe_stone=돌괭이;hoe_rwood=강화목재괭이;hoe_iron=철괭이;hoe_copper=구리괭이;hoe_riron=강화철괭이;hoe_gold=금괭이;hoe_rcopper=강화구리괭이;hoe_rgold=강화금괭이;rune_fire=화염의룬;rune_ice=냉기의룬;rune_venom=맹독의룬;rune_life=생명의룬;pot_heal=회복물약;pot_swift=질풍물약;pot_might=괴력물약;pot_guard=철벽물약;pot_night=야시물약;pot_breath=숨결물약;alchemy=연금솥;runetable=룬제단;trap=덫;hut=주민의집;balloon=열기구;diving=잠수장비;pearl=진주;coral=산호;stall=가판대;mailbox=우체통;gpil=대형기둥;arch=아치문;spire=첨탑;monument=방명록비석;feller_log=통나무벌목기;feller_stone=돌벌목기;feller_rwood=강화목재벌목기;feller_iron=철벌목기;feller_copper=구리벌목기;feller_riron=강화철벌목기;feller_gold=금벌목기;feller_rcopper=강화구리벌목기;feller_rgold=강화금벌목기;miner_log=통나무채광기;miner_stone=돌채광기;miner_rwood=강화목재채광기;miner_iron=철채광기;miner_copper=구리채광기;miner_riron=강화철채광기;miner_gold=금채광기;miner_rcopper=강화구리채광기;miner_rgold=강화금채광기;bread=빵;baked_potato=구운감자;popcorn=팝콘;stew=스튜;egg=달걀;fried_egg=달걀프라이;milk=우유;raw_meat=생고기;steak=구운고기;iron_ingot=철주괴;copper_ingot=구리주괴;gold_ingot=금주괴;boat=보트;armorbench=갑옷제작대;leaf=나뭇잎;feather=깃털;thread=실;rod_log=통나무낚싯대;rod_stone=돌낚싯대;rod_rwood=강화목재낚싯대;rod_iron=철낚싯대;rod_copper=구리낚싯대;rod_riron=강화철낚싯대;rod_gold=금낚싯대;rod_rcopper=강화구리낚싯대;rod_rgold=강화금낚싯대;bow_log=통나무활;bow_stone=돌활;bow_rwood=강화목재활;bow_iron=철활;bow_copper=구리활;bow_riron=강화철활;bow_gold=금활;bow_rcopper=강화구리활;bow_rgold=강화금활;arrow_f=깃털화살;arrow=화살;anchovy=멸치;mackerel=고등어;seabream=도미;flounder=광어;tuna=참치;pufferfish=복어;marlin=청새치;crucian=붕어;minnow=피라미;trout=송어;catfish=메기;carp=잉어;sturgeon=철갑상어;goldcarp=황금잉어;grilled_fish=구운생선;hammer_log=통나무망치;hammer_stone=돌망치;hammer_rwood=강화목재망치;hammer_iron=철망치;hammer_copper=구리망치;hammer_riron=강화철망치;hammer_gold=금망치;hammer_rcopper=강화구리망치;hammer_rgold=강화금망치;riron_plate=강화철판;anvil=모루;slime=슬라임;snake_fang=뱀의송곳니;leather=가죽;bone=뼈다귀;ash=잿가루;glue=접착제;frost=서리조각;cactus_fiber=선인장섬유;rubber=고무;mangrove_root=맹그로브뿌리;resin=송진;clay=점토;obsidian=화산석;crystal=수정;cactus_juice=선인장즙;fire_potion=내화물약;antidote=해독제;torch=횃불;brick=벽돌;conveyor=컨베이어벨트;paper=종이;compass=나침반;island_map=섬지도;bag=아이템가방;trash=쓰레기통;circuit=회로조각;sorter=분류기;rcopper_plate=강화구리판;rgold_plate=강화금판;circuit_device=회로장치;bell=종;rsd=원격신호장치;gauge=측정기;controller=제어장치;zinc=아연;zinc_ingot=아연주괴;obsidian_ingot=화산석주괴;rzinc=강화아연;rzinc_plate=강화아연판;brass=황동;brass_plate=강화황동판;rgold_c=압축된강화금;rgold_cp=압축된강화금판;rcopper_c=압축된강화구리;rcopper_cp=압축된강화구리판;riron_c=압축된강화철;riron_cp=압축된강화철판;brass_c=압축된강화황동;brass_cp=압축된강화황동판;circuit_crystal=회로결정체;ult_signal=초장거리신호장치;wave_device=파동음파장치;beacon=신호기;crafter=자동제작장치;relay=신호중계기;gear=톱니바퀴;clock=시계;tele=시공간이동장치;port=화물항;guard=경비초소;coin=동전;flag=깃발;rstone=강화석재;sbrick=석재벽돌;bwall=나무벽;bwin=창문벽;aquarium=수족관;horse=말;cart=수레;tradepost=교역소;door=문;roof=지붕;carpet=카펫;table=탁자;chair=의자;shelf=책장;bucket=양동이;bucket_w=물양동이;fence=울타리;oven=화덕;furnace=용광로;wheat_seed=밀씨앗;potato=감자;corn=옥수수;bed=침대;chest=보관함;rl_bwolf=늑대왕의유물;rl_bscorp=전갈의유물;rl_bmagma=불꽃거인의유물;rl_bspider=거미여왕의유물;rl_bsnake=모래뱀의유물;rl_bgolem=바위거인의유물;rl_bcroc=악어왕의유물;rl_byeti=대설인의유물;void_essence=공허의정수;vkey_a=공허의열쇠·동;vkey_b=공허의열쇠·서;voidcore=공허의핵;pot=냄비;seafood_stew=해물탕;feast=정찬;marlin_dish=청새치요리;goldcarp_dish=황금잉어요리;wheat=밀;hammock=해먹;fishtrap=통발;dinoskel=공룡골격전시;soulwisp=혼불등;dino_bone=공룡뼈조각;rail=선로;train=기차;banner=장식깃발;station=기차정거장;void_ingot=공허석주괴;void_ore=공허석;sigtower=지도신호탑;repel=몬스터퇴치기;recall=귀환신호기;rchest=원격상자;lbench=연결제작대;oredet=광석탐지기;tgate=통행문;sofa=소파;lamp=스탠드등;frame=액자;mirror=거울;straw=밀짚;gunpowder=화약;bomb=폭탄;shield=방패;void_glass=공허유리;void_lantern=공허랜턴;void_fruit=공허열매;autofurnace=자동용광로'.split(';');
  var ITEM = {}, KO = {}, i0;
  IDS.forEach(function (x) { ITEM[x] = 1; });
  KOPAIRS.forEach(function (p) { var k = p.split('='); if (k[1]) KO[k[1]] = k[0]; });
  var MATS = { leather: '가죽', iron: '철', copper: '구리', riron: '강화철', gold: '금', rcopper: '강화구리', rgold: '강화금', crystal: '크리스탈', obsidian: '흑요석', frost: '서리', voidstone: '공허석' };
  var PARTS = { helm: '헬멧', chest: '흉갑', legs: '각반', boots: '신발' };
  Object.keys(MATS).forEach(function (m) { Object.keys(PARTS).forEach(function (p) { for (i0 = 1; i0 <= 3; i0++) { var id = 'ar_' + p + '_' + m + '_' + i0; ITEM[id] = 1; KO[MATS[m] + PARTS[p] + new Array(i0 + 1).join('★')] = id; } }); });
  var MON = set('slime wolf scorpion spirit spider snake golem croc yeti bwolf bscorp bmagma bspider bsnake bgolem bcroc byeti');
  var BIOME = set('start forest desert volcano jungle mesa rock mangrove ice');
  var EFFECT = set('speed strength defense regen haste breath night stun');
  var DEFEFFECT = set('speed strength defense regen haste breath night');
  var SOUND = set('click hurt swing bow hit break');
  var POS = set('top-left top-right bottom-left bottom-right center');
  var MUSIC = set('spring summer autumn winter desert volcano jungle ice night battle rain storm');
  var STRUCT = { village: 1, small_village: 1, fossil: 1, volcano: 1 };
  Object.keys(BIOME).forEach(function (b) { STRUCT['ruin_' + b] = 1; STRUCT['mini_' + b] = 1; });
  function set(s) { var o = {}; s.split(' ').forEach(function (x) { o[x] = 1; }); return o; }

  // ---- 작은 도구 ----
  function mask(t) { return t.replace(/"[^"\n]*"/g, function (m) { return '"' + new Array(m.length - 1).join('_') + '"'; }); }   // 따옴표 안을 _ 로(길이는 그대로)
  function ed(a, b) {   // 편집 거리(비슷한 이름 알려 주기)
    var d = [], i, j; for (i = 0; i <= a.length; i++) { d[i] = [i]; } for (j = 1; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  function near(w, list) { var best = '', bd = 3; list.forEach(function (x) { var d = ed(w.toLowerCase(), x); if (d < bd) { bd = d; best = x; } }); return best; }
  function E(msg, fix, sub) { return { msg: msg, fix: fix, sub: sub }; }
  function inr(s, lo, hi) { var v = Number(s); return isFinite(v) && v >= lo && v <= hi; }
  function q(s, lo, hi) { var m = /^"([^"\n]*)"$/.exec(s); return !!m && m[1].length >= lo && m[1].length <= hi; }
  var VAR = '\\{[_:]?[a-z0-9_]{1,20}[_:]?\\}';
  var NUMV = '(?:-?\\d+(?:\\.\\d+)?|variable ' + VAR + ')';

  // 아이템 하나(id, 한글 이름, "내 아이템"). 맞으면 null, 아니면 오류.
  function itemErr(tok, ctx) {
    tok = tok.trim();
    if (!tok) return E('an item is missing');
    if (/^"/.test(tok)) return q(tok, 1, 20) ? null : E('my item name must be 1 to 20 letters in quotes');
    if (ITEM[tok]) return null;
    if (KO[tok.replace(/\s+/g, '')]) return null;
    var low = tok.toLowerCase();
    if (ITEM[low] && low !== tok) return E("unknown item '" + tok + "'. Did you mean '" + low + "'?", undefined, [tok, low]);
    var n = near(tok, IDS);
    return E("unknown item '" + tok + "'." + (n ? " Did you mean '" + n + "'?" : ''));
  }
  function monErr(tok) {
    tok = tok.trim();
    if (/^"/.test(tok)) return q(tok, 1, 20) ? null : E('my mob name must be 1 to 20 letters in quotes');
    var low = tok.toLowerCase();
    if (MON[low]) return low === tok ? null : E("unknown monster '" + tok + "'. Did you mean '" + low + "'?", undefined, [tok, low]);
    var n = near(tok, Object.keys(MON));
    return E("unknown monster '" + tok + "'." + (n ? " Did you mean '" + n + "'?" : ' Use one of: ' + Object.keys(MON).join(' ')));
  }
  function whoErr(tok) {   // give/say 의 to 뒤
    tok = tok.trim(); if (!tok) return E('who? after to');
    return tok.length <= 90 ? null : E('name after to is too long');
  }
  function posOk(p) { return !p || !!POS[p.trim().replace(/\s+/g, '-')]; }

  // ---- 조건 (if ... :) ----
  var OP = '(>=|<=|!=|>|<|=|is not|is)';
  function condErr(c) {
    c = c.trim(); var m;
    if ((m = /^has (?:(\d+) )?(.+)$/.exec(c))) { if (m[1] && !inr(m[1], 1, 9999)) return E('amount must be 1 to 9999'); return itemErr(m[2]); }
    if ((m = /^(?:not )?(.+) in player_hand$/.exec(c))) return itemErr(m[1]);
    if (/^(?:not )?key "[^"]+" press$/i.test(c)) return null;
    if (/^(?:not )?(?:click|left_click|right_click|left click|right click) press$/.test(c)) return null;
    if ((m = new RegExp('^variable ' + VAR + ' ' + OP + ' (.+)$').exec(c))) return null;
    if (new RegExp('^' + VAR + ' is (?:not )?set(?: or 0)?$').test(c)) return null;
    if (/^%[^%]+% contained "[^"]{0,100}"$/.test(c)) return null;
    if ((m = new RegExp('^player (hp|max hp|x|y|z) ' + OP + ' (.+)$').exec(c)) || (m = new RegExp('^world (day|hour|players) ' + OP + ' (.+)$').exec(c))) return new RegExp('^' + NUMV + '$').test(m[3].trim()) ? null : E('the right side of a number value must be a number or variable {name}');
    if (/^player day\b/.test(c)) return E("'player day' can't be used. Use world day", c.replace(/^player day/, 'world day'));
    if ((m = /^player (biome|dimension|item|name) (is not|is) (.+)$/.exec(c))) {
      var v = m[3].trim();
      if (m[1] === 'biome') return BIOME[v] ? null : E("unknown biome '" + v + "'");
      if (m[1] === 'dimension') return v === 'deep_void' ? null : E('dimension can only be deep_void');
      if (m[1] === 'item') return itemErr(v);
      return null;
    }
    if (/^weather is (?:not )?(clear|rain|storm)$/.test(c)) return null;
    if (/^time is (?:not )?(day|night)$/.test(c)) return null;
    if (/^inventory is (?:not )?(full|empty)$/.test(c)) return null;
    if (/^%(?:attacker|victim)% is (?:not )?player$/.test(c)) return null;
    if (/^(?:not )?mod "[^"]+"$/.test(c)) return null;
    if (/^signal receive ".+" into \S+ run text replace ".*" to \S+$/.test(c)) return null;
    return E("I don't understand the condition '" + c + "'");
  }
  // "a and b" / "a or b" 를 나눠 하나씩 본다. 섞으면 오류.
  function condsErr(rest) {
    var t = rest.replace(/ is not set or 0\b/g, ' is not set#0'), mk = mask(t), parts = [], last = 0, hasAnd = false, hasOr = false, re = /\s(and|or)\s/g, m;
    while ((m = re.exec(mk))) { if (m[1] === 'and') hasAnd = true; else hasOr = true; parts.push(t.slice(last, m.index)); last = m.index + m[0].length; }
    parts.push(t.slice(last));
    if (hasAnd && hasOr) return E("you can't mix and with or. Put an if under an if");
    if (hasAnd && parts.length > 6) return E('and can join at most 6 conditions');
    for (var i = 0; i < parts.length; i++) { var e = condErr(parts[i].replace(' is not set#0', ' is not set or 0')); if (e) return e; }
    return null;
  }

  // ---- 이벤트 (on ...:) ----
  var EVENTS = { eat: 1, roll: 1, interaction: 1, interact: 1, quit: 1, spawn: 1, join: 1, destroy: 1, 'break': 1, damage: 1, mine: 1, chop: 1, kill: 1, craft: 1, fish: 1, place: 1, die: 1, death: 1, respawn: 1 };
  var NOTARGET = set('fish die death respawn join damage roll quit');
  var BREAKT = set('tree wood rock stone iron gold copper zinc 나무 바위 철광석 금광석 구리광석 아연광석');
  function eventErr(body) {   // body: "on" 뒤에서 ':' 앞까지
    var t = body.trim(), m;
    if (/^world generate$/.test(t) || /^game load$/.test(t) || /^world load$/.test(t) || /^join$/.test(t)) return null;
    if (/^(?:click|left_click|right_click|left click|right click)$/.test(t)) return null;
    if (/^(?:day|night|travel)$/.test(t)) return null;
    if ((m = /^biome (?:enter|change)(?: (\S+))?$/.exec(t))) return !m[1] || BIOME[m[1].toLowerCase()] ? null : E("unknown biome '" + m[1] + "'");
    if ((m = /^command (".*")$/.exec(t))) return /^"[^\s\/"]{1,20}"$/.test(m[1]) ? null : E('command name must be 1 to 20 letters without spaces or /');
    if ((m = /^signal (".*")$/.exec(t))) return q(m[1], 1, 40) ? null : E('signal name must be 1 to 40 letters');
    if (/^key\b/i.test(t)) {
      m = /^key ("[^"]*"(?: or "[^"]*")*) press(?: cooldown (\d+(?:\.\d{1,2})?) seconds)?$/i.exec(t);
      if (!m) return E("I don't understand the key event. Use: on key \"H\" press [cooldown 5 seconds]:");
      var keys = m[1].match(/"[^"]*"/g);
      for (var i = 0; i < keys.length; i++) if (!/^"(?:[a-z0-9]|f(?:[1-9]|1[0-2])|space|control|ctrl)"$/i.test(keys[i])) return E("unknown key " + keys[i] + '. Keys: A-Z 0-9 F1-F12 Space Control');
      if (m[2] && !inr(m[2], 0, 3600)) return E('cooldown must be 0 to 3600 seconds');
      return null;
    }
    // 일반: <이벤트> [대상] [of 누구] [by 누구]
    var w = /^(\S+)(?: (.+))?$/.exec(t);
    if (!w) return E('write an event name after on');
    var ev = w[1].toLowerCase(), rest = w[2] || '', by = '', of = '';
    if (!EVENTS[ev]) { var n = near(ev, Object.keys(EVENTS)); return E("unknown event '" + w[1] + "'." + (n ? " Did you mean '" + n + "'?" : '')); }
    var mb = /^(.*?)\s*\bby (.+)$/.exec(rest); if (mb) { rest = mb[1]; by = mb[2]; }
    var mo = /^(.*?)\s*\bof (.+)$/.exec(rest); if (mo) { rest = mo[1]; of = mo[2]; }
    if (by && by.split(/\s+or\s+/).length > 8) return E('by can name at most 8');
    if (of && of.split(/\s+or\s+/).some(function (x) { return x.length > 40; })) return E('each name after of must be 40 letters or fewer');
    var tg = rest.trim(); if (!tg) return null;
    if (NOTARGET[ev]) return E("'" + ev + "' does not take '" + tg + "'");
    var tgs = tg.split(/\s+or\s+/);
    for (var k = 0; k < tgs.length; k++) {
      var x = tgs[k].trim(), low = x.toLowerCase();
      if (ev === 'kill') { if (/^"/.test(x)) { if (!q(x, 1, 20)) return E('mob name must be 1 to 20 letters'); } else if (!MON[low]) return monErr(x); }
      else if (ev === 'mine') { if (low !== 'stone' && low !== 'rock') return E("'mine' does not take '" + x + "'", undefined, /^(iron|gold|copper|zinc)$/.test(low) ? ['mine ' + x, 'break ' + x] : undefined); }
      else if (ev === 'chop') { if (low !== 'tree' && low !== 'wood') return E("'chop' does not take '" + x + "'"); }
      else if (ev === 'place' || ev === 'eat' || ev === 'craft') { var e1 = itemErr(x); if (e1) return e1; }
      else if (ev === 'break' || ev === 'destroy') { if (!BREAKT[low] && !BREAKT[x]) { var e2 = itemErr(x); if (e2) return e2; } }
      else if (ev === 'interaction' || ev === 'interact') { if (!/^[a-z0-9_]{1,30}$/.test(x) && itemErr(x)) return E('interaction target must be an item or a name like mailbox'); }
    }
    return null;
  }

  // ---- 명령 한 줄 ----
  var CMDS = 'disable enable give remove clear heal damage teleport travel title say chat broadcast play hud ui cancel if else chance loop every wait stop set add subtract multiply divide append reset spawn kill place build generate fill load open close button signal text';
  var CMDLIST = CMDS.split(' ');
  function numRange(s, lo, hi, what) { return inr(s, lo, hi) ? null : E(what + ' must be ' + lo + ' to ' + hi, undefined, isFinite(Number(s)) ? [String(s), String(clamp(s, lo, hi))] : undefined); }
  function cmdLine(t) {   // → { err, opens }
    var m, w = (/^[A-Za-z_]+/.exec(t) || /^\S+/.exec(t) || [''])[0], lw = w.toLowerCase();
    if (/^\{:[^:}]{1,30}::.{0,100}:\}$/.test(t)) return {};
    var open = /:$/.test(t) ? 'cmd' : null, body = open ? t.slice(0, -1).trim() : t;
    switch (lw) {
      case 'if': { if (!open && /^if signal receive /.test(t)) return { err: condErr(t.slice(3)) }; if (!open) return { err: E("write ':' at the end of the if line", t + ':'), opens: 'cmd', kind: 'if' }; return { err: condsErr(body.slice(2)), opens: 'cmd', kind: 'if' }; }
      case 'else': {
        if (body === 'else') return { opens: 'cmd', kind: 'else' };
        if ((m = /^else if (.+)$/.exec(body))) return { err: condsErr(m[1]), opens: 'cmd', kind: 'elseif' };
        return { err: E("I don't understand 'else'. Write else: or else if ...:") };
      }
      case 'chance': return (m = /^chance (\d+(?:\.\d+)?)%$/.exec(body)) && open ? { err: numRange(m[1], 0, 100, 'chance'), opens: 'cmd', kind: 'if' } : { err: E("write chance N%:") };
      case 'loop': return (m = /^loop (\d+) times$/.exec(body)) && open ? { err: numRange(m[1], 1, 100000, 'loop count'), opens: 'cmd' } : { err: E('write loop N times:') };
      case 'every': return (m = /^every (\d+) seconds?$/.exec(body)) && open ? { err: /^\d{1,4}$/.test(m[1]) && +m[1] >= 1 ? null : E('every needs a whole number of seconds, 1 or more'), opens: 'cmd' } : { err: E('write every N seconds:') };
      case 'wait': return (m = /^wait (\d+(?:\.\d{1,2})?) seconds?$/.exec(t)) ? { err: numRange(m[1], 0.1, 3600, 'wait seconds') } : { err: E('write wait N seconds') };
      case 'disable': case 'enable': return /^(?:disable|enable) collision of \S+$/.test(t) ? {} : { err: E('write ' + lw + ' collision of tree|rock|ore|water|block|<item>') };
      case 'stop': return t === 'stop' ? {} : { err: E("stop takes nothing after it") };
      case 'cancel': return t === 'cancel event' ? {} : { err: E('write cancel event') };
      case 'close': return t === 'close window' ? {} : { err: E('write close window') };
      case 'open': return (m = /^open window (".*")$/.exec(t)) ? { err: q(m[1], 1, 30) ? null : E('window name must be 1 to 30 letters') } : { err: E('write open window "name"') };
      case 'heal': case 'damage': return (m = /^(?:heal|damage) player (\d+)$/.exec(t)) ? { err: numRange(m[1], 1, 100, lw) } : { err: E("write " + lw + ' player N') };
      case 'title': { m = /^title (".*?")(?: for (\d+) seconds)?$/.exec(t); if (!m) return { err: E('write title "text" [for N seconds]') }; if (!q(m[1], 1, 60)) return { err: E('title text must be 1 to 60 letters') }; if (m[2] && !inr(m[2], 1, 10)) return { err: E('title seconds must be 1 to 10', t.replace(/ for \d+ seconds$/, ' for ' + Math.min(10, Math.max(1, +m[2])) + ' seconds')) }; return {}; }
      case 'say': case 'chat': { m = /^(?:say|chat) (".*?")(?: to (.+))?$/.exec(t); if (!m) return { err: E("I don't understand '" + lw + "'. Write " + lw + ' "text" [to who]') }; if (!q(m[1], 1, 100)) return { err: E(lw + ' text must be 1 to 100 letters') }; return { err: m[2] ? whoErr(m[2]) : null }; }
      case 'broadcast': return (m = /^broadcast (".*")$/.exec(t)) ? { err: q(m[1], 1, 100) ? null : E('broadcast text must be 1 to 100 letters') } : { err: E('write broadcast "text"') };
      case 'give': {
        if ((m = /^give effect (\S+) (\d+) seconds(?: to (.+))?$/.exec(t))) return { err: !EFFECT[m[1]] ? E("unknown effect '" + m[1] + "'. Effects: " + Object.keys(EFFECT).join(' ')) : !/^\d{1,3}$/.test(m[2]) || +m[2] < 1 ? E('effect seconds must be 1 to 999') : m[3] ? whoErr(m[3]) : null };
        if ((m = /^give (?:(\d+) )?(.+?) to player inventory(?: (\d+))?$/.exec(t))) return { err: (m[1] && numRange(m[1], 1, 9999, 'amount')) || (m[3] && numRange(m[3], 1, 7, 'inventory slot')) || itemErr(m[2]) };
        if ((m = /^give (?:(\d+) )?(.+?)(?: to (.+))?$/.exec(t))) return { err: (m[1] && numRange(m[1], 1, 9999, 'amount')) || itemErr(m[2]) || (m[3] ? whoErr(m[3]) : null) };
        return { err: E('write give [N] item') };
      }
      case 'remove': case 'clear': {
        if ((m = /^(?:remove|clear) (?:(\d+|all) )?(.+?) from player inventory(?: (\d+))?$/.exec(t))) return { err: (m[1] && m[1] !== 'all' && numRange(m[1], 1, 9999, 'amount')) || (m[3] && numRange(m[3], 1, 7, 'inventory slot')) || itemErr(m[2]) };
        if ((m = /^remove (?:tree|trees|rock|rocks) in (\d+) blocks of (?:spawn|player)$/.exec(t))) return { err: numRange(m[1], 1, 60, 'remove range') };
        if (/^remove all (?:trees|rocks|ores|structures)$/.test(t)) return {};
        if (/^remove (?:input|button) ".+"$/.test(t)) return {};
        return { err: E("I don't understand 'remove'. Write remove [N|all] item from player inventory") };
      }
      case 'teleport': {
        if (/^teleport player to spawn$/.test(t) || /^teleport player to -?\d+ -?\d+$/.test(t)) return {};
        if ((m = /^teleport (\S+) to player$/.exec(t))) return { err: m[1] === 'player' ? E('teleport <monster> to player') : monErr(m[1]) };
        return { err: E('write teleport player to spawn | X Y, or teleport <monster> to player') };
      }
      case 'travel': return /^travel to main world$/.test(t) || ((m = /^travel to world (".*")$/.exec(t)) && q(m[1], 1, 20)) ? {} : { err: E('write travel to main world | world "name"') };
      case 'play': {
        if ((m = /^play sound (".*")$/.exec(t))) return { err: q(m[1], 1, 40) ? null : E('sound name must be 1 to 40 letters') };
        if ((m = /^play sound (\S+)(?: to (.+))?$/.exec(t))) return { err: !SOUND[m[1]] ? E("unknown sound '" + m[1] + "'. Sounds: " + Object.keys(SOUND).join(' ')) : m[2] ? whoErr(m[2]) : null };
        return { err: E('write play sound <name>') };
      }
      case 'hud': {
        if ((m = /^hud clear(?: at (.+))?$/.exec(t))) return { err: posOk(m[1]) ? null : E("unknown position '" + m[1] + "'. Use top left, top right, bottom left, bottom right, center") };
        if ((m = /^hud (".*?")(?: at (.+))?$/.exec(t))) return { err: !q(m[1], 1, 80) ? E('hud text must be 1 to 80 letters') : posOk(m[2]) ? null : E("unknown position '" + m[2] + "'") };
        return { err: E('write hud "text" [at position]') };
      }
      case 'ui': return (m = /^ui (".*")$/.exec(body)) && open ? { err: q(m[1], 1, 30) ? null : E('ui title must be 1 to 30 letters'), opens: 'ui' } : { err: E('write ui "title":') };
      case 'text': return { err: E("text lines go under ui or defined window only") };
      case 'button': case 'add': {
        if (lw === 'button' || /^add button\b/.test(t)) {
          m = /^(?:add )?button (".*?")(?: at (top left|top right|bottom left|bottom right|center))?(?: color "#[0-9a-fA-F]{6}")?$/.exec(body);
          if (!open || !m) return { err: E('write button "text" [at position] [color "#rrggbb"]:') };
          return { err: q(m[1], 1, 20) ? null : E('button text must be 1 to 20 letters'), opens: 'cmd' };
        }
        if (/^add input\b/.test(t)) { m = /^add input (".*?") into (\{[_:]?[a-z0-9_]{1,20}[_:]?\})$/.exec(t); return m ? { err: !q(m[1], 1, 30) ? E('input text must be 1 to 30 letters') : /^\{_/.test(m[2]) ? E('{_n_} cannot be used for input') : null } : { err: E('write add input "text" into {name}') }; }
        m = /^add (-?\d+(?:\.\d+)?|variable \{[^}]*\}) to variable (\{[^}]*\})$/.exec(t);
        return m ? { err: varErr(m[2]) || (/^variable/.test(m[1]) ? varErr(m[1].slice(9)) : null) } : { err: E("I don't understand 'add'. Write add N to variable {name}") };
      }
      case 'subtract': m = /^subtract (-?\d+(?:\.\d+)?|variable \{[^}]*\}) from variable (\{[^}]*\})$/.exec(t); return m ? { err: varErr(m[2]) } : { err: E('write subtract N from variable {name}') };
      case 'multiply': case 'divide': {
        m = /^(?:multiply|divide) variable (\{[^}]*\}) by (-?\d+(?:\.\d+)?|variable \{[^}]*\})$/.exec(t);
        if (!m) return { err: E('write ' + lw + ' variable {name} by N') };
        if (lw === 'divide' && /^-?0+(?:\.0+)?$/.test(m[2])) return { err: E('cannot divide by 0') };
        return { err: varErr(m[1]) };
      }
      case 'append': m = /^append (".*?"|variable \{[^}]*\}) to variable (\{[^}]*\})$/.exec(t); return m ? { err: (/^"/.test(m[1]) && !q(m[1], 1, 100) ? E('append text must be 1 to 100 letters') : null) || varErr(m[2]) } : { err: E('write append "text" to variable {name}') };
      case 'reset': m = /^reset variable (\{[^}]*\})$/.exec(t); return m ? { err: varErr(m[1]) } : { err: E('write reset variable {name}') };
      case 'set': return setCmd(t);
      case 'spawn': {
        m = /^spawn (.+?)(?: (\d+) times)?(?: near (?:spawn|player))?$/.exec(t);
        if (!m) return { err: E('write spawn <monster> [N times] [near spawn|player]') };
        return { err: (m[2] && numRange(m[2], 1, 100, 'spawn count')) || monErr(m[1]) };
      }
      case 'kill': {
        m = /^kill all (.+?)(?: in (\d+) blocks of (?:player|spawn))?$/.exec(t);
        if (!m) return { err: E('write kill all <monster> [in R blocks of player|spawn]') };
        if (m[2] && !/^\d{1,3}$/.test(m[2])) return { err: E('radius must be 1 to 3 digits') };
        return { err: m[1] === 'monster' || m[1] === 'mob' ? null : monErr(m[1]) };
      }
      case 'place': m = /^place (.+) near (?:spawn|player)$/.exec(t); return m ? { err: itemErr(m[1]) } : { err: E('write place <item> near spawn|player') };
      case 'build': return /^build ".{1,20}"(?: near (?:spawn|player)| at (?:~?-?\d+|~) (?:~?-?\d+|~))?$/.test(t) ? {} : { err: E('write build "name" [near spawn|player | at X Y]') };
      case 'generate': return genCmd(t);
      case 'fill': return fillCmd(t);
      case 'load': return /^load (?:~?-?\d+ ){3}~?-?\d+$/.test(t) ? {} : { err: E('write load X1 Z1 X2 Z2') };
      case 'signal': {
        m = /^signal send (".*?")(?: (".*?"|variable \{[^}]*\}))? to mod (?:back|(".*"))$/.exec(t);
        return m ? { err: q(m[1], 1, 40) ? null : E('signal name must be 1 to 40 letters') } : { err: E('write signal send "name" ["value"] to mod "name" | back') };
      }
    }
    var n = near(w, CMDLIST);
    return { err: E("I don't understand '" + w + "'." + (n ? " Did you mean '" + n + "'?" : '')) };
  }
  function varErr(v) { return /^\{[_:]?[a-z0-9_]{1,20}[_:]?\}$/.test(v) ? null : E("variable name must be 1 to 20 letters of a-z 0-9 _ , like {coins}"); }
  function setCmd(t) {
    var m;
    if ((m = /^set variable (\{[^}]*\}) to (.+)$/.exec(t))) {
      var ve = varErr(m[1]); if (ve) return { err: ve };
      var v = m[2].trim();
      if (/^-?\d+(?:\.\d{1,3})?$/.test(v)) return { err: inr(v, -999999999, 999999999) ? null : E('number must be -999999999 to 999999999') };
      if (/^".*"$/.test(v)) return { err: q(v, 0, 40) ? null : E('text must be 0 to 40 letters') };
      if (/^variable \{[^}]*\}$/.test(v)) return { err: varErr(v.slice(9)) };
      if ((m = /^random (-?\d+) to (-?\d+)$/.exec(v))) return { err: inr(m[1], -999999, 999999) && inr(m[2], -999999, 999999) ? null : E('random range must be -999999 to 999999') };
      if (/^length of variable \{[^}]*\}$/.test(v) || v === 'player name' || v === 'player uuid' || /^distance player to nearest (?:monster|mob|\S+)$/.test(v) || /^%[a-z0-9_' ]{3,30}%$/i.test(v)) return {};
      return { err: E("I don't understand the value '" + v + "' after set variable") };
    }
    if ((m = /^set time (\S+)$/.exec(t))) return { err: /^(day|night|noon|midnight|sunrise|sunset)$/.test(m[1]) || (/^\d+$/.test(m[1]) && inr(m[1], 0, 23)) ? null : E("unknown time '" + m[1] + "'. Use day night noon midnight sunrise sunset or 0-23") };
    if ((m = /^set weather (\S+)$/.exec(t))) return { err: /^(clear|rain|storm)$/.test(m[1]) ? null : E("unknown weather '" + m[1] + "'. Use clear rain storm") };
    if ((m = /^set recipe (\S+) to (.+)$/.exec(t))) {
      var ie = itemErr(m[1]); if (ie) return { err: ie };
      return { err: recipeErr(m[2].split(/\s*,\s*/)) };
    }
    if ((m = /^set (.+?) hp (\d+)(?: in (\d+) blocks of (?:player|spawn))?$/.exec(t))) return { err: numRange(m[2], 1, 99999, 'hp') || (m[1] === 'monster' || m[1] === 'mob' ? null : monErr(m[1])) };
    if ((m = /^set (.+) damage (\S+)$/.exec(t))) return { err: itemErr(m[1]) || (inr(m[2], 0, 100) ? null : E('damage must be 0 to 100', t.replace(/damage \S+$/, 'damage ' + clamp(m[2], 0, 100)))) };
    if ((m = /^set (.+) speed (\S+)$/.exec(t))) return { err: itemErr(m[1]) || (inr(m[2], 0.05, 5) ? null : E('speed must be 0.05 to 5', t.replace(/speed \S+$/, 'speed ' + clamp(m[2], 0.05, 5)))) };
    if ((m = /^set (.+) name (".*")$/.exec(t))) return { err: itemErr(m[1]) || (q(m[2], 1, 40) ? null : E('name must be 1 to 40 letters')) };
    return { err: E("I don't understand this 'set' line. Use set variable | time | weather | recipe | <monster> hp | <item> damage|speed|name") };
  }
  function clamp(s, lo, hi) { var v = Number(s); if (!isFinite(v)) return lo; return Math.min(hi, Math.max(lo, v)); }
  function recipeErr(parts) {   // 재료 N, 재료 N … (칸 합계 1~7, 각 N 1~7)
    var sum = 0;
    for (var i = 0; i < parts.length; i++) {
      var m = /^(.+?)(?: (\d+))?$/.exec(parts[i].trim()); if (!m) return E('recipe item is missing');
      var n = m[2] ? +m[2] : 1; if (n < 1 || n > 7) return E('each recipe amount must be 1 to 7');
      var e = itemErr(m[1]); if (e) return e; sum += n;
    }
    return sum >= 1 && sum <= 7 ? null : E('recipe slots must add up to 1 to 7');
  }
  var COORD = '(?:~?-?\\d+|~)';
  function genCmd(t) {
    var m, c4 = '(?: ' + COORD + ' ' + COORD + ' ' + COORD + ' ' + COORD + ')?';
    if ((m = /^generate biome (".*?")(?: (\d+) times)?$/.exec(t))) return { err: !q(m[1], 1, 20) ? E('biome name must be 1 to 20 letters') : m[2] && !inr(m[2], 1, 30) ? E('biome times must be 1 to 30') : null };
    if ((m = new RegExp('^generate (tree|rock|iron|gold|copper|zinc)' + c4 + '(?: (\\d+))?$').exec(t))) return { err: m[2] && !inr(m[2], 1, 20000) ? E('generate count must be 1 to 20000') : null };
    if (new RegExp('^generate (?:island|mountain|forest)' + c4 + '$').test(t)) return {};
    if (new RegExp('^generate ".{1,20}"' + c4 + '$').test(t)) return {};
    if ((m = new RegExp('^generate ([a-z_]+)' + c4 + '$').exec(t))) { if (STRUCT[m[1]]) return {}; var n = near(m[1], Object.keys(STRUCT)); return { err: E("unknown structure '" + m[1] + "'." + (n ? " Did you mean '" + n + "'?" : '')) }; }
    return { err: E('write generate <what> [X1 Z1 X2 Z2]') };
  }
  function fillCmd(t) {
    var m = new RegExp('^fill (?:%\\{[^}]*\\}% %\\{[^}]*\\}%|' + COORD + ' ' + COORD + ' ' + COORD + ' ' + COORD + ') to (.+)$').exec(t);
    if (!m) return { err: E('write fill X1 Z1 X2 Z2 to <what> [biome] [chance N%] [replace <x>]') };
    var rest = m[1], c;
    if ((c = /\bchance (\d+(?:\.\d+)?)%/.exec(rest)) && !inr(c[1], 1, 100)) return { err: E('fill chance must be 1 to 100') };
    var what = rest.replace(/\s*\bchance \S+/, '').replace(/\s*\breplace .+$/, '').trim().split(/\s+/)[0] || '';
    if (/^%\{[^}]*\}%$/.test(what) || /^"/.test(what) || /^(land|beach|ocean|hills|mountain|paint|tree|rock|iron|gold|copper|zinc)$/.test(what)) return {};
    return { err: itemErr(what) };
  }

  // ---- define 안의 줄 ----
  var DEF = {
    mob: ['base', 'image', 'hp', 'dmg', 'speed', 'color', 'drop', 'hostile', 'rate', 'spawn'],
    item: ['base', 'image', 'recipe', 'makes', 'eatable', 'heal', 'effect', 'held', 'wearable', 'add_inventory', 'max_item_count', 'weapon', 'place', 'tool', 'damage', 'cooldown', 'attack_speed'],
    ore: ['base', 'color', 'drop', 'biome', 'chance'],
    structure: ['block'],
    world: ['seed'],
    biome: ['base', 'ground', 'sand', 'rock', 'mob', 'trees', 'music', 'effect', 'structure', 'size']
  };
  function defLine(kind, t, st) {
    var m = /^([a-z_]+)(?::)?(?:\s+(.*))?$/i.exec(t.replace(/:$/, '')), key = m ? m[1].toLowerCase() : '', val = (m && m[2] || '').trim(), colon = /^[a-z_]+:/i.test(t), open = /:$/.test(t), e;
    if (!m || DEF[kind].indexOf(key) < 0) {
      var allow = DEF[kind].join(', ');
      if (/^(placeable|weapon|damage|cooldown|attack_speed)\b/.test(t) && kind === 'item' && !/^weapon:$/.test(t)) return { err: E("'" + key + "' goes inside its own block (weapon: place: tool:)") };
      return { err: E("under define " + kind + " you can write: " + allow) };
    }
    st.keys[key] = 1;
    var u = val.replace(/^:\s*/, '');
    switch (kind + ':' + key) {
      case 'mob:spawn': return open ? { opens: 'mob_spawn' } : { err: E('write spawn: and put its lines under it') };
      case 'item:weapon': return open ? { opens: 'item_weapon' } : { err: E('write weapon: and put its lines under it') };
      case 'item:place': return open ? { opens: 'item_place' } : { err: E('write place: and put its lines under it') };
      case 'item:tool': return open ? { opens: 'item_tool' } : { err: E('write tool: and put its lines under it') };
    }
    if (open) return { err: E("'" + key + "' does not open a block") };
    if (key === 'image') return { err: colon && /^".+"$/.test(u) ? null : E('write image: "name"') };
    if (key === 'base') {
      if (kind === 'mob') return { err: monErr(u) };
      if (kind === 'item') return { err: itemErr(u) };
      if (kind === 'ore') return { err: /^(iron|gold|copper|zinc)$/.test(u) ? null : E('ore base must be iron gold copper or zinc') };
      return { err: BIOME[u.toLowerCase()] ? null : E("unknown biome '" + u + "'") };
    }
    if (kind === 'ore' && key === 'biome') { if (colon) return { err: E("under define ore you can write 'biome forest' without a colon", t.replace(/^biome:/, 'biome')) }; return { err: u.split(/\s*,\s*/).map(function (b) { return BIOME[b.toLowerCase()] ? null : E("unknown biome '" + b + "'"); }).filter(Boolean)[0] || null }; }
    if (key === 'hp' || key === 'dmg' || key === 'speed' || key === 'size') { if (!/^\d+(\.\d+)?$/.test(u)) return { err: E(key + ' must be a number') }; if (key === 'size') return { err: numRange(u, 200, 3000, 'size') }; return {}; }
    if (key === 'rate') return { err: numRange(u, 1, 1000, 'rate') };
    if (key === 'color' || key === 'ground' || key === 'sand' || (key === 'rock' && kind === 'biome')) return { err: /^:?\s*"#[0-9a-fA-F]{6}"$/.test(val) ? null : E(key + ' needs a color like "#rrggbb"') };
    if (key === 'drop') return (m = /^(.+?)(?: (\d+))?(?: (\d+))?$/.exec(u)) ? { err: itemErr(m[1]) } : { err: E('write drop <item> [min] [max]') };
    if (key === 'hostile') return { err: u.split(/\s*,\s*/).length > 10 ? E('hostile can list at most 10') : null };
    if (key === 'recipe') return { err: recipeErr(u.split(/\s*,\s*/)) };
    if (key === 'makes') return { err: numRange(u, 1, 999, 'makes') };
    if (key === 'eatable' || key === 'wearable') return { err: /^(true|false|yes|no)$/.test(u) || (key === 'wearable' && /^(head|chest|legs|feet|bag)$/.test(u)) ? null : E(key + ' must be true or false') };
    if (key === 'heal') return { err: numRange(u, 0, 16, 'heal') };
    if (key === 'effect' || key === 'held') { var ef = u.split(/\s+/); return { err: !DEFEFFECT[ef[0]] ? E("unknown effect '" + ef[0] + "'. Effects: " + Object.keys(DEFEFFECT).join(' ')) : ef[1] && !inr(ef[1], 1, 86400) ? E('effect seconds must be 1 to 86400') : null }; }
    if (key === 'add_inventory') return { err: /^(7|14|21|28)$/.test(u) ? null : E('add_inventory must be 7 14 21 or 28') };
    if (key === 'max_item_count') return { err: numRange(u, 1, 9999, 'max_item_count') };
    if (key === 'damage' || key === 'cooldown' || key === 'attack_speed') return { err: numRange(u, key === 'damage' ? 0 : 0.05, key === 'damage' ? 10000 : 600, key) };
    if (key === 'block') return (m = /^(.+?) (-?\d+) (-?\d+)$/.exec(u)) ? { err: itemErr(m[1]) || (inr(m[2], -60, 60) && inr(m[3], -60, 60) ? null : E('block X Y must be -60 to 60')) } : { err: E('write block <item> X Y') };
    if (key === 'seed') return { err: /^:?\s*\d{1,9}$/.test(val) ? null : E('seed must be a number of 1 to 9 digits') };
    if (key === 'mob') return (m = /^(.+?)(?: max (\d+))?(?: rate (\d+))?$/.exec(u)) ? { err: monErr(m[1]) } : {};
    if (key === 'trees') return { err: u === 'none' || BIOME[u] ? null : E("unknown biome '" + u + "'") };
    if (key === 'music') return { err: MUSIC[u] ? null : E("unknown music '" + u + "'") };
    if (key === 'structure') return { err: /^".+"(?: \d+)?$/.test(u) ? null : E('write structure "name" [N]') };
    return {};
  }
  var SUB = {
    mob_spawn: function (t, st) {
      var m = /^([a-z_]+):\s*(.*)$/.exec(t); if (!m) return { err: E('write natural_spawnable: | biome: | max_spawn_count:') };
      st.keys[m[1]] = m[2];
      if (m[1] === 'natural_spawnable') return { err: /^(true|false|yes|no)$/.test(m[2]) ? null : E('natural_spawnable must be true or false') };
      if (m[1] === 'biome') return { err: m[2].split(/\s*,\s*/).map(function (b) { return BIOME[b.toLowerCase()] ? null : E("unknown biome '" + b + "'"); }).filter(Boolean)[0] || null };
      if (m[1] === 'max_spawn_count') return { err: numRange(m[2], 1, 1000, 'max_spawn_count') };
      return { err: E("under spawn: you can write natural_spawnable, biome, max_spawn_count") };
    },
    item_weapon: function (t, st) {
      var m = /^([a-z_]+):\s*(.*)$/.exec(t); if (!m) return { err: E('write weaponable: | item_damage: | item_attack_speed: | rune:') };
      if (m[1] === 'weaponable') return { err: /^(true|false)$/.test(m[2]) ? null : E('weaponable must be true or false') };
      if (m[1] === 'item_damage') return { err: numRange(m[2], 0, 10000, 'item_damage') };
      if (m[1] === 'item_attack_speed') return { err: numRange(m[2], 0.05, 600, 'item_attack_speed') };
      if (m[1] === 'rune') return { err: /^(fire|ice|venom|life)$/.test(m[2]) ? null : E('rune must be fire ice venom or life') };
      return { err: E('under weapon: you can write weaponable, item_damage, item_attack_speed, rune') };
    },
    item_place: function (t, st) {
      if (/^interaction:$/.test(t)) return { opens: 'cmd' };
      var m = /^([a-z_]+):\s*(.*)$/.exec(t); if (!m) return { err: E('write placeable: | placed_image: | destroy_time: | destroy_tool: | interaction:') };
      st.keys[m[1]] = m[2];
      if (m[1] === 'placeable') return { err: /^(true|false)$/.test(m[2]) ? null : E('placeable must be true or false') };
      if (m[1] === 'placed_image') return { err: /^".+"$/.test(m[2]) ? null : E('placed_image needs "name"') };
      if (m[1] === 'destroy_time') return { err: numRange(m[2], 0.1, 600, 'destroy_time') };
      if (m[1] === 'destroy_tool') return {};
      return { err: E('under place: you can write placeable, placed_image, destroy_time, destroy_tool, interaction:') };
    },
    item_tool: function (t) {
      var m = /^([a-z_]+):\s*(.*)$/.exec(t); if (!m) return { err: E('write toolable: | max_damage: | destroy_time: | quick_destroy_blocks:') };
      if (m[1] === 'toolable') return { err: /^(true|false)$/.test(m[2]) ? null : E('toolable must be true or false') };
      if (m[1] === 'max_damage') return { err: numRange(m[2], 0, 100000, 'max_damage') };
      if (m[1] === 'destroy_time') return { err: numRange(m[2], 0.1, 600, 'destroy_time') };
      if (m[1] === 'quick_destroy_blocks') return {};
      return { err: E('under tool: you can write toolable, max_damage, destroy_time, quick_destroy_blocks') };
    }
  };
  function closeDef(st) {   // 묶음이 끝날 때 꼭 있어야 하는 줄 확인 → [{n, msg}]
    var k = st.keys, out = [], need = function (key, kind) { if (!k[key]) out.push({ n: st.n, msg: "define " + kind + " needs '" + key + "'" }); };
    if (st.ctx === 'def_mob') { need('base', 'mob'); need('image', 'mob'); }
    if (st.ctx === 'def_item') { need('base', 'item'); need('image', 'item'); }
    if (st.ctx === 'def_ore') need('base', 'ore');
    if (st.ctx === 'def_structure') need('block', 'structure');
    if (st.ctx === 'def_world') need('seed', 'world');
    if (st.ctx === 'mob_spawn' && /^(true|yes)$/.test(k.natural_spawnable || '') && !k.biome) out.push({ n: st.n, msg: 'natural_spawnable: true needs a biome: line' });
    if (st.ctx === 'item_place' && k.placeable === 'true' && !k.placed_image) out.push({ n: st.n, msg: 'placeable: true needs a second image line (placed_image:)' });
    return out;
  }

  // ---- 최상위 줄 ----
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function topLine(t, first, st) {
    var m, open = /:$/.test(t), body = open ? t.slice(0, -1).trim() : t;
    if (first && UUID.test(t)) return {};
    if ((m = /^(?:mod|resource pack|pack) (".*")$/i.exec(t))) return { err: q(m[1], 1, 40) ? null : E('mod name must be 1 to 40 letters') };
    if ((m = /^mod_descri[bp]tion:\s*(.*)$/i.exec(t))) { var dv = m[1].replace(/^"(.*)"$/, '$1'); return { err: dv.length >= 1 && dv.length <= 120 ? null : E('description must be 1 to 120 letters') }; }
    if (/^use_mod_uuid: \S+$/i.test(t)) return {};
    if ((m = /^defined window (".*")$/i.exec(body)) && open) return { err: q(m[1], 1, 30) ? null : E('window name must be 1 to 30 letters'), opens: 'win' };
    if (/^on\b/i.test(t)) {
      if (!open) return { err: E("write ':' at the end of the on line", t + ':'), opens: 'cmd' };
      return { err: eventErr(body.slice(2)), opens: 'cmd' };
    }
    if (/^every\b/i.test(t)) {
      if (!open) return { err: E("write ':' at the end of the every line", t + ':'), opens: 'cmd' };
      m = /^every (?:(\d+)|%\{[^}]*\}%) seconds?$/i.exec(body);
      return m ? { err: m[1] && !inr(m[1], 1, 3600) ? E('every needs a whole number of seconds, 1 to 3600', t.replace(/every \d+/i, 'every ' + clamp(m[1], 1, 3600))) : null, opens: 'cmd' } : { err: E('write every N seconds:') };
    }
    if (/^rename:$/i.test(t)) return { opens: 'rename' };
    if (/^(?:disable|enable) collision of \S+$/i.test(t)) return {};
    if (/^publish_aliases:$/i.test(t)) return { opens: 'alias' };
    if ((m = /^define (\w+) (".*")$/i.exec(body)) && open) {
      var k = m[1].toLowerCase();
      if (!DEF[k]) return { err: E("unknown define kind '" + m[1] + "'. Use mob item ore structure world biome") };
      return { err: q(m[2], 1, 20) ? null : E('define name must be 1 to 20 letters'), opens: 'def_' + k };
    }
    if (/^api potato/i.test(t)) return { err: E('old syntax. Use publish_aliases:') };
    var w = (/^(\S+)/.exec(t) || [])[1] || t;
    return { err: E("I don't understand '" + w + "'. Start a line with: mod, on, every, define, defined window, rename, publish_aliases") };
  }

  // ---- 검사 본체 ----
  // 코드 글 → { lines:[{n, text}], total, bad:[{n, text, msg, fix}], closed:[{n, msg}] } . n 은 1부터 센 줄 번호(빈 줄·주석 줄 포함해 센다).
  function check(code) {
    var raw = String(code == null ? '' : code).replace(/\r\n?/g, '\n').split('\n'), lines = [], bad = [], i, first = true;
    var stack = [{ ind: 0, ctx: 'top', lastIf: null }], pending = null, MAXDEPTH = 12;
    function add(n, text, e) { if (e) bad.push({ n: n, text: text, msg: e.msg, fix: e.fix }); }
    function closeTop() {
      var s = stack.pop(); if (s && s.keys) closeDef(s).forEach(function (c) { bad.push({ n: c.n, text: lines.filter(function (l) { return l.n === c.n; }).map(function (l) { return l.text; })[0] || '', msg: c.msg }); });
    }
    for (i = 0; i < raw.length; i++) {
      var src = raw[i], tt = src.replace(/\s+$/, '');
      if (!tt.trim() || /^\s*#/.test(tt)) continue;
      var ind = 0, lead = /^[ \t]*/.exec(tt)[0].replace(/\t/g, '    ').length, text = tt.trim(), n = i + 1;
      ind = lead;
      lines.push({ n: n, text: text, ind: ind, raw: tt });
      var errs = [];
      // 줄 끝 주석
      var mk = mask(text), hi = mk.indexOf('#'), fixed = text;
      if (hi >= 0) { fixed = text.slice(0, hi).replace(/\s+$/, ''); errs.push(E("I don't understand '" + ((/^\S+/.exec(text) || [''])[0]) + "'. A comment must be on its own line (# only at the start of a line)", fixed)); }
      // 변수 중괄호
      var vm = /\bvariable\s+(?!\{)([a-z_][a-z0-9_]*)/i.exec(mask(fixed));
      if (vm && !/^(?:say|chat|broadcast|title|hud|text)\b/.test(fixed)) errs.push(E('write variables in braces, like variable {' + vm[1] + '}', fixed.replace(/\bvariable\s+(?!\{)([a-z_][a-z0-9_]*)/gi, function (all, nm, off) { return mask(fixed).slice(off, off + all.length) === all ? 'variable {' + nm + '}' : all; })));
      // 묶음 안/밖
      if (pending) {
        if (ind <= pending.ind) { add(pending.n, pending.text, E('nothing is written under this line')); pending = null; }
        else { stack.push({ ind: ind, ctx: pending.ctx, lastIf: null, keys: {}, n: pending.n, text: pending.text }); pending = null; }
      }
      while (stack.length > 1 && ind < stack[stack.length - 1].ind) closeTop();
      var top = stack[stack.length - 1];
      if (stack.length === 1 && ind !== 0) errs.push(E('this line should not be indented'));
      else if (ind !== top.ind) errs.push(E('indent does not match the line above'));
      if (stack.length > MAXDEPTH) errs.push(E('blocks are nested too deep'));
      // 줄의 뜻
      var r, ctx = top.ctx, opens = null, kind = null;
      if (ctx === 'top') r = topLine(text, first, top);
      else if (ctx === 'cmd') r = cmdLine(text);
      else if (ctx === 'ui') r = (/^text (".*")$/.exec(text) ? { err: q(/^text (".*")$/.exec(text)[1], 1, 80) ? null : E('ui text must be 1 to 80 letters') } : { err: E('under ui only text "..." lines can be written') });
      else if (ctx === 'win') {
        var wm;
        if ((wm = /^text (".*")$/.exec(text))) r = { err: q(wm[1], 1, 200) ? null : E('window text must be 1 to 200 letters') };
        else if (/^input (".*?") into (\{[_:]?[a-z0-9_]{1,20}[_:]?\})$/.test(text)) r = /\{_/.test(text) ? { err: E('{_n_} cannot be used for input') } : {};
        else if (/^button\b/.test(text)) r = cmdLine(text);
        else r = { err: E('in a defined window only text, input and button can be written') };
      }
      else if (ctx === 'rename') { var rm = /^([a-z0-9_]+) = (".*")$/.exec(text); r = rm ? { err: itemErr(rm[1]) || (q(rm[2], 1, 40) ? null : E('new name must be 1 to 40 letters')) } : { err: E('write item_id = "new name"') }; }
      else if (ctx === 'alias') { if (/^aliases_name: ".*"$/.test(text)) r = {}; else if (text === 'use_command:') r = { opens: 'cmd' }; else r = { err: E('write aliases_name: "%name%" then use_command:') }; }
      else if (/^def_/.test(ctx)) r = defLine(ctx.slice(4), text, top);
      else if (SUB[ctx]) r = SUB[ctx](text, top);
      else r = {};
      r = r || {};
      if (r.err) errs.push(r.err);
      // else 짝
      if (ctx === 'cmd' || ctx === 'win') {
        var lk = r.kind || (/^button\b|^add button\b/.test(text) ? 'other' : 'other');
        if (lk === 'else' || lk === 'elseif') {
          if (!top.lastIf || top.lastIf === 'else') errs.push(E(top.lastIf === 'else' ? 'this if already has an else' : 'else has to come right under an if, with the same indent'));
          top.lastIf = lk === 'else' ? 'else' : 'elseif';
        } else top.lastIf = lk === 'if' ? 'if' : null;
      }
      // 이 줄의 오류는 한 줄에 하나만 보인다(처음 것). 자동 고침이 있는 오류가 앞에 오도록.
      if (errs.length) {
        var pick = errs.filter(function (x) { return typeof x.fix === 'string' || x.sub; })[0] || errs[0];
        if (typeof pick.fix !== 'string' && pick.sub) {   // 바꿀 글이 줄 안에 딱 한 번 나올 때만 그 자리를 고친다
          var re = new RegExp('(?<![\\w.])' + pick.sub[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w.])', 'g'), cnt = (text.match(re) || []).length;
          if (cnt === 1) pick = { msg: pick.msg, fix: text.replace(re, pick.sub[1]) };
        }
        add(n, text, pick);
      }
      if (r.opens) pending = { ind: ind, ctx: r.opens, n: n, text: text };
      first = false;
    }
    if (pending) add(pending.n, pending.text, E('nothing is written under this line'));
    while (stack.length > 1) closeTop();
    bad.sort(function (a, b) { return a.n - b.n; });
    return { lines: lines, total: lines.length, bad: bad };
  }

  // ---- 자동 고침: 코드가 확실히 아는 것만 ----
  // 오류에 fix(그 줄 전체의 새 글)가 있으면 바꾼다. 들여쓰기는 그대로 둔다. 몇 번 돌려 연달아 나오는 오류까지 고친다.
  function autofix(code) {
    var cur = String(code == null ? '' : code).replace(/\r\n?/g, '\n'), round;
    for (round = 0; round < 4; round++) {
      var r = check(cur), fixes = r.bad.filter(function (b) { return typeof b.fix === 'string' && b.fix !== b.text; });
      if (!fixes.length) break;
      var arr = cur.split('\n'), seen = {};
      fixes.forEach(function (b) { if (seen[b.n]) return; seen[b.n] = 1; var lead = /^[ \t]*/.exec(arr[b.n - 1])[0]; arr[b.n - 1] = lead + b.fix; });
      cur = arr.join('\n');
    }
    return cur;
  }

  // 코드 줄 비교: 원래 코드에 없던 줄(공백 무시)의 개수와 모양 = "고친 곳"
  function changed(a, b) {
    var seen = {}, out = [];
    String(a).split('\n').forEach(function (l) { var k = l.trim(); if (k && k.charAt(0) !== '#') seen[k] = (seen[k] || 0) + 1; });
    String(b).split('\n').forEach(function (l, i) { var k = l.trim(); if (!k || k.charAt(0) === '#') return; if (seen[k] > 0) seen[k]--; else out.push({ n: i + 1, text: k }); });
    return out;
  }

  // ---- 글에서 코드 꺼내기 ----
  function extractCode(text) {
    var t = String(text == null ? '' : text), m = /```[ \t]*(?:bs|beaconscript|beacon)?[^\n]*\n([\s\S]*?)```/i.exec(t);
    if (m && m[1].trim()) return m[1].replace(/\s+$/, '');
    // 울타리 없이 붙인 글: mod / on / define / every 로 시작하는 줄부터 끝까지
    var lines = t.split('\n'), s = -1;
    for (var i = 0; i < lines.length; i++) if (/^\s*(?:mod\s+"|on\s+.+:\s*$|define\s+\w+\s+".*":\s*$|every\s+\d+\s+seconds:\s*$|defined window\b|rename:\s*$|publish_aliases:\s*$|use_mod_uuid:|mod_descri)/i.test(lines[i])) { s = i; break; }
    return s < 0 ? '' : lines.slice(s).join('\n').replace(/\s+$/, '');
  }
  function looksLikeCode(text) { return !!extractCode(text); }
  // 후보만 모은다(어느 기능인지는 하이쿠가 정한다): BeaconScript 낱말이 있거나, 코드처럼 생긴 글이 붙어 있을 때
  function wanted(text) {
    var t = String(text == null ? '' : text); if (!t.trim()) return false;
    return /beacon\s?script|비콘\s?스크립트|비콘\s?폴|beaconfall|\.bs\b/i.test(t) || (t.length < 20000 && /\n/.test(t) && looksLikeCode(t) && /^\s*on\s+\S+.*:\s*$/im.test(t));
  }

  // ---- 비슷한 예제 찾기: data/beacon-examples.json (설명 → 모드 코드 409쌍, 검사기를 통과한 것만) ----
  // 참고 자료로만 쓴다(코드를 짤 때 prompt 에 2~3개 보여 줌). 글자 두 개씩 끊은 조각 + BM25 로 설명과 영어 이름을 견준다.
  var MINSC = 6, EXAMPLE_URL = 'data/beacon-examples.json', exLoad = null;
  function exTokens(s) {
    var t = String(s == null ? '' : s).toLowerCase(), out = [], m, re = /[a-z0-9_]{2,}/g;
    while ((m = re.exec(t))) out.push(m[0]);
    t.replace(/[^가-힣]+/g, ' ').split(' ').forEach(function (w) { for (var i = 0; i + 1 < w.length; i++) out.push(w.substr(i, 2)); if (w.length === 1) out.push(w); });
    return out;
  }
  function exIndex(rows) {
    if (rows._idx) return rows._idx;
    var df = {}, docs = rows.map(function (r) {
      var title = (/^mod\s+"([^"]*)"/m.exec(r[2]) || [])[1] || '', tf = {}, toks = exTokens(r[1] + ' ' + title + ' ' + title);
      toks.forEach(function (k) { tf[k] = (tf[k] || 0) + 1; });
      Object.keys(tf).forEach(function (k) { df[k] = (df[k] || 0) + 1; });
      return { tf: tf, len: toks.length };
    }), avg = docs.reduce(function (a, d) { return a + d.len; }, 0) / Math.max(1, docs.length);
    var idx = { df: df, docs: docs, avg: avg || 1, n: docs.length };
    try { Object.defineProperty(rows, '_idx', { value: idx }); } catch (e) { /* 무시 */ }
    return idx;
  }
  // rows: [[주제, 설명, 코드], ...] → 부탁과 가장 비슷한 k개(점수가 너무 낮으면 비움)
  function pickExamples(req, rows, k) {
    if (!rows || !rows.length) return [];
    var idx = exIndex(rows), q = {}, qs = exTokens(String(req).replace(/beacon\s?script|비콘\s?스크립트|비콘\s?폴/ig, ' ').slice(0, 1500));
    qs.forEach(function (t) { q[t] = 1; });
    var scored = idx.docs.map(function (d, i) {
      var sc = 0;
      Object.keys(q).forEach(function (t) {
        var f = d.tf[t]; if (!f) return;
        var n = idx.df[t], idf = Math.log(1 + (idx.n - n + 0.5) / (n + 0.5));
        sc += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.len / idx.avg));
      });
      return { i: i, sc: sc };
    }).filter(function (x) { return x.sc > 0; }).sort(function (a, b) { return b.sc - a.sc || a.i - b.i; });
    if (!scored.length) return [];
    var top = scored[0].sc, out = [];
    for (var j = 0; j < scored.length && out.length < (k || 3); j++) {
      if (scored[j].sc < Math.max(MINSC, top * 0.45)) break;
      out.push(rows[scored[j].i]);
    }
    return out;
  }
  // 예제 파일을 한 번만 받아 둔다. 못 받으면 [] (예제 없이 평소대로 만든다)
  function loadExamples(fetcher) {
    if (exLoad) return exLoad;
    var f = fetcher || (root.fetch && root.fetch.bind(root));
    if (!f) return Promise.resolve([]);
    exLoad = Promise.resolve().then(function () { return f(EXAMPLE_URL); }).then(function (r) { return r && r.ok ? r.json() : []; })
      .then(function (a) { return Array.isArray(a) ? a.filter(function (r) { return Array.isArray(r) && typeof r[1] === 'string' && typeof r[2] === 'string'; }) : []; })
      .catch(function () { exLoad = null; return []; });
    return exLoad;
  }
  function examplesText(list) {
    var out = [], used = 0;
    (list || []).forEach(function (r, i) {
      var code = String(r[2]).replace(/\n{3,}/g, '\n\n'), blk = '예제 ' + (i + 1) + ' (' + String(r[1]).slice(0, 200) + ')\n```bs\n' + code + '\n```';
      if (out.length && used + blk.length > 9000) return;
      out.push(blk); used += blk.length;
    });
    return out.join('\n\n');
  }

  // ---- 만들 때 쓰는 요약 자료와 글 ----
  var SPEC = [
    'BeaconScript(.bs) 문법 요약. 키워드는 영어, 한 줄에 명령 하나, 들여쓰기 공백 4칸, 주석은 # 으로 시작하는 줄만(줄 끝에 붙이면 오류).',
    '맨 위: mod "이름" 한 줄(생략 가능). 최상위에 쓸 수 있는 줄은 mod, mod_describtion: "설명", on ...:, every N seconds:, define <mob|item|ore|structure|world|biome> "이름":, defined window "이름":, rename:, publish_aliases: 뿐입니다. 최상위에 set, give, say 같은 명령을 쓰면 오류입니다.',
    '이벤트: on join: / on click: / on key "H" press [cooldown 5 seconds]: / on day: / on night: / on world generate: / on game load: / on command "이름": / on kill wolf: / on mine stone: / on chop tree: / on place|eat|craft <아이템>: / on break <아이템|tree|rock|iron|gold|copper|zinc>: / on damage: / on die: / on respawn: / every 5 seconds:',
    '이벤트 안 조건: if has 3 iron: / if iron in player_hand: / if player hp < 10: / if variable {n} >= 10: / if {n} is set: / if weather is rain: / if inventory is full: / if key "H" press: / else: / else if ...: / chance 30%: . 한 줄에 and 와 or 를 섞지 마세요.',
    '명령: give [N] <아이템> [to player] · remove [N|all] <아이템> from player inventory · heal player N(1~100) · damage player N · give effect speed 10 seconds · teleport player to spawn · title "글" [for 1~10 seconds] · say "글" · broadcast "글" · play sound click|hurt|swing|bow|hit|break · hud "글" [at top left] · spawn <몬스터> [N times] [near player] · kill all <몬스터> · set time day|night · set weather clear|rain|storm · set <아이템> damage 0~100 · set <아이템> speed 0.05~5 · wait N seconds · loop N times: · stop · cancel event',
    '변수는 반드시 중괄호: set variable {n} to 5 / add 1 to variable {n} / subtract 1 from variable {n} / reset variable {n} / 글 안에서는 "합계 {n}".',
    '아이템 id 는 소문자(iron, gold, copper, stone, log, plank, stick, bread, steak, bomb, shield, sword_iron, pickaxe_iron 처럼 게임에 있는 것만). 몬스터 id: slime wolf scorpion spirit spider snake golem croc yeti (앞에 b 를 붙이면 보스). 바이옴: start forest desert volcano jungle mesa rock mangrove ice.',
    '새로 만들기: define item "이름": 아래에 base <아이템>, image: "그림이름", recipe iron 3, stick 1, weapon: (weaponable: true / item_damage: 12 / item_attack_speed: 0.6 / rune: fire). define mob "이름": 아래에 base <몬스터>, image: "그림이름", hp 40, dmg 3, drop gold 1 3, spawn: (natural_spawnable: true / biome: forest, desert / max_spawn_count: 5).',
    '창: defined window "Shop": 아래에 text "글", button "OK" at bottom right: 와 그 아래 명령. 열기: open window "Shop".'
  ].join('\n');

  function genPrompt(req, docs, examples) {
    var ex = examplesText(examples);
    return '비콘폴 모드 언어 BeaconScript(.bs) 코드를 짜 주세요. 아래 문법 요약과 자료에 있는 명령, 이름, 숫자 범위만 쓰고, 없는 명령이나 아이템을 지어내지 마세요. 부탁한 기능이 이 명령들만으로 정확히 되지 않으면 되는 만큼만, 가장 가까운 모양으로 만들어 주세요.\n'
      + '답은 한국어 한 줄 소개(무엇을 하는 모드인지) 다음에 ```bs 코드 블록 하나만 쓰세요. 다른 설명은 쓰지 마세요.\n\n[문법 요약]\n' + SPEC
      + (ex ? '\n\n[비슷한 예제: 검사를 통과한 코드입니다. 쓰는 명령과 줄 모양만 참고하고, 베끼지 말고 부탁에 맞게 새로 쓰세요]\n' + ex : '')
      + (docs ? '\n\n[서고에서 찾은 자료]\n' + String(docs).slice(0, ex ? 3500 : 7000) : '')
      + '\n\n[부탁]\n' + String(req).slice(0, 1500);
  }
  function fixPrompt(code, bad) {
    return '아래 BeaconScript 코드에서 검사기가 찾은 틀린 줄만 고쳐 주세요. 맞는 줄은 그대로 두세요(바꾸지 마세요). 고칠 수 없는 줄은 지우지 말고 가장 가깝게 맞춰 주세요. 답은 고친 전체 코드를 ```bs 코드 블록 하나로만 쓰세요.\n\n[틀린 줄]\n'
      + bad.slice(0, 20).map(function (b) { return '줄 ' + b.n + ': ' + b.text + '  →  ' + b.msg; }).join('\n') + '\n\n[문법 요약]\n' + SPEC + '\n\n[코드]\n```bs\n' + code + '\n```';
  }

  // 한 줄 설명(오류 문구 → 한국어). 같은 영어 문구를 읽기 코드가 낸다는 걸 알려 주기 위해 영어는 그대로 뒤에 둔다.
  function ko(msg) {
    var m;
    if ((m = /^unknown item '(.*?)'\.(?: Did you mean '(.*?)'\?)?/.exec(msg))) return '없는 아이템 「' + m[1] + '」' + (m[2] ? ' → ' + m[2] : '');
    if ((m = /^unknown monster '(.*?)'\.(?: Did you mean '(.*?)'\?)?/.exec(msg))) return '없는 몬스터 「' + m[1] + '」' + (m[2] ? ' → ' + m[2] : '');
    if ((m = /^unknown event '(.*?)'\.(?: Did you mean '(.*?)'\?)?/.exec(msg))) return '없는 이벤트 「' + m[1] + '」' + (m[2] ? ' → ' + m[2] : '');
    if ((m = /^I don't understand '(.*?)'\.(?: Did you mean '(.*?)'\?)?/.exec(msg))) return '읽을 수 없는 줄 「' + m[1] + '」' + (m[2] ? ' → ' + m[2] : '');
    if (/^write variables in braces/.test(msg)) return '변수는 중괄호로 ' + (/like (.*)$/.exec(msg) || [])[1];
    if (/^write ':' at the end/.test(msg)) return '줄 끝에 : 가 빠졌어요';
    if (/^else has to come right under an if/.test(msg)) return 'else 는 if 바로 밑에 같은 들여쓰기로 붙여야 해요';
    if (/^this if already has an else/.test(msg)) return '이 if 에는 이미 else 가 있어요';
    if (/^unknown key/.test(msg)) return '없는 키예요 (A-Z 0-9 F1-F12 Space Control)';
    if ((m = /^title seconds must be/.test(msg))) return 'title 초는 1~10이에요';
    if (/^nothing is written under/.test(msg)) return ':로 끝나는 줄 아래가 비어 있어요';
    if (/^indent does not match/.test(msg)) return '들여쓰기가 윗줄과 안 맞아요';
    if (/should not be indented/.test(msg)) return '맨 앞 줄은 들여쓰기가 없어야 해요';
    if (/mix and with or/.test(msg)) return '한 줄에 and 와 or 를 섞을 수 없어요';
    if (/^A comment must|comment must be/.test(msg)) return '줄 끝에 주석을 붙일 수 없어요';
    if (/ must be -?[\d.]+ to -?[\d.]+/.test(msg)) return '숫자 범위가 맞지 않아요: ' + msg;
    return msg;
  }

  // ---- 흐름: 만들고 검증 / 코드 검수 ----
  // deps.ask(prompt) → 글(Promise). 못 하면 던지거나 '' 를 준다.
  // 돌려주는 값: { text, card, pass, fixed, wrong, left, final, draft } 또는 null(코드를 못 얻음 → 평소 채팅으로)
  function summarize(draft, final, firstBad) {
    var rf = check(final), left = rf.bad, chg = changed(draft, final), pass = rf.total - new Set(left.map(function (b) { return b.n; })).size;
    return { pass: pass, total: rf.total, left: left, chg: chg, wrong: firstBad };
  }
  function verifyCode(draft, deps) {
    var r0 = check(draft), cur = autofix(draft), r1 = check(cur);
    if (!r1.bad.length || !deps || !deps.ask) return Promise.resolve({ draft: draft, first: r0, final: cur });
    function round(code, k) {
      var rc = check(code); if (!rc.bad.length || k >= 2) return Promise.resolve(code);
      return Promise.resolve().then(function () { return deps.ask(fixPrompt(code, rc.bad)); }).then(function (out) {
        var nx = extractCode(out); if (!nx) return code;
        nx = autofix(nx);
        var rn = check(nx);
        // 더 나빠지거나 코드가 확 줄었으면 쓰지 않는다(AI 가 줄을 지워서 "통과"로 만드는 걸 막는다)
        if (rn.bad.length >= rc.bad.length || rn.total < rc.total - 1) return code;
        return round(nx, k + 1);
      }, function () { return code; });
    }
    return round(cur, 0).then(function (final) { return { draft: draft, first: r0, final: final }; });
  }
  function changesText(v) {   // 고친 줄: 틀린 줄 → 고친 줄 (최대 6개)
    var a = v.draft.split('\n'), b = v.final.split('\n'), out = [];
    var chg = changed(v.draft, v.final), bw = {}; v.first.bad.forEach(function (x) { bw[x.n] = x; });
    var pairs = [];
    if (a.length === b.length) a.forEach(function (l, i) { if (l.trim() !== b[i].trim() && l.trim() && l.trim().charAt(0) !== '#') pairs.push([i + 1, l.trim(), b[i].trim()]); });
    else chg.forEach(function (c) { pairs.push([c.n, '', c.text]); });
    pairs.slice(0, 6).forEach(function (p) { out.push('- ' + p[0] + '번째 줄: ' + (p[1] ? '`' + p[1] + '` → ' : '') + '`' + p[2] + '`'); });
    if (pairs.length > 6) out.push('- … 그 밖에 ' + (pairs.length - 6) + '줄');
    return out.join('\n');
  }
  function leftText(left) {
    var seen = {}, out = [];
    left.forEach(function (b) { if (seen[b.n]) return; seen[b.n] = 1; out.push('- ' + b.n + '번째 줄: `' + b.text + '` (' + ko(b.msg) + ')'); });
    return out.slice(0, 6).join('\n');
  }
  function cardOf(v, mode) {
    var wrong = v.first.bad, seen = {};
    return { mode: mode, lines: (function () {
      var bm = {}; wrong.forEach(function (b) { if (!bm[b.n]) bm[b.n] = b; });
      return v.draft.split('\n').map(function (l, i) { var b = bm[i + 1]; return { n: i + 1, text: l.slice(0, 200), bad: b ? ko(b.msg).slice(0, 160) : '' }; }).slice(0, 400);
    })(), final: v.final.slice(0, 20000), wrong: Object.keys((function () { var o = {}; wrong.forEach(function (b) { o[b.n] = 1; }); return o; })()).length, pass: check(v.final).total - new Set(check(v.final).bad.map(function (b) { return b.n; })).size };
  }
  function answerText(v, intro) {
    var s = summarize(v.draft, v.final, v.first.bad), fence = '```', head = '「통과 ' + s.pass + '줄 · 고친 곳 ' + s.chg.length + '줄' + (s.left.length ? ' · 남은 오류 ' + new Set(s.left.map(function (b) { return b.n; })).size + '줄' : '') + '」';
    var parts = [];
    if (intro) parts.push(intro.trim());
    parts.push(fence + 'bs\n' + v.final + '\n' + fence);
    parts.push(head);
    var ct = changesText(v); if (ct) parts.push(ct);
    if (s.left.length) parts.push('아직 맞지 않는 줄\n' + leftText(s.left));
    return parts.join('\n\n');
  }

  function generate(req, docs, deps) {
    return Promise.resolve().then(function () { return deps.examples ? deps.examples(req) : []; }).catch(function () { return []; }).then(function (ex) {
      return deps.ask(genPrompt(req, docs, Array.isArray(ex) ? ex : []));
    }).then(function (out) {
      var code = extractCode(out); if (!code) return null;
      var intro = String(out).split('```')[0].replace(/\s+/g, ' ').trim().slice(0, 200);
      return verifyCode(code, deps).then(function (v) { return { text: answerText(v, intro), card: cardOf(v, 'make'), v: v }; });
    });
  }
  function review(codeText, deps) {
    var code = extractCode(codeText); if (!code) return Promise.resolve(null);
    return verifyCode(code, deps).then(function (v) {
      var s = summarize(v.draft, v.final, v.first.bad);
      if (!v.first.bad.length) return { text: '검사한 ' + s.total + '줄이 모두 맞아요.\n\n「통과 ' + s.total + '줄 · 고친 곳 0줄」', card: cardOf(v, 'review'), v: v };
      return { text: answerText(v, '틀린 곳 ' + new Set(v.first.bad.map(function (b) { return b.n; })).size + '줄을 고친 코드예요.'), card: cardOf(v, 'review'), v: v };
    });
  }

  // ---- 카드(브라우저): 틀린 줄은 빨갛게, 줄 밑에 이유 ----
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clean(c) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.lines)) return null;
    return { mode: c.mode === 'review' ? 'review' : 'make', wrong: Math.max(0, Math.min(9999, Number(c.wrong) || 0)), pass: Math.max(0, Math.min(99999, Number(c.pass) || 0)), final: String(c.final || '').slice(0, 20000),
      lines: c.lines.slice(0, 400).map(function (l) { return { n: Number(l && l.n) || 0, text: String((l && l.text) || '').slice(0, 200), bad: String((l && l.bad) || '').slice(0, 160) }; }) };
  }
  function build(card) {
    var c = clean(card); if (!c) return null;
    var box = el('div', 'calc-card gh-card bs-card'), body = el('div', 'cc-sec'), h = el('div', 'cc-head');
    h.appendChild(el('span', 'cc-chip', '검수')); h.appendChild(el('span', 'cc-title', c.wrong ? '틀린 줄 ' + c.wrong + '개' : '틀린 줄 없음')); box.appendChild(h);
    var pre = el('div', 'bs-code');
    c.lines.forEach(function (l) {
      var row = el('div', 'bs-row' + (l.bad ? ' bad' : '')); row.appendChild(el('span', 'bs-n', String(l.n))); row.appendChild(el('span', 'bs-t', l.text || ' '));
      pre.appendChild(row); if (l.bad) pre.appendChild(el('div', 'bs-why', l.bad));
    });
    body.appendChild(pre);
    var row2 = el('div', 'gh-btns'), cp = el('button', 'btn pri', '고친 코드 복사'); cp.type = 'button'; row2.appendChild(cp); body.appendChild(row2);
    cp.addEventListener('click', function () {
      var done = function () { cp.textContent = '복사됨'; setTimeout(function () { cp.textContent = '고친 코드 복사'; }, 1200); };
      try { root.navigator.clipboard.writeText(c.final).then(done, function () { /* 복사가 막힌 브라우저 */ }); } catch (e) { /* 무시 */ }
    });
    box.appendChild(body);
    return box;
  }
  function attach(node, card) {
    if (!node || node.querySelector(':scope > .bs-card')) return null;
    var b = build(card); if (!b) return null;
    var bubble = node.querySelector(':scope > .bubble');
    if (bubble && bubble.nextSibling) node.insertBefore(b, bubble.nextSibling); else node.appendChild(b);
    return b;
  }

  var api = { check: check, autofix: autofix, changed: changed, extractCode: extractCode, wanted: wanted, looksLikeCode: looksLikeCode, genPrompt: genPrompt, pickExamples: pickExamples, loadExamples: loadExamples, examplesText: examplesText, fixPrompt: fixPrompt, verifyCode: verifyCode,
    answerText: answerText, generate: generate, review: review, clean: clean, build: build, attach: attach, ko: ko, SPEC: SPEC, _items: Object.keys(ITEM).length };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricBeacon = api;
})(typeof window !== 'undefined' ? window : globalThis);
