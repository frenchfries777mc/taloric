'use strict';
// 실행: node test/beacon.test.js   (BeaconScript 검사기: 만들고 검증 + 코드 검수. 브라우저와 AI 는 가짜)
const assert = require('assert'), fs = require('fs'), path = require('path');
const B = require('../js/beacon.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const bad = (code) => B.check(code).bad;

(async () => {
  // 1. 자료 §12 의 예제 10개는 모두 통과해야 한다(읽기 코드로 확인된 글)
  const EX = [
    'mod "Welcome Gift"\nmod_describtion: "Gives bread to new players"\n\non join:\n    say "Welcome!"\n    give 3 bread\n    title "Hello" for 3 seconds\n',
    'mod "Stone Counter"\n\non mine stone:\n    add 1 to variable {stones}\n    if variable {stones} >= 10:\n        say "You mined 10 stones!"\n        reset variable {stones}\n',
    'mod "Night Guard"\n\non night:\n    broadcast "Night has fallen"\n    spawn slime 3 times near player\n\non day:\n    kill all slime\n',
    'mod "Key Heal"\n\non key "H" press cooldown 5 seconds:\n    if player hp < 10:\n        heal player 5\n        play sound click\n    else:\n        say "You are healthy"\n',
    'mod "Define Demo"\n\ndefine item "Fire Sword":\n    base sword_iron\n    image: "sword_iron"\n    recipe iron 3, stick 1\n    weapon:\n        weaponable: true\n        item_damage: 12\n        item_attack_speed: 0.6\n        rune: fire\n\ndefine mob "Big Slime":\n    base slime\n    image: "slime"\n    hp 40\n    dmg 3\n    drop gold 1 3\n    spawn:\n        natural_spawnable: true\n        biome: forest, desert\n        max_spawn_count: 5\n',
    'mod "Window Demo"\n\ndefined window "Shop":\n    text "Welcome to the shop"\n    button "Buy bread" at bottom right color "#2a8f5a":\n        if has 2 gold:\n            remove 2 gold from player inventory\n            give 1 bread\n        else:\n            say "Not enough gold"\n\non key "B" press:\n    open window "Shop"\n',
    'mod "Loop Demo"\n\non click:\n    loop 3 times:\n        add 1 to variable {n}\n    say "Counted {n}"\n    if {n} is set:\n        wait 2 seconds\n        hud "Clicks counted" at top left\n',
    'mod "Chain"\n\non kill wolf or snake:\n    chance 30%:\n        give 1 steak\n    if player hp < 5 and inventory is not full:\n        heal player 3\n',
    'mod "Terrain"\n\non world generate:\n    fill 0 0 99 99 to land\n    generate island\n    generate biome "Moon" 2 times\n\ndefine biome "Moon":\n    base desert\n    ground: "#c8c8d0"\n    size 800\n',
    'mod "Rename"\n\nrename:\n    log = "Wood"\n'
  ];
  EX.forEach((c, i) => { const r = B.check(c); eq(r.bad.length, 0, '예 ' + (i + 1) + ' ' + JSON.stringify(r.bad)); ok(r.total > 0); });

  // 2. 위키의 여러 문법을 한꺼번에 담은 글(이벤트 20가지, 명령, 창, 별칭, define 6종)도 통과
  const valid = fs.readFileSync(path.join(__dirname, 'beacon-valid.bs'), 'utf8');
  eq(B.check(valid).bad.length, 0, JSON.stringify(B.check(valid).bad));

  // 3. 자료 §11 의 자주 하는 실수는 모두 잡는다
  const T = (code, frag, line) => { const b = bad('mod "T"\non join:\n' + code.split('\n').map((l) => '    ' + l).join('\n') + '\n'); ok(b.length >= 1, code); ok(b.some((x) => x.msg.indexOf(frag) >= 0), code + ' → ' + JSON.stringify(b)); };
  T('add 1 to variable coins', 'write variables in braces');
  T('give 1 Iron', "unknown item 'Iron'. Did you mean 'iron'?");
  T('spawn dragon', "unknown monster 'dragon'");
  T('say "x" # 주석', 'comment');
  T('title "x" for 20 seconds', 'title seconds must be 1 to 10');
  T('set sword_iron damage 200', 'damage must be 0 to 100');
  T('give 3 iron to player inventory 9', 'inventory slot must be 1 to 7');
  T('if has iron and has gold or has copper:\n    say "a"', "you can't mix and with or");
  T('say "a"\nelse:\n    say "b"', 'else has to come right under an if');
  T('if has iron:\n    say "a"\nelse:\n    say "b"\nelse:\n    say "c"', 'this if already has an else');
  T('heal player 500', 'heal must be 1 to 100');
  T('give 3 coal', "unknown item 'coal'");
  T('wait 0 seconds', 'wait seconds must be 0.1 to 3600');
  T('if player day > 3:\n    say "a"', "'player day' can't be used");
  const top = bad('mod "T"\nset variable {a} to 3\n'); ok(top[0].msg.indexOf("I don't understand 'set'") === 0, JSON.stringify(top));
  ok(bad('on mine iron:\n    say "a"\n')[0].msg.indexOf("'mine' does not take 'iron'") === 0);
  ok(bad('on join:\n')[0].msg === 'nothing is written under this line');
  ok(bad('every 0 seconds:\n    say "a"\n')[0].msg.indexOf('every needs a whole number') === 0);
  ok(bad('on join:\n    say "a"\n      say "b"\n')[0].msg === 'indent does not match the line above');
  ok(bad('  on join:\n    say "a"\n')[0].msg === 'this line should not be indented');
  ok(bad('on jion:\n    say "a"\n')[0].msg.indexOf("Did you mean 'join'") > 0);
  ok(bad('on key "Z1" press:\n    say "a"\n')[0].msg.indexOf('unknown key') === 0);
  ok(bad('define mob "X":\n    base slime\n')[0].msg.indexOf("needs 'image'") > 0);
  ok(bad('define item "X":\n    base stick\n    image: "x"\n    placeable: true\n')[0].msg.indexOf('goes inside its own block') > 0);
  ok(bad('define ore "R":\n    base gold\n    biome: forest\n')[0].msg.indexOf('under define ore') === 0);
  ok(bad('on join:\n    open window "x"\n    say "ok"\n').length === 0, 'open window 는 창이 없어도 읽을 때는 통과(자료 §11)');
  ok(bad('on join:\n    set variable {a} to 1\n    say "a" # b\n    fly\n').length === 2);

  // 4. 자동 고침: 확실한 것은 코드가 고치고, 나머지는 그대로 둔다
  const messy = 'mod "T"\non join:\n    add 1 to variable coins\n    give 1 Iron\n    spawn dragon\n    say "x" # 주석\n    title "x" for 20 seconds\n    set sword_iron damage 200\n    give 3 iron to player inventory 9\n    heal player 500\non mine iron:\n    say "b"\nevery 0 seconds:\n    say "z"\n';
  const fx = B.autofix(messy), left = bad(fx);
  eq(left.length, 1, JSON.stringify(left)); ok(/spawn dragon/.test(left[0].text));
  ok(fx.indexOf('add 1 to variable {coins}') > 0 && fx.indexOf('give 1 iron') > 0 && fx.indexOf('say "x"\n') > 0 && fx.indexOf('for 10 seconds') > 0 && fx.indexOf('damage 100') > 0 && fx.indexOf('inventory 7') > 0 && fx.indexOf('heal player 100') > 0 && fx.indexOf('on break iron:') >= 0 && fx.indexOf('every 1 seconds:') >= 0, fx);
  ok(fx.indexOf('\n    say "x" # 주석') < 0);
  eq(B.autofix(valid), valid.replace(/\r\n?/g, '\n'), '맞는 글은 그대로');
  ok(B.changed('a\nb\nc', 'a\nB\nc').length === 1 && B.changed('a\nb', 'a\nb').length === 0);

  // 5. 코드 꺼내기와 후보 모으기
  ok(B.extractCode('설명\n```bs\nmod "A"\non join:\n    say "x"\n```\n끝') === 'mod "A"\non join:\n    say "x"');
  ok(B.extractCode('이거 봐 줘\nmod "A"\non join:\n    say "x"').indexOf('mod "A"') === 0);
  eq(B.extractCode('오늘 날씨 어때'), '');
  ok(B.wanted('Beaconscript로 총 모드 하나 짜줘') && B.wanted('비콘 스크립트 코드 검수') && !B.wanted('오늘 점심 뭐 먹지') && B.wanted('이거 봐 줘\non join:\n    say "x"'));

  // 6. 만들고 검증: 가짜 AI 가 틀린 줄이 든 코드를 주면 코드가 고치고 요약을 붙인다
  const asks = [];
  const draft = '짧은 총 모드예요.\n```bs\nmod "Gun"\n\non key "G" press:\n    give 1 Bomb\n    add 1 to variable shots\n    say "bang"\n    spawn dragon\n```';
  let g = await B.generate('총 모드 하나 짜줘', '서고 자료', { ask: async (p) => { asks.push(p); return asks.length === 1 ? draft : '```bs\nmod "Gun"\n\non key "G" press:\n    give 1 bomb\n    add 1 to variable {shots}\n    say "bang"\n    spawn wolf\n```'; } });
  ok(g && g.text.indexOf('「통과 6줄 · 고친 곳 3줄」') > 0, g && g.text);
  ok(asks.length === 2 && asks[1].indexOf('spawn dragon') > 0 && asks[0].indexOf('서고 자료') > 0 && asks[0].indexOf('총 모드 하나 짜줘') > 0, '두 번째 질문에는 남은 틀린 줄만');
  ok(g.text.indexOf('give 1 bomb') > 0 && g.text.indexOf('짧은 총 모드예요.') === 0 && g.card.wrong === 3, g.text);
  eq(B.check(g.v.final).bad.length, 0);
  // AI 가 줄을 지워 "통과"로 만들면 쓰지 않는다
  let g2 = await B.generate('x', '', { ask: async (p) => (p.indexOf('틀린 줄만') > 0 ? '```bs\nmod "G"\non join:\n    say "a"\n```' : '```bs\nmod "G"\non join:\n    say "a"\n    spawn dragon\n    say "b"\n    say "c"\n```') });
  ok(g2.text.indexOf('남은 오류 1줄') > 0 && g2.text.indexOf('spawn dragon') > 0, g2.text);
  // AI 가 더 나쁘게 고치면 쓰지 않는다
  let g3 = await B.generate('x', '', { ask: async (p) => (p.indexOf('틀린 줄만') > 0 ? '```bs\nmod "G"\non join:\n    spawn dragon\n    fly\n```' : '```bs\nmod "G"\non join:\n    spawn dragon\n```') });
  ok(g3.text.indexOf('남은 오류 1줄') > 0 && g3.text.indexOf('fly') < 0);
  // AI 가 실패하거나 코드를 안 주면
  eq(await B.generate('x', '', { ask: async () => '죄송합니다' }), null);
  let g4 = await B.generate('x', '', { ask: async (p) => { if (p.indexOf('틀린 줄만') > 0) throw new Error('net'); return '```bs\nmod "G"\non join:\n    spawn dragon\n```'; } });
  ok(g4.text.indexOf('남은 오류 1줄') > 0, '고침 요청이 실패해도 결과는 나간다');
  // 처음부터 맞으면 AI 를 한 번만 부른다
  let calls = 0, g5 = await B.generate('x', '', { ask: async () => { calls++; return '한 줄 소개\n```bs\nmod "G"\non join:\n    say "a"\n```'; } });
  eq(calls, 1); ok(g5.text.indexOf('「통과 3줄 · 고친 곳 0줄」') > 0 && g5.card.wrong === 0, g5.text);

  // 7. 코드 검수: 붙인 코드의 틀린 줄을 빨갛게(카드), 고친 코드는 답 글에
  const pasted = '이 코드 봐 줘\n```\nmod "Mine"\non mine stone:\n    add 1 to variable stones\n    if variable {stones} >= 10\n        say "ten"\n```';
  let rv = await B.review(pasted, { ask: async () => '' });
  ok(rv && rv.card.mode === 'review' && rv.card.wrong === 2, JSON.stringify(rv && rv.card.wrong));
  ok(rv.card.lines.filter((l) => l.bad).map((l) => l.n).join() === '3,4', JSON.stringify(rv.card.lines));
  ok(rv.text.indexOf('add 1 to variable {stones}') > 0, rv.text);
  const rgood = await B.review('mod "A"\non join:\n    say "x"\n', null);
  ok(rgood.text.indexOf('모두 맞아요') > 0 && rgood.card.wrong === 0);
  eq(await B.review('코드가 없어요', null), null);
  ok(B.clean(rv.card) && B.clean(rv.card).lines.length === rv.card.lines.length && B.clean({}) === null && B.clean({ lines: [{ n: 1, text: 'x'.repeat(999) }] }).lines[0].text.length === 200);

  // 8. 라우터: BeaconScript 말이나 코드가 있으면 후보에 beacon, beaconcheck 가 들어간다(고르는 건 하이쿠)
  globalThis.TaloricBeacon = B; const R = require('../js/router.js');
  ok(R.candidates('Beaconscript로 총 모드 하나 짜줘', null).indexOf('beacon') >= 0 && R.candidates('Beaconscript로 총 모드 하나 짜줘', null).indexOf('beaconcheck') >= 0);
  eq(R.candidates('오늘 점심 뭐 먹지', null).join(), '');
  ok(R.candidates('방금 코드 맞는지 확인해 줘', { messages: [{ role: 'bot', text: '```bs\nmod "A"\non join:\n    say "x"\n```' }, { role: 'user', text: '방금 코드 맞는지 확인해 줘' }] }).indexOf('beaconcheck') >= 0);
  eq(R.candidates('고마워', { messages: [{ role: 'bot', text: '```bs\nmod "A"\non join:\n    say "x"\n```' }] }).join(), 'smalltalk');   // 짧은 인사는 smalltalk 후보뿐(beacon 후보는 없다)
  ok(/beacon/.test(R.prompt('x', ['beacon', 'beaconcheck'], '')) && R.pick('{"route":"beaconcheck"}', ['beacon', 'beaconcheck']) === 'beaconcheck');
  ok(R.note().indexOf('BeaconScript') > 0);

  // 9. 비슷한 예제(data/beacon-examples.json): 모두 검사기를 통과하고, 부탁과 비슷한 것을 찾아 prompt 에 넣는다(참고만)
  const EXR = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/beacon-examples.json'), 'utf8'));
  ok(EXR.length > 400 && EXR.every((r) => r.length === 3 && !B.check(r[2]).bad.length), '예제는 모두 검사 통과');
  const px = B.pickExamples('BeaconScript로 시간이 지나면 배고파지는 시스템 만들어줘', EXR, 3);
  ok(px.length >= 1 && px.length <= 3 && px[0][1].indexOf('배고픔') >= 0, '배고픔 예제를 먼저');
  eq(B.pickExamples('오늘 점심 뭐 먹지', EXR, 3).length, 0);
  eq(B.pickExamples('x', [], 3).length, 0);
  const gp = B.genPrompt('배고픔 모드', '서고 글'.repeat(3000), px);
  ok(gp.indexOf('[비슷한 예제') > 0 && gp.indexOf('```bs') > 0 && gp.length < 30000 && gp.indexOf('[서고에서 찾은 자료]') > gp.indexOf('[비슷한 예제'), '예제가 서고 자료보다 앞');
  ok(B.genPrompt('x', '', []).indexOf('[비슷한 예제') < 0);
  let seenP = '', ge = await B.generate('시간이 지나면 배고파지는 시스템', '', { examples: async () => px, ask: async (p) => { seenP = seenP || p; return '소개\n```bs\nmod "G"\non join:\n    say "a"\n```'; } });
  ok(ge && seenP.indexOf('[비슷한 예제') > 0, '만들 때 예제가 prompt 에 들어감');
  let ge2 = await B.generate('x', '', { examples: async () => { throw new Error('net'); }, ask: async () => '소개\n```bs\nmod "G"\non join:\n    say "a"\n```' });
  ok(ge2 && ge2.v.final.indexOf('say') > 0, '예제를 못 받아도 만든다');
  eq((await B.loadExamples(async () => { throw new Error('off'); })).length, 0);

  console.log('beacon: ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
