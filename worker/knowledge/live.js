// 실시간 패치노트: 질문하는 순간 frenchfries777.com 의 패치노트 파일을 바로 읽어서 검색 결과 맨 앞에 붙인다.
// 저장해 둔 자료가 아니라 사이트의 최신 파일이라, 사장님이 패치노트를 올리면 1분 안에 답에 반영된다(짧은 캐시 60초).
// 읽는 곳은 아래 주소 목록(이 사이트의 패치노트 파일)뿐이다. 늦거나 틀리면 아무것도 붙이지 않고 평소 검색만 쓴다.
const B = 'https://frenchfries777.com/games/';
const GAMES = [
  { id: 'hub', name: '허브', re: /허브|\bhub\b|사이트|프렌치프라이|frenchfries/i, file: B + 'patchnotes.json' },
  { id: 'stickseum', name: 'Stickseum', re: /stick\s?seum|스틱\s?(?:세|시)움/i, file: B + 'stickseum/patchnotes.json' },
  { id: 'crownenvoy', name: 'Crown Envoy', re: /crown\s?envoy|크라운\s?엔보이/i, file: B + 'crownenvoy/patchnotes.json' },
  { id: 'beaconfall', name: 'Beaconfall', re: /beacon\s?fall|비콘\s?폴/i, file: B + 'beaconfall/patchnotes.json' },
  { id: 'isleport', name: 'Isleport', re: /isle\s?port|아일\s?포트/i, file: B + 'isleport/patchnotes.json' },
  { id: 'vowkeep', name: 'Vowkeep', re: /vow\s?keep|보우\s?킵/i, file: B + 'vowkeep/patchnotes.json' },
  { id: 'gatecrash', name: 'Gatecrash', re: /gate\s?crash|게이트\s?크래시/i, file: B + 'gatecrash/play/patchnotes.json' },
  { id: 'tumblecrown', name: 'Tumblecrown', re: /tumble\s?crown|텀블\s?크라운/i, file: B + 'prototypes/tumblecrown/patchnotes.json' }
];
const NOTE_WORDS = /패치\s?노트|패치|업데이트|변경\s?(?:사항|점|내역)|바뀐|바뀌|추가된|새로\s?(?:나온|생긴)|너프|버프|밸런스|patch\s?notes?|changelog|what'?s new|\bupdates?\b|nerf|buff/i;
const STOP = /패치\s?노트|패치|업데이트|너프|버프|밸런스|nerf|buff|changelog|patch|updates?|변경\s?(?:사항|점|내역)|바뀐|바뀌|추가된|최근|지금|요즘|뭐|무엇|알려|줘|좀|어떻게|있어|있나|인가요|이야|야|\?/g;
const MAX_NOTES = 4, MAX_EXTRA = 3, TEXT_MAX = 1400, FETCH_MS = 2500, CACHE_S = 60;

export const liveIntent = (q) => NOTE_WORDS.test(String(q || ''));

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// 파일 → 정리된 패치노트 목록(날짜 내림차순). 모양이 틀리면 빈 목록.
export function parseNotes(j) {
  const list = j && Array.isArray(j.notes) ? j.notes : Array.isArray(j) ? j : [];
  return list.slice(0, 400).filter((n) => n && typeof n === 'object').map((n, i) => ({
    i, date: clean(n.date, 20), build: clean(n.build, 30), title: clean(n.title, 120),
    items: (Array.isArray(n.items) ? n.items : []).slice(0, 40).map((x) => clean(x, 240)).filter(Boolean)
  })).filter((n) => n.title || n.items.length).sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0) || a.i - b.i);
}

// 질문에서 패치노트 안을 더 찾을 낱말(너프할 스킬 이름 등)
export function keywords(q, games) {
  let s = String(q || '').toLowerCase();
  games.forEach((g) => { s = s.replace(g.re, ' '); });
  return Array.from(new Set(s.replace(STOP, ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2))).slice(0, 6);
}

export function pickNotes(notes, kw) {
  const head = notes.slice(0, MAX_NOTES);
  const have = new Set(head.map((n) => n.i));
  const extra = kw.length ? notes.slice(MAX_NOTES).filter((n) => kw.some((w) => (n.title + ' ' + n.items.join(' ')).toLowerCase().includes(w))).slice(0, MAX_EXTRA) : [];
  return head.concat(extra.filter((n) => !have.has(n.i)));
}

const fmt = (n) => '[' + (n.date || '날짜 없음') + (n.build ? ' ' + n.build : '') + '] ' + n.title + (n.items.length ? ': ' + n.items.map((x) => '- ' + x).join(' ') : '');

async function readNotes(g, fetchFn) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), FETCH_MS);
  try {
    const r = await fetchFn(g.file, { signal: ctl.signal, cf: { cacheTtl: CACHE_S, cacheEverything: true } });
    if (!r.ok) return [];
    return parseNotes(await r.json());
  } catch (e) { return []; } finally { clearTimeout(t); }
}

// 검색 결과 맨 앞에 붙일 항목들. 패치노트를 묻는 질문이 아니거나 읽지 못하면 빈 배열.
export async function liveNotes(env, q, fetchFn) {
  if (env && env.LIVE_MODE === 'off') return [];
  if (!liveIntent(q)) return [];
  const f = fetchFn || fetch;
  const named = GAMES.filter((g) => g.re.test(q) && g.id !== 'hub');
  const hubNamed = GAMES[0].re.test(q) && !named.length;
  const targets = named.length ? named : hubNamed ? [GAMES[0]] : GAMES;   // 게임 이름이 없으면 전부에서 최근 것
  const kw = keywords(q, GAMES);
  const read = await Promise.all(targets.slice(0, 8).map(async (g) => ({ g, notes: await readNotes(g, f) })));
  const out = [];
  if (named.length || hubNamed) {
    read.forEach(({ g, notes }) => {
      const use = pickNotes(notes, kw);
      if (!use.length) return;
      out.push(item(g, use.map(fmt).join('\n')));
    });
    return out.slice(0, 3);
  }
  // 게임을 안 밝힌 질문: 모든 게임의 가장 최근 것을 날짜순으로 모아 한 항목에
  const all = [];
  read.forEach(({ g, notes }) => notes.slice(0, 2).forEach((n) => all.push({ g, n })));
  all.sort((a, b) => (b.n.date > a.n.date ? 1 : b.n.date < a.n.date ? -1 : 0));
  if (!all.length) return [];
  return [item({ id: 'all', name: '전체' }, all.slice(0, 6).map(({ g, n }) => g.name + ' ' + fmt(n)).join('\n'))];
}

function item(g, text) {
  return { id: 'live/patchnotes/' + g.id, title: g.name + ' 패치노트 (방금 읽은 최신 내용)', url: 'https://frenchfries777.com/patchnotes/#' + (g.id === 'all' ? '' : g.id), category: 'live', lang: 'ko', heading: '', license: '', text: text.slice(0, TEXT_MAX), score: 1 };
}
