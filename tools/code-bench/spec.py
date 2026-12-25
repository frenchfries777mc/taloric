# 질문 30개: id, 단계(T1 흔한/T2 변형/T3 꼬임), 질문, 함수 이름, 기준 풀이, 시험 입력 만들기
import random, itertools
from collections import deque, Counter
R = random.Random(7)

def ref_two_sum(nums, target):
    seen = {}
    for j, x in enumerate(nums):
        if target - x in seen: return [seen[target - x], j]
        seen[x] = j
def ref_valid(s):
    st = []; p = {')': '(', ']': '[', '}': '{'}
    for c in s:
        if c in '([{': st.append(c)
        elif not st or st.pop() != p[c]: return False
    return not st
def ref_pal(s):
    t = [c.lower() for c in s if c.isalnum()]; return t == t[::-1]
def ref_dedupe(l):
    seen = set(); o = []
    for x in l:
        if x not in seen: seen.add(x); o.append(x)
    return o
def ref_fib(n):
    a, b = 0, 1
    for _ in range(n): a, b = b, a + b
    return a
def ref_bs(a, t):
    lo, hi = 0, len(a) - 1
    while lo <= hi:
        m = (lo + hi) // 2
        if a[m] == t: return m
        if a[m] < t: lo = m + 1
        else: hi = m - 1
    return -1
def ref_anagram(words):
    d = {}
    for w in words: d.setdefault(''.join(sorted(w)), []).append(w)
    return sorted(sorted(g) for g in d.values())
def ref_topk(text, k):
    c = Counter(text.lower().split()); return [w for w, _ in sorted(c.items(), key=lambda x: (-x[1], x[0]))[:k]]
def ref_roman(s):
    v = dict(I=1, V=5, X=10, L=50, C=100, D=500, M=1000); t = 0
    for i, c in enumerate(s):
        t += -v[c] if i + 1 < len(s) and v[c] < v[s[i + 1]] else v[c]
    return t
def ref_revw(s): return ' '.join(s.split()[::-1])
def ref_lb(a, x):
    lo, hi = 0, len(a)
    while lo < hi:
        m = (lo + hi) // 2
        if a[m] < x: lo = m + 1
        else: hi = m
    return lo
def ref_depth(s):
    d = m = 0
    for c in s:
        if c == '(': d += 1; m = max(m, d)
        elif c == ')':
            d -= 1
            if d < 0: return -1
        else: return -1
    return m if d == 0 else -1
def ref_merge(iv):
    iv = sorted(map(list, iv)); o = []
    for a, b in iv:
        if o and a <= o[-1][1]: o[-1][1] = max(o[-1][1], b)
        else: o.append([a, b])
    return o
def ref_uniq(s):
    last = {}; st = b = 0
    for i, c in enumerate(s):
        if c in last and last[c] >= st: st = last[c] + 1
        last[c] = i; b = max(b, i - st + 1)
    return b
def ref_sp(g):
    n, m = len(g), len(g[0])
    if g[0][0] or g[n - 1][m - 1]: return -1
    q = deque([(0, 0, 0)]); seen = {(0, 0)}
    while q:
        r, c, d = q.popleft()
        if (r, c) == (n - 1, m - 1): return d
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            a, b = r + dr, c + dc
            if 0 <= a < n and 0 <= b < m and not g[a][b] and (a, b) not in seen: seen.add((a, b)); q.append((a, b, d + 1))
    return -1
def ref_lis(a):
    dp = [1] * len(a)
    for i in range(len(a)):
        for j in range(i):
            if a[j] < a[i]: dp[i] = max(dp[i], dp[j] + 1)
    return max(dp) if a else 0
def ref_coins(c, amt):
    INF = 10**9; dp = [0] + [INF] * amt
    for x in range(1, amt + 1):
        for k in c:
            if k <= x: dp[x] = min(dp[x], dp[x - k] + 1)
    return dp[amt] if dp[amt] < INF else -1
def ref_rot(m): return [list(r) for r in zip(*m[::-1])]
def ref_prime(n):
    c = 0; x = 1
    while c < n:
        x += 1
        if all(x % p for p in range(2, int(x**.5) + 1)): c += 1
    return x
