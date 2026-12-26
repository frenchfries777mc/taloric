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
  assert.ok(/or=\(title\.ilike/.test(calls[0]) && calls[0].includes('visibility=eq.public'), '공개 글만, 제목 검색');
  assert.deepStrictEqual(await T.titleSearch({}, '뭐야', rest, 3), [], '낱말이 없으면 빈 결과');
  console.log('titlesearch ok: 4');
})().catch((e) => { console.error(e); process.exit(1); });
