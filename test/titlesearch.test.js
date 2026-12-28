'use strict';
const assert = require('assert');
(async () => {
  const T = await import('../worker/knowledge/titlesearch.js');
  assert.deepStrictEqual(T.titleWords('세움아레나 마술사는 뭐야'), ['세움아레나', '마술사']);
  const calls = [];
  const rest = async (env, path) => {
    calls.push(path);
    if (path.startsWith('kb_docs')) return [{ id: 'a', category: 'gamesrc', title: '세움아레나(SeumArena) 자료: 게임의 모든 요소', url: 'u1' }, { id: 'b', category: 'gamesrc', title: '세움아레나(SeumArena) 자료: 마술사', url: 'u2' }];
    return [{ heading: '', text: path.includes('doc_id=eq.b') ? '마술 카드 체력 4,013' : '캐릭터 목록', idx: 0 }];
  };
  const r = await T.titleSearch({}, '세움아레나 마술사', rest, 3);
  assert.ok(r[0].title.endsWith('마술사') && r[0].text.includes('4,013') && r.length === 2, '제목에 낱말이 더 많이 든 글이 먼저');
  assert.ok(calls.some((c) => /or=\(title\.ilike/.test(c)) && calls.some((c) => /and=\(title\.ilike/.test(c)) && calls[0].includes('visibility=eq.public'), '공개 글만, 낱말이 다 든 글을 따로 먼저 찾고 하나라도 든 글도 찾는다');
  assert.deepStrictEqual(await T.titleSearch({}, '뭐야', rest, 3), [], '낱말이 없으면 빈 결과');
  const pd = T.proseDoc('세움아레나(SeumArena) 자료: 마술사', [{ heading: '', text: '| 무기 | 타입 | 체력 | 공격 | 사거리 | 이동 속도 |\n|---|---|---|---|---|---|\n| 마술 카드 | 원거리 | 4,013 | 111.2 | 7.7타일 | 보통의 90% |' }, { heading: '스킬', text: '| 스킬 | 효과 | 쿨타임 | 각성하면 |\n|---|---|---|---|\n| 비둘기 변신<br><sub>이동</sub> | 비둘기로 변해 날아감 | 5.5초 / 11초 | x |' }, { heading: '궁극기 · 도끼 돌진', text: '돌진\n\n- 쿨타임 45초' }]);
  assert.ok(pd.includes('사거리는 7.7타일') && pd.includes('이동 속도는 보통의 90%') && pd.includes('「비둘기 변신」') && pd.includes('쿨타임 45초') && !pd.includes('|'), '캐릭터 표는 문장으로 풀린다(칸이 안 섞임)');
  assert.strictEqual(T.proseDoc('x', [{ heading: '', text: '표 없는 글' }]), '', '능력치 표가 없는 글은 풀지 않음');
  const tp = T.tableProse('앞 글\n| 이름 | 체력 | 피해 |\n|---|---|---|\n| 슬라임 | 10 | 2 |\n| 늑대 | 20 | - |\n\n| 항목 | 값 |\n|---|---|\n| 최대 체력 | 16 |');
  assert.ok(tp.includes('슬라임: 체력 10, 피해 2.') && tp.includes('늑대: 체력 20.') && tp.includes('최대 체력: 16.') && tp.startsWith('앞 글') && !tp.includes('|'), '아무 표나 한 줄 한 문장으로');
  assert.strictEqual((T.exactTitle('세움아레나 마술사', [{ title: '세움아레나(SeumArena) 자료: 바이킹' }, { title: '세움아레나(SeumArena) 자료: 마술사' }]) || {}).title, '세움아레나(SeumArena) 자료: 마술사', '이름 낱말이 제목에 다 든 글');
  assert.strictEqual(T.exactTitle('마술사', [{ title: '세움아레나 자료: 마술사' }]), null, '낱말 하나뿐이면 끼우지 않음');
  console.log('titlesearch ok: 9');
})().catch((e) => { console.error(e); process.exit(1); });
