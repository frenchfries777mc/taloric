// 채팅 말투(인격) 블록. 화면(js/persona.js)이 보낸 id 로 Worker 가 자기 사본(persona-data.js)에서 글을 만든다. 화면이 보낸 글은 쓰지 않는다.
// 블록 만드는 규칙은 js/persona.js 의 block() 과 같아야 한다(test/persona.test.js 가 비교). 기본(lunes)은 ''(아무것도 붙이지 않는다).
import { PERSONA_DATA } from './persona-data.js';
const LIST = [
  { id: 'lunes', name: '기본', day: 'Lunes' }, { id: 'martes', name: '농담친구', day: 'Martes' }, { id: 'miercoles', name: '시인', day: 'Miercoles' },
  { id: 'jueves', name: '게임 NPC', day: 'Jueves' }, { id: 'viernes', name: '친구', day: 'Viernes' }, { id: 'sabado', name: 'E', day: 'Sabado' },
  { id: 'domingo', name: '싸가지 없는 놈', day: 'Domingo' }
];
const TAIL = '지킬 것: 사실, 숫자, 계산, 도구 결과, 출처는 말투와 상관없이 [자료]와 똑같이 쓰고 바꾸지 마. 말투 때문에 답이 길어지지 않게 해. [자료]는 질문이 직접 묻는 내용에만 쓰고, 질문과 상관없는 자료는 끼워 넣거나 소개하듯 늘어놓지 마. 자료를 쓸 때도 이 말투를 끝까지 지키고, 밋밋한 설명체로 돌아가지 마.';
const langOf = (q) => { q = String(q || ''); if (/[\u1100-\u11FF\u3131-\u318E\uAC00-\uD7A3]/.test(q)) return 'ko'; if (/[\u3040-\u30FF]/.test(q)) return 'ja'; return /[A-Za-z]/.test(q) ? 'en' : 'ko'; };
const wordsOf = (w, q) => { if (Array.isArray(w)) return w; if (!w || typeof w !== 'object') return []; const l = langOf(q); return Array.isArray(w[l]) && w[l].length ? w[l] : (Array.isArray(w.ko) ? w.ko : []); };
const find = (list, id) => list.find((x) => x && x.id === id) || null;
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, n) : '');
const hash = (s) => { let h = 0; s = String(s || ''); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
export const personaId = (v) => (typeof v === 'string' && LIST.some((p) => p.id === v) ? v : 'lunes');
export function personaBlock(id, q, d = PERSONA_DATA) {
  if (id === 'lunes') return '';
  const meta = find(LIST, id), p = d && Array.isArray(d.personas) ? find(d.personas, id) : null;
  if (!meta || !p) return '';
  const rule = str(p.rule, 1000);
  let shots = (Array.isArray(p.shots) ? p.shots : []).map((s) => ({ q: str(s && s.q, 120), a: str(s && s.a, 400) })).filter((s) => s.q && s.a);
  if (shots.length > 4) { const at = hash(q) % shots.length; shots = [0, 1, 2].map((k) => shots[(at + k) % shots.length]); }
  let words = wordsOf(p.words, q).map((w) => str(w, 40)).filter(Boolean).slice(0, 200);
  if (words.length > 12) { const wa = hash(q) % words.length; words = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => words[(wa + k) % words.length]); }
  const mean = p.meanings && typeof p.meanings === 'object' ? p.meanings : {};   // 단어마다 사장님이 쓴 뜻(있으면 단어 뒤에 괄호로 붙인다)
  words = words.map((w) => { const m = str(mean[w], 70).replace(/,/g, ' '); return m ? w + '(' + m + ')' : w; });
  let out = '[말투: ' + meta.name + ' (' + meta.day + ')] 기본 해요체 대신 이 말투로 답해.\n' + (rule ? rule + '\n' : '');
  if (shots.length) out += '말투 예시(말투만 따라 하고 내용은 따라 하지 마):\n' + shots.map((s) => '질문: ' + s.q + '\n답: ' + s.a).join('\n') + '\n';
  if (words.length) out += '자주 쓰는 말(이 중 지금 말에 딱 맞는 것만 한두 개 섞어 써. 안 맞으면 하나도 안 써도 돼. 억지로 끼워 넣지 마): ' + words.join(', ') + '\n';
  return out + TAIL;
}
