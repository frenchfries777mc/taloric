# fixloop.js 결과(fixloop-results.json)와 채점(graded.json)을 합쳐 전/후 정답률과 시간을 낸다.
import json, sys, statistics as st
res = json.load(open('fixloop-results.json', encoding='utf-8')); g = json.load(open('graded.json', encoding='utf-8'))
def tier(q): return 'T1 흔한' if q <= 10 else 'T2 변형' if q <= 20 else 'T3 꼬임'
rows = {}
for x in res:
    q = int(x['id'][1:]); b = g[f"{x['id']}|{x['k']}|before"]['pass']; a = g[f"{x['id']}|{x['k']}|after"]['pass']
    for t in (tier(q), '전체'):
        r = rows.setdefault(t, [0, 0, 0, 0, 0]); r[0] += 1; r[1] += b; r[2] += a; r[3] += (not b and a); r[4] += (b and not a)
print('구간 | 답 수 | 전 | 후 | 틀림→맞음 | 맞음→틀림')
for t in ['T1 흔한', 'T2 변형', 'T3 꼬임', '전체']:
    n, b, a, up, dn = rows[t]; print(f'{t} | {n} | {b} ({100*b/n:.0f}%) | {a} ({100*a/n:.0f}%) | +{up} | -{dn}')
by = {}
for x in res: by.setdefault(x['status'], []).append(x)
for k, v in sorted(by.items()): print(k, len(v), '개', '평균 고친 횟수', round(sum(i['fixes'] for i in v) / len(v), 2), '평균 시간 ms', round(sum(i['ms'] for i in v) / len(v)))
ms = sorted(x['ms'] for x in res if x['status'] != 'skip')
if ms: print('고치기 시간(코드 있는 답) 중앙값 ms', ms[len(ms) // 2], '90% ms', ms[int(len(ms) * .9) - 1], '최대', ms[-1])
for x in res:
    b = g[f"{x['id']}|{x['k']}|before"]['pass']; a = g[f"{x['id']}|{x['k']}|after"]['pass']
    if b != a: print('변화', x['id'], x['k'], x['status'], 'fixes', x['fixes'], 'tested', x['tested'], '맞음→틀림' if b else '틀림→맞음')

print('--- 안 고쳐진 것(전→후, 이벤트) ---')
for x in res:
    if x['status'] == 'unfixed':
        b = g[f"{x['id']}|{x['k']}|before"]['pass']
        print(x['id'], x['k'], '전' + ('O' if b else 'x'), ' / '.join(x.get('ev') or [])[:520])
print('--- 건너뜀 ---', [x['id'] + '.' + str(x['k']) for x in res if x['status'] == 'skip'])
print('--- 건너뜀 까닭 --- 답 없음(모델 호출 실패):', sum(1 for x in res if x['status'] == 'skip' and not (x['before'] or '').strip()), ' 코드 블록 없음/못 돌림:', sum(1 for x in res if x['status'] == 'skip' and (x['before'] or '').strip()))
