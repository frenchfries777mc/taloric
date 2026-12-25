# 채점: 답에서 뽑은 파이썬 코드를 숨긴 시험 입력(spec.py 의 기준 풀이와 비교)으로 돌린다. 입력은 JSON [{key, qid, code}], 출력은 key 별 통과 여부.
import sys, re, json, pickle, subprocess, copy, os, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from spec import Q
def extract(code):
    L = code.split('\n'); i = 0
    while i < len(L) and not re.match(r'(def |class |import |from |@)', L[i]): i += 1
    out = []; seen = False
    for l in L[i:]:
        if re.match(r'(def |class |@)', l): seen = True
        elif seen and l.strip() and not l.startswith((' ', '\t')) and not re.match(r'(import |from )', l): break
        out.append(l)
    return '\n'.join(out)
CHILD = r'''
import sys, pickle, json, signal, copy, math
def norm(x):
    if isinstance(x, (list, tuple)): return [norm(i) for i in x]
    if isinstance(x, float): return round(x, 9)
    return x
src, fn, cases, exp, mode = pickle.load(open(sys.argv[1], 'rb'))
signal.signal(signal.SIGALRM, lambda *a: (_ for _ in ()).throw(TimeoutError()))
res = {'ok': 0, 'n': len(cases), 'err': None}
try:
    ns = {}
    exec(src, ns)
    f = ns[fn]
    if mode == 'queue':
        import random
        r = random.Random(3)
        for t in range(30):
            q = f(); model = []; ok = True
            for _ in range(60):
                op = r.choice(['push', 'push', 'pop', 'peek', 'empty'])
                if op == 'push': v = r.randint(0, 9); q.push(v); model.append(v)
                elif op == 'pop':
                    if model:
                        if q.pop() != model.pop(0): ok = False; break
                elif op == 'peek':
                    if model and q.peek() != model[0]: ok = False; break
                else:
                    if bool(q.empty()) != (not model): ok = False; break
            res['ok'] += ok
        # 시간: 푸시 2만 번 뒤 pop 2만 번이 빨라야 한다
        signal.alarm(5)
        import time
        t0 = time.time(); q = f()
        for i in range(20000): q.push(i)
        for i in range(20000): q.pop()
        signal.alarm(0)
        res['n'] = 30
    else:
        for c, e in zip(cases, exp):
            signal.alarm(5)
            try:
                got = f(*copy.deepcopy(c))
                if mode == 'sortgroups': got = sorted(sorted(g) for g in got)
                if norm(got) == norm(e): res['ok'] += 1
            except TimeoutError:
                res['err'] = 'timeout'
            except Exception as ex:
                res['err'] = type(ex).__name__ + ': ' + str(ex)[:60]
            signal.alarm(0)
except Exception as ex:
    res['err'] = 'load ' + type(ex).__name__ + ': ' + str(ex)[:80]
print(json.dumps(res))
'''
CHILD_PATH = os.path.join(tempfile.gettempdir(), 'cb_child.py')
open(CHILD_PATH, 'w').write(CHILD)
def grade(qid, code):
    it = next(q for q in Q if q['id'] == qid)
    src = extract(code)
    if qid == 'Q25':
        data = (src, it['fn'], [], [], 'queue')
    else:
        cases = [copy.deepcopy(c) for c in it['cases']]
        exp = [it['ref'](*copy.deepcopy(c)) for c in cases]
        data = (src, it['fn'], cases, exp, 'sortgroups' if qid == 'Q07' else 'plain')
    fd, p = tempfile.mkstemp(suffix='.pkl'); os.close(fd); pickle.dump(data, open(p, 'wb'))
    try:
        r = subprocess.run(['python3', '-I', CHILD_PATH, p], capture_output=True, text=True, timeout=60)
        out = json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else {'ok': 0, 'n': 1, 'err': 'crash ' + r.stderr[-80:]}
    except Exception as e:
        out = {'ok': 0, 'n': 1, 'err': 'harness ' + str(e)[:60]}
    os.remove(p)
    out['pass'] = bool(out['ok'] == out['n'] and out['n'] > 0 and not out['err'])
    return out
if __name__ == '__main__':
    items = json.load(open(sys.argv[1], encoding='utf-8'))
    res = {x['key']: grade(x['qid'], x['code']) for x in items}
    json.dump(res, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
