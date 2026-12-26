// 서고 제목 검색(AI 없이): Workers AI 하루 한도(뉴런)가 차서 질문을 숫자로 못 바꿀 때 /search 가 쓰는 비상 길.
// 질문 낱말이 제목에 든 글을 찾아 첫 문단을 붙여 돌려준다. 점수는 없고(모양만 같음), 정확도는 임베딩 검색보다 낮다.
const OWN = 'game,gamesrc,wiki,site,help,facts,code,wikimedia';
const RANK = { game: 0, gamesrc: 1, wiki: 2, site: 3, help: 4, facts: 5, code: 6, wikimedia: 7 };
export const titleWords = (q) => [...new Set(String(q || '').normalize('NFC').split(/[^\p{L}\p{N}]+/u).map((w) => (w.length > 2 ? w.replace(/(?:은|는|이|가|을|를|의|에|도|만|랑|과|와)$/, '') : w)).filter((w) => w.length >= 2 && !/[요다까줘야어해죠]$/.test(w)))].slice(0, 4);
export async function titleSearch(env, q, rest, k) {
  const words = titleWords(q);
  if (!words.length) return [];
  const or = words.map((w) => 'title.ilike.*' + encodeURIComponent(w.replace(/[*%,()]/g, '')) + '*').join(',');
  const docs = await rest(env, 'kb_docs?select=id,category,title,url,lang,license&visibility=eq.public&category=in.(' + OWN + ')&or=(' + or + ')&limit=60');
  const hits = (t) => words.filter((w) => String(t).includes(w)).length;
  const top = (docs || []).map((d) => ({ d, h: hits(d.title) })).sort((a, b) => b.h - a.h || (RANK[a.d.category] ?? 9) - (RANK[b.d.category] ?? 9) || String(a.d.title).length - String(b.d.title).length).slice(0, Math.min(k || 3, 5));
  const out = [];
  for (const { d } of top) {
    const cs = await rest(env, 'kb_chunks?select=heading,text,idx&doc_id=eq.' + encodeURIComponent(d.id) + '&order=idx&limit=3');
    const text = (cs || []).map((c) => c.text).join('\n').slice(0, 700);
    if (!text) continue;
    out.push({ id: d.id, title: String(d.title || ''), url: String(d.url || ''), category: String(d.category || ''), lang: String(d.lang || ''), heading: String((cs[0] && cs[0].heading) || ''), license: String(d.license || '').slice(0, 40), text, score: 0.8 });
  }
  return out;
}
