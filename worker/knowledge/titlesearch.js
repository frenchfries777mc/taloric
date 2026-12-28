// 서고 제목 검색(AI 없이): Workers AI 하루 한도(뉴런)가 차서 질문을 숫자로 못 바꿀 때 /search 가 쓰는 비상 길.
// 질문 낱말이 제목에 든 글을 찾아 첫 문단을 붙여 돌려준다. 점수는 없고(모양만 같음), 정확도는 임베딩 검색보다 낮다.
const OWN = 'game,gamesrc,wiki,site,help,facts,code,wikimedia';
const RANK = { game: 0, gamesrc: 1, wiki: 2, site: 3, help: 4, facts: 5, code: 6, wikimedia: 7 };
export const titleWords = (q) => [...new Set(String(q || '').normalize('NFC').split(/[^\p{L}\p{N}]+/u).map((w) => (w.length > 2 ? w.replace(/(?:은|는|이|가|을|를|의|에|도|만|랑|과|와)$/, '') : w)).filter((w) => w.length >= 2 && !/[요다까줘야어해죠]$/.test(w)))].slice(0, 4);
export async function titleSearch(env, q, rest, k) {
  const words = titleWords(q);
  if (!words.length) return [];
  const or = words.map((w) => 'title.ilike.*' + encodeURIComponent(w.replace(/[*%,()]/g, '')) + '*').join(',');
  const sel = 'kb_docs?select=id,category,title,url,lang,license&visibility=eq.public&category=in.(' + OWN + ')';
  const pat = (w) => 'title.ilike.*' + encodeURIComponent(w.replace(/[*%,()]/g, '')) + '*';
  // 낱말이 둘 이상이면 모두 제목에 든 글을 따로 먼저 찾는다(「세움아레나」가 든 제목이 백 개가 넘어 한 번에 60개만 받으면 정작 「세움아레나 마술사」 글이 잘린다).
  const [all, some] = await Promise.all([words.length > 1 ? rest(env, sel + '&and=(' + words.map(pat).join(',') + ')&limit=20').catch(() => []) : Promise.resolve([]), rest(env, sel + '&or=(' + or + ')&limit=60')]);
  const seen = new Set(), docs = [];
  for (const d of [].concat(all || [], some || [])) if (d && !seen.has(d.id)) { seen.add(d.id); docs.push(d); }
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

// 제목이 같은 글의 조각을 차례로 이어 붙여 한 덩어리로 돌려준다. 조각 하나(예: 「일반 공격」)만 받으면 작은 모델이 나머지를 지어낸다.
// 캐릭터 글(능력치 표가 있는 글)은 표를 문장으로 풀어 준다: 표를 받으면 작은 모델이 칸을 잘못 읽는다(사거리를 이동 속도로). AI 없이 틀로만 만들어 서고 글이 바뀌어도 늘 맞는다.
const strip = (t) => String(t || '').replace(/<img[^>]*>/g, '').replace(/<br>\s*<sub>.*?<\/sub>/g, '').replace(/<[^>]+>/g, '').replace(/\*/g, '').trim();
const rows = (t) => String(t || '').split('\n').filter((l) => /^\s*\|/.test(l) && !/^\s*\|[-\s|]+\|\s*$/.test(l)).slice(1).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => strip(c)));
const bullets = (t) => strip(t).split('\n').map((l) => l.replace(/^-\s*/, '').trim()).filter(Boolean);
// 어떤 표든 한 줄이 한 문장이 되게 풀어 준다(「슬라임: 체력 10, 공격 피해 2.」). 칸 이름이 값 옆에 붙어서 작은 모델이 열을 잘못 읽지 않는다.
export function tableProse(text) {
  const L = String(text || '').split('\n'), out = []; let i = 0;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => strip(c).replace(/`/g, '').trim());
  while (i < L.length) {
    if (/^\s*\|/.test(L[i]) && i + 1 < L.length && /^\s*\|[-\s:|]+\|\s*$/.test(L[i + 1])) {
      const h = cells(L[i]); i += 2;
      while (i < L.length && /^\s*\|/.test(L[i])) {
        const r = cells(L[i++]); const parts = [];
        for (let k = 1; k < r.length; k++) if (r[k] && r[k] !== '-') parts.push(h.length > 2 || !h[k] ? (h[k] ? h[k] + ' ' : '') + r[k] : r[k]);
        out.push((r[0] || '') + (parts.length ? ': ' + parts.join(', ') : '') + '.');
      }
    } else out.push(L[i++]);
  }
  return out.join('\n');
}
export function proseDoc(name, cs) {
  const stat = rows((cs[0] || {}).text)[0];
  if (!stat || stat.length < 6) return '';
  const nm = String(name || '').replace(/^.*자료:\s*/, '');
  const out = [nm + ' 캐릭터 설명이에요. 무기는 ' + stat[0] + '(' + stat[1] + ')이고, 체력은 ' + stat[2] + ', 공격은 ' + stat[3] + ', 사거리는 ' + stat[4] + ', 이동 속도는 ' + stat[5] + '예요.'];
  const skills = [];
  for (const c of cs.slice(1)) {
    const h = String(c.heading || '');
    if (/^패시브/.test(h)) out.push('패시브는 「' + h.replace(/^패시브\s*·\s*/, '') + '」: ' + bullets(c.text).join(', ') + '.');
    else if (/^일반 공격/.test(h)) out.push('일반 공격은 각성하면 ' + bullets(c.text).join(', ') + '.');
    else if (/^스킬/.test(h)) { for (const r of rows(c.text)) if (r.length >= 3) skills.push({ n: r[0].replace(/\s*(공격|이동|강화|방어|보조)$/, ''), e: r[1].replace(/\s*쓰기 좋은 때:.*$/, ''), cd: r[2].replace(/\s*\/\s*(.*)$/, '(2번 칸은 $1)') }); }
    else if (/^궁극기/.test(h)) out.push('궁극기는 「' + h.replace(/^궁극기\s*·\s*/, '') + '」: ' + bullets(c.text).join(', ') + '.');
    else if (/^각성/.test(h)) out.push('각성: ' + bullets(c.text).join(', ') + '.');
  }
  if (skills.length) out.splice(2, 0, '스킬은 ' + skills.length + '개예요. ' + skills.map((k) => '「' + k.n + '」 ' + k.e + ', 쿨타임 ' + k.cd).join('. ') + '.');
  return out.join('\n');
}
export async function wholeDoc(env, rest, title, max) {
  const ds = await rest(env, 'kb_docs?select=id&visibility=eq.public&title=eq.' + encodeURIComponent(String(title || '')) + '&limit=1');
  if (!ds || !ds[0]) return '';
  const cs = await rest(env, 'kb_chunks?select=heading,text,idx&doc_id=eq.' + encodeURIComponent(ds[0].id) + '&order=idx&limit=14');
  const pr = proseDoc(title, cs || []);
  if (pr) return pr.slice(0, max || 1100);
  const clean = (t) => strip(tableProse(t)).trim();
  let last = ''; const out = [];
  for (const c of cs || []) { const h = c.heading && c.heading !== last ? '[' + c.heading + '] ' : ''; last = c.heading || last; const t = clean(c.text); if (t) out.push(h + t); }
  return out.join('\n').slice(0, max || 1100);
}

// 질문의 이름 낱말(둘 이상)이 모두 제목에 든 글 하나(예: 「세움아레나 마술사」 → 「세움아레나(SeumArena) 자료: 마술사」). 임베딩 검색이 그 글을 놓칠 때 맨 앞에 끼운다.
export function exactTitle(q, found) {
  const ws = titleWords(q);
  if (ws.length < 2) return null;
  return (found || []).find((d) => ws.every((w) => String(d.title || '').includes(w))) || null;
}