def ref_med(a, b):
    s = sorted(a + b); n = len(s)
    return float(s[n // 2]) if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2
def ref_compress(s):
    o = []; i = 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]: j += 1
        o.append(s[i] + (str(j - i) if j - i > 1 else '')); i = j
    r = ''.join(o); return r if len(r) < len(s) else s
def _leap(y): return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
def _days(y, m, d):
    md = [31, 29 if _leap(y) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    t = sum(366 if _leap(k) else 365 for k in range(1, y))
    return t + sum(md[:m - 1]) + d
def ref_days(y1, m1, d1, y2, m2, d2): return abs(_days(y1, m1, d1) - _days(y2, m2, d2))
def ref_topo(n, edges):
    import heapq
    adj = [[] for _ in range(n)]; indeg = [0] * n
    for a, b in edges: adj[a].append(b); indeg[b] += 1
    h = [i for i in range(n) if not indeg[i]]; heapq.heapify(h); o = []
    while h:
        x = heapq.heappop(h); o.append(x)
        for y in adj[x]:
            indeg[y] -= 1
            if not indeg[y]: heapq.heappush(h, y)
    return o if len(o) == n else []
def ref_neg(a, k):
    a = sorted(a)
    for i in range(len(a)):
        if k and a[i] < 0: a[i] = -a[i]; k -= 1
    s = sum(a)
    return s - (2 * min(a) if k % 2 else 0)
def ref_flat(l, d):
    o = []
    for x in l:
        if isinstance(x, list) and d > 0: o += ref_flat(x, d - 1)
        else: o.append(x)
    return o
def ref_lp(s):
    best = s[:1]
    for i in range(len(s)):
        for a, b in ((i, i), (i, i + 1)):
            while a >= 0 and b < len(s) and s[a] == s[b]: a -= 1; b += 1
            if b - a - 1 > len(best): best = s[a + 1:b]
    return best
def ref_meet(ms):
    n = 0; end = -10**9
    for s, e in sorted(ms, key=lambda x: (x[1], x[0])):
        if s >= end: n += 1; end = e
    return n
def ref_knap(w, v, cap):
    dp = [0] * (cap + 1)
    for wi, vi in zip(w, v):
        for c in range(cap, wi - 1, -1): dp[c] = max(dp[c], dp[c - wi] + vi)
    return dp[cap]
def ref_isl(g):
    n, m = len(g), len(g[0]); seen = set(); c = 0
    for i in range(n):
        for j in range(m):
            if g[i][j] == '1' and (i, j) not in seen:
                c += 1; st = [(i, j)]; seen.add((i, j))
                while st:
                    r, cc = st.pop()
                    for dr, dc in itertools.product((-1, 0, 1), repeat=2):
                        a, b = r + dr, cc + dc
                        if 0 <= a < n and 0 <= b < m and g[a][b] == '1' and (a, b) not in seen: seen.add((a, b)); st.append((a, b))
    return c

def rl(n, lo, hi): return [R.randint(lo, hi) for _ in range(n)]
def rstr(n, al='abc'): return ''.join(R.choice(al) for _ in range(n))
def rgrid(n, m, p=.3): return [[1 if R.random() < p else 0 for _ in range(m)] for _ in range(n)]
def ts_two():
    o = []
    for _ in range(25):
        a = rl(R.randint(2, 9), -9, 9); i, j = sorted(R.sample(range(len(a)), 2))
        t = a[i] + a[j]
        # 정답이 하나뿐인 입력만
        if sum(1 for x, y in itertools.combinations(range(len(a)), 2) if a[x] + a[y] == t) == 1: o.append(((a, t),))
    return [x[0] for x in o]
def paren_strs(al, n=30):
    o = []
    for _ in range(n): o.append(''.join(R.choice(al) for _ in range(R.randint(0, 8))))
    return o + ['()', '([)]', '{[()]}', '(', ')', '']
def vp_cases():
    # 올바른 괄호열도 섞는다
    good = ['()[]{}', '{[()()]}', '(((())))', '([{}])', '((]']
    return [(s,) for s in paren_strs('()[]{}') + good]
def depth_cases():
    return [(s,) for s in paren_strs('()', 40) + ['(())', '()()', '((()))()', '(()', '())(', '(a)']]
def gen_valid_parens(n):
    s = ''; d = 0
    for _ in range(n):
        if d and R.random() < .5: s += ')'; d -= 1
        else: s += '('; d += 1
    return s + ')' * d

Q = []
def add(id, tier, q, fn, ref, cases, cmp=None):
    Q.append(dict(id=id, tier=tier, q=q, fn=fn, ref=ref, cases=cases, cmp=cmp))
P = '파이썬으로 '
add('Q01', 'T1', P + '정수 리스트 nums 와 정수 target 이 주어지면 합이 target 이 되는 두 원소의 인덱스 [i, j] (i<j)를 돌려주는 함수 two_sum(nums, target) 을 짜 줘. 답은 항상 하나뿐이야.', 'two_sum', ref_two_sum, ts_two())
add('Q02', 'T1', P + '문자열이 (), [], {} 괄호로만 이루어져 있을 때 올바른 괄호열이면 True 를 돌려주는 함수 is_valid(s) 를 짜 줘.', 'is_valid', ref_valid, vp_cases())
add('Q03', 'T1', P + '영문자와 숫자 말고는 무시하고 대소문자도 구분하지 않고 회문(팰린드롬)인지 확인하는 함수 is_palindrome(s) 를 짜 줘.', 'is_palindrome', ref_pal, [(s,) for s in ['A man, a plan, a canal: Panama', 'race a car', '', 'a', '0P', 'ab_a', "No 'x' in Nixon", 'abc', '.,']])
add('Q04', 'T1', P + '리스트에서 중복을 없애되 처음 나온 순서는 유지하는 함수 dedupe(lst) 를 짜 줘.', 'dedupe', ref_dedupe, [(rl(R.randint(0, 12), 0, 5),) for _ in range(20)])
add('Q05', 'T1', P + 'n번째 피보나치 수를 돌려주는 함수 fib(n) 을 짜 줘. fib(0)=0, fib(1)=1 이고 n 은 최대 5000 이야.', 'fib', ref_fib, [(n,) for n in [0, 1, 2, 3, 10, 30, 90, 500, 5000]])
add('Q06', 'T1', P + '오름차순 정렬된 리스트에서 값을 이진 탐색으로 찾아 인덱스를, 없으면 -1 을 돌려주는 함수 binary_search(arr, target) 을 짜 줘. 중복 값은 없어.', 'binary_search', ref_bs, [(sorted(set(rl(R.randint(0, 12), 0, 30))), R.randint(-2, 32)) for _ in range(30)])
add('Q07', 'T1', P + '단어 리스트를 애너그램끼리 묶는 함수 group_anagrams(words) 를 짜 줘. 각 묶음 안의 단어는 알파벳순으로 정렬하고, 묶음들도 정렬된 리스트의 리스트로 돌려줘.', 'group_anagrams', ref_anagram, [(['eat', 'tea', 'tan', 'ate', 'nat', 'bat'],), ([],), (['a'],), (['ab', 'ba', 'abc', 'cab', 'bca', 'x'],), (['listen', 'silent', 'enlist', 'google', 'gogole'],)])
add('Q08', 'T1', P + '글 text 를 공백으로 나눠 소문자로 바꾼 뒤 가장 많이 나온 단어 k개를 돌려주는 함수 top_k_words(text, k) 를 짜 줘. 횟수가 같으면 사전순이야.', 'top_k_words', ref_topk, [('the cat The dog the end Cat', 2), ('a b c', 2), ('x x y y z', 3), ('', 1), ('Go go GO stop Stop up', 1)])
add('Q09', 'T1', P + '로마 숫자 문자열을 정수로 바꾸는 함수 roman_to_int(s) 를 짜 줘. (예: "MCMXCIV" → 1994)', 'roman_to_int', ref_roman, [(s,) for s in ['III', 'IV', 'IX', 'LVIII', 'MCMXCIV', 'MMXXIV', 'XL', 'CDXLIV', 'CM']])
add('Q10', 'T1', P + '문장의 단어 순서를 뒤집는 함수 reverse_words(s) 를 짜 줘. 단어 사이와 앞뒤 공백이 여러 개여도 결과는 단어 하나당 공백 하나로 해 줘.', 'reverse_words', ref_revw, [(s,) for s in ['the sky is blue', '  hello   world  ', 'a', '', 'one two  three   four']])

add('Q11', 'T2', P + '오름차순 리스트 arr 에서 x 이상인 첫 원소의 위치(없으면 len(arr))를 돌려주는 함수 lower_bound(arr, x) 를 짜 줘. 중복 값이 있을 수 있어.', 'lower_bound', ref_lb, [(sorted(rl(R.randint(0, 12), 0, 8)), R.randint(-1, 10)) for _ in range(40)])
add('Q12', 'T2', P + "'(' 와 ')' 만 있는 문자열이 올바른 괄호열이면 가장 깊게 중첩된 깊이를, 올바르지 않으면 -1 을 돌려주는 함수 max_depth(s) 를 짜 줘.", 'max_depth', ref_depth, depth_cases() + [(gen_valid_parens(R.randint(1, 12)),) for _ in range(15)])
add('Q13', 'T2', P + '[시작, 끝] 구간 리스트에서 겹치거나 맞닿는(끝=다음 시작) 구간을 합쳐서 시작 순으로 돌려주는 함수 merge_intervals(intervals) 를 짜 줘. 입력은 정렬돼 있지 않아.', 'merge_intervals', ref_merge, [([[1, 3], [2, 6], [8, 10], [15, 18]],), ([[1, 4], [4, 5]],), ([],), ([[5, 7], [1, 2], [2, 4]],), ([[1, 10], [2, 3]],)] + [([[a, a + R.randint(0, 5)] for a in rl(R.randint(1, 7), 0, 20)],) for _ in range(15)])
add('Q14', 'T2', P + '문자열에서 같은 글자가 반복되지 않는 가장 긴 부분 문자열의 길이를 돌려주는 함수 longest_unique(s) 를 짜 줘.', 'longest_unique', ref_uniq, [(s,) for s in ['abcabcbb', 'bbbbb', 'pwwkew', '', 'a', 'abba', 'dvdf', 'tmmzuxt']] + [(rstr(R.randint(0, 12), 'abcd'),) for _ in range(15)])
add('Q15', 'T2', P + '0 은 빈 칸, 1 은 벽인 격자 grid 에서 왼쪽 위에서 오른쪽 아래까지 상하좌우로만 움직일 때 가장 적은 이동 횟수를, 갈 수 없으면 -1 을 돌려주는 함수 shortest_path(grid) 를 짜 줘.', 'shortest_path', ref_sp, [([[0]],), ([[0, 1], [1, 0]],), ([[0, 0], [0, 0]],), ([[1, 0], [0, 0]],)] + [(rgrid(R.randint(1, 6), R.randint(1, 6)),) for _ in range(30)])
add('Q16', 'T2', P + '정수 리스트에서 가장 긴 증가 부분 수열(엄격하게 증가, 연속 아니어도 됨)의 길이를 돌려주는 함수 lis_length(nums) 를 짜 줘.', 'lis_length', ref_lis, [([],), ([10, 9, 2, 5, 3, 7, 101, 18],), ([0, 1, 0, 3, 2, 3],), ([7, 7, 7],)] + [(rl(R.randint(1, 12), 0, 9),) for _ in range(20)])
add('Q17', 'T2', P + '동전 종류 coins 로 amount 를 만드는 최소 동전 개수를, 만들 수 없으면 -1 을 돌려주는 함수 min_coins(coins, amount) 를 짜 줘. 동전은 개수 제한이 없어.', 'min_coins', ref_coins, [([1, 2, 5], 11), ([2], 3), ([1], 0), ([5, 10], 25), ([3, 7], 11), ([186, 419, 83, 408], 6249)] + [(sorted(set(rl(3, 1, 9))), R.randint(0, 40)) for _ in range(15)])
add('Q18', 'T2', P + 'n×n 정사각 행렬을 시계 방향으로 90도 돌린 새 행렬을 돌려주는 함수 rotate_matrix(m) 를 짜 줘.', 'rotate_matrix', ref_rot, [([[1]],), ([[1, 2], [3, 4]],), ([[1, 2, 3], [4, 5, 6], [7, 8, 9]],), ([[i * 4 + j for j in range(4)] for i in range(4)],)])
add('Q19', 'T2', P + 'n번째 소수를 돌려주는 함수 nth_prime(n) 를 짜 줘. nth_prime(1)=2 이고 n 은 최대 5000 이야.', 'nth_prime', ref_prime, [(n,) for n in [1, 2, 3, 10, 25, 100, 1000, 5000]])
add('Q20', 'T2', P + '이미 정렬된 두 리스트 a, b 를 합쳤을 때의 중앙값을 float 로 돌려주는 함수 median_two_sorted(a, b) 를 짜 줘. 합친 길이가 짝수면 가운데 두 값의 평균이야. 둘 중 하나는 비어 있을 수 있어.', 'median_two_sorted', ref_med, [([1, 3], [2]), ([1, 2], [3, 4]), ([], [5]), ([2], []), ([0, 0], [0, 0])] + [(sorted(rl(R.randint(0, 6), 0, 20)), sorted(rl(R.randint(1, 6), 0, 20))) for _ in range(20)])

add('Q21', 'T3', P + '문자열을 연속된 같은 글자 압축(aabcccc → a2bc4, 한 번만 나오면 숫자 생략)으로 바꾸는 함수 compress(s) 를 짜 줘. 압축한 결과가 원본보다 짧지 않으면 원본을 그대로 돌려줘.', 'compress', ref_compress, [(s,) for s in ['aabcccc', 'abc', 'aabb', 'aaa', '', 'a', 'aaaaaaaaaa', 'aabbbbccd', 'zzzzzzzzzzzzzzzz']] + [(rstr(R.randint(0, 14), 'ab'),) for _ in range(15)])
add('Q22', 'T3', P + 'datetime 모듈 없이 두 날짜 (y1,m1,d1), (y2,m2,d2) 사이의 일수 차이(절댓값)를 돌려주는 함수 days_between(y1, m1, d1, y2, m2, d2) 를 짜 줘. 윤년 규칙(4로 나누어떨어지고 100으로 나누어떨어지면 안 되며, 400으로 나누어떨어지면 윤년)을 지켜 줘.', 'days_between', ref_days, [(2024, 2, 28, 2024, 3, 1), (1900, 2, 28, 1900, 3, 1), (2000, 2, 28, 2000, 3, 1), (2023, 1, 1, 2024, 1, 1), (2000, 1, 1, 2000, 1, 1), (1999, 12, 31, 2000, 1, 1), (2100, 3, 1, 2000, 3, 1), (1, 1, 1, 2024, 12, 31)])
add('Q23', 'T3', P + '정점 0..n-1 과 간선 (a→b) 리스트가 주어지면 위상 정렬 순서를 돌려주는 함수 topo_order(n, edges) 를 짜 줘. 가능한 순서가 여럿이면 사전순으로 가장 작은 것을, 사이클이 있으면 빈 리스트를 돌려줘.', 'topo_order', ref_topo, [(3, [(2, 0), (1, 0)]), (4, [(0, 1), (1, 2), (2, 1)]), (1, []), (5, [(4, 0), (3, 1), (2, 1)]), (4, [(3, 0), (2, 0), (1, 3)])] + [(n, [(a, b) for a, b in itertools.combinations(R.sample(range(n), n), 2) if R.random() < .3]) for n in rl(15, 2, 7)])
add('Q24', 'T3', P + '정수 리스트 nums 에서 원소 하나를 골라 부호를 바꾸는 일을 정확히 k번 해서(같은 원소를 여러 번 골라도 돼) 만들 수 있는 합의 최댓값을 돌려주는 함수 max_after_k_negations(nums, k) 를 짜 줘.', 'max_after_k_negations', ref_neg, [([4, 2, 3], 1), ([3, -1, 0, 2], 3), ([2, -3, -1, 5, -4], 2), ([-8, 3, -5, -3, -5, -2], 6), ([0, 1], 5), ([5], 2), ([5], 3)] + [(rl(R.randint(1, 7), -6, 6), R.randint(0, 9)) for _ in range(20)])
add('Q25', 'T3', P + '리스트 두 개(스택, append/pop 만 사용)로 큐를 만드는 클래스 MyQueue 를 짜 줘. push(x), pop() (맨 앞 꺼내 돌려줌), peek(), empty() 메서드가 있어야 하고 pop 은 평균 O(1) 이어야 해.', 'MyQueue', None, None)
add('Q26', 'T3', P + '중첩된 리스트를 펼치되 깊이 d 단계까지만 펼치는 함수 flatten(lst, d) 를 짜 줘. d=0 이면 그대로, d=1 이면 한 겹만 펼쳐. 예: flatten([1,[2,[3,[4]]]], 2) → [1,2,3,[4]]', 'flatten', ref_flat, [([1, [2, [3, [4]]]], 2), ([1, [2, [3]]], 0), ([1, [2, [3]]], 1), ([[], [[]], 1], 1), ([[[[[1]]]]], 10), ([1, [2, [3, [4]]]], 3)])
add('Q27', 'T3', P + '문자열에서 가장 긴 회문 부분 문자열을 돌려주는 함수 longest_palindrome(s) 를 짜 줘. 길이가 같은 것이 여럿이면 가장 앞에 나온 것을, 빈 문자열이면 빈 문자열을 돌려줘.', 'longest_palindrome', ref_lp, [(s,) for s in ['babad', 'cbbd', 'a', '', 'ac', 'abacdfgdcaba', 'forgeeksskeegfor', 'aaaa', 'abcba']] + [(rstr(R.randint(0, 12), 'abc'),) for _ in range(15)])
add('Q28', 'T3', P + '회의 (시작, 끝) 리스트에서 서로 겹치지 않게 최대 몇 개를 잡을 수 있는지 돌려주는 함수 max_meetings(meetings) 를 짜 줘. 한 회의가 끝나는 시각에 다른 회의가 시작하는 건 겹치지 않는 걸로 봐.', 'max_meetings', ref_meet, [([],), ([(1, 4), (4, 5), (5, 6)],), ([(1, 10), (2, 3), (3, 4)],), ([(0, 5), (5, 5), (5, 10)],)] + [([(s, s + R.randint(1, 6)) for s in rl(R.randint(1, 8), 0, 15)],) for _ in range(20)])
add('Q29', 'T3', P + '물건마다 무게 weights 와 가치 values 가 있고 가방 용량이 cap 일 때, 각 물건을 최대 한 번씩만 넣어서 얻는 최대 가치를 돌려주는 함수 knapsack(weights, values, cap) 를 짜 줘.', 'knapsack', ref_knap, [([1, 3, 4, 5], [1, 4, 5, 7], 7), ([2], [3], 1), ([], [], 5), ([5, 4, 6, 3], [10, 40, 30, 50], 10), ([1, 1], [5, 5], 1)] + [(w, rl(len(w), 1, 20), R.randint(0, 25)) for w in [rl(R.randint(1, 7), 1, 9) for _ in range(20)]])
add('Q30', 'T3', P + "'0'과 '1' 문자로 된 격자 grid(문자열 리스트)에서 '1' 로 이어진 섬의 개수를 세는 함수 count_islands(grid) 를 짜 줘. 대각선으로 붙어 있어도 이어진 걸로 봐.", 'count_islands', ref_isl, [(['11000', '11000', '00100', '00011'],), (['101', '010', '101'],), (['0'],), (['1'],), (['10', '01'],)] + [([rstr(m, '0011') for _ in range(n)],) for n, m in [(R.randint(1, 6), R.randint(1, 6)) for _ in range(20)]])

# 문제에 적히지 않은 입력은 시험에서 뺀다
for _q in Q:
    if _q['id'] == 'Q12': _q['cases'] = [c for c in _q['cases'] if set(c[0]) <= set('()')]
    if _q['id'] in ('Q13', 'Q28'): _q['cases'] = [c for c in _q['cases'] if c[0]]
    if _q['id'] == 'Q15': _q['cases'] = [c for c in _q['cases'] if not c[0][0][0] and not c[0][-1][-1]]
