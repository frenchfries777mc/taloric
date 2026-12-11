# Taloric 코딩 자료: 풀이 예시 (스택·큐·힙·정렬·탐색)

## 풀이 예시: 스택으로 각 날의 "다음으로 더 따뜻한 날까지" 며칠 (단조 스택)
문제: 일별 온도 리스트 t 에서 각 날마다 더 따뜻한 날이 오기까지 기다려야 하는 일수 리스트를 돌려주는 days_to_warmer(t). 없으면 0.
조건 먼저 정리해요:
1) "더 따뜻함"은 엄격하게 더 높은 온도예요(같으면 아니에요)
2) 결과 길이는 입력과 같아요
3) 끝까지 없으면 0
풀이: 아직 답을 못 찾은 날의 인덱스를 스택에 쌓고, 더 높은 온도가 나오면 스택 위쪽부터 꺼내며 거리를 채워요.
```python
def days_to_warmer(t):
    ans = [0] * len(t)
    st = []
    for i, x in enumerate(t):
        while st and t[st[-1]] < x:
            j = st.pop()
            ans[j] = i - j
        st.append(i)
    return ans
```
엣지 케이스 확인: 같은 온도는 더 따뜻한 날이 아니라서 비교를 "<" 로 해요.

## 풀이 예시: 후위 표기식 계산 (나눗셈은 0 쪽으로 버림)
문제: 공백으로 나뉜 후위 표기식 토큰 리스트를 계산하는 eval_rpn(tokens). 연산자는 + - * / 이고 나눗셈은 0 방향으로 소수점을 버려요(-7/2 → -3).
조건 먼저 정리해요:
1) / 는 파이썬 // 와 달라요: -7 // 2 는 -4 지만 여기선 -3
2) 먼저 꺼낸 값이 오른쪽 피연산자예요
3) 숫자는 음수일 수 있어요("-3")
풀이: 스택에 숫자를 쌓고 연산자를 만나면 b, a 순서로 두 개를 꺼내 a op b 를 다시 넣어요. 나눗셈은 int(a / b) 로 0 방향 버림을 해요.
```python
def eval_rpn(tokens):
    st = []
    for t in tokens:
        if t in ("+", "-", "*", "/"):
            b, a = st.pop(), st.pop()
            if t == "+": st.append(a + b)
            elif t == "-": st.append(a - b)
            elif t == "*": st.append(a * b)
            else: st.append(int(a / b))
        else:
            st.append(int(t))
    return st[0]
```
엣지 케이스 확인: 음수 나눗셈은 // 가 아니라 int(a/b) 로 0 쪽으로 버려요. "-3" 같은 음수 토큰은 연산자로 오해하지 않게 t 전체를 비교해요.

## 풀이 예시: 가장 최근 최솟값을 O(1) 에 돌려주는 스택 클래스
문제: push(x), pop(), top(), get_min() 이 모두 O(1) 인 클래스 MinStack 을 만들어요.
조건 먼저 정리해요:
1) get_min 은 현재 스택 안의 최솟값이에요(pop 하면 이전 최솟값으로 돌아가요)
2) 같은 값이 여러 번 들어와도 정확해야 해요
3) 비어 있을 때 호출은 다루지 않아요
풀이: 값과 함께 "그 시점까지의 최솟값"을 짝으로 저장해요. pop 하면 짝이 같이 사라져 이전 최솟값이 자동으로 복원돼요.
```python
class MinStack:
    def __init__(self):
        self.s = []
    def push(self, x):
        m = x if not self.s else min(x, self.s[-1][1])
        self.s.append((x, m))
    def pop(self):
        return self.s.pop()[0]
    def top(self):
        return self.s[-1][0]
    def get_min(self):
        return self.s[-1][1]
```
엣지 케이스 확인: 최솟값이 pop 되었을 때 이전 최솟값이 다시 나와야 하고, 같은 최솟값이 두 번 들어간 경우도 확인해요.

## 풀이 예시: 가장 큰 k개의 값을 큰 순서로 (힙)
문제: 정수 리스트에서 가장 큰 k개를 내림차순으로 돌려주는 top_k(a, k). k 가 길이보다 크면 전부.
조건 먼저 정리해요:
1) 중복 값도 각각 한 개로 세요
2) 결과는 큰 값부터
3) k 가 0 이면 빈 리스트
풀이: heapq.nlargest(k, a) 는 이미 내림차순으로 돌려줘요. 힙은 크기 k 만 유지해서 O(n log k) 예요.
```python
import heapq
def top_k(a, k):
    return heapq.nlargest(k, a)
```
엣지 케이스 확인: [2,2,2], k=2 처럼 중복이 있으면 같은 값이 두 번 나와요.

## 풀이 예시: N개의 정렬된 리스트 합치기 (힙)
문제: 각각 오름차순인 리스트들의 리스트 lists 를 하나의 오름차순 리스트로 합치는 merge_sorted(lists).
조건 먼저 정리해요:
1) 빈 리스트가 섞여 있을 수 있어요
2) 전체 정렬을 다시 하지 말고 힙으로 합쳐요
3) 값이 같으면 순서는 상관없어요
풀이: 각 리스트의 첫 원소를 (값, 리스트번호, 위치) 로 힙에 넣고, 가장 작은 것을 꺼낼 때마다 그 리스트의 다음 원소를 넣어요.
```python
import heapq
def merge_sorted(lists):
    h = [(l[0], i, 0) for i, l in enumerate(lists) if l]
    heapq.heapify(h)
    out = []
    while h:
        v, i, j = heapq.heappop(h)
        out.append(v)
        if j + 1 < len(lists[i]):
            heapq.heappush(h, (lists[i][j + 1], i, j + 1))
    return out
```
엣지 케이스 확인: 빈 리스트의 첫 원소를 꺼내면 오류라서 빈 리스트를 먼저 걸러요.

## 풀이 예시: 실시간으로 들어오는 수의 중앙값 (두 힙)
문제: 수를 하나씩 add(x) 하고 median() 으로 지금까지의 중앙값을 float 로 돌려주는 클래스 RunningMedian 을 만들어요. 개수가 짝수면 가운데 두 값의 평균이에요.
조건 먼저 정리해요:
1) add 와 median 이 모두 빨라야 해요(매번 전체 정렬 금지)
2) 개수가 짝수일 때는 평균(float)
3) 음수 값도 들어와요
풀이: 작은 쪽 절반은 최대 힙(음수로 저장), 큰 쪽 절반은 최소 힙에 둬요. 두 힙 크기 차이가 1 이하가 되도록 옮겨요.
```python
import heapq
class RunningMedian:
    def __init__(self):
        self.lo = []
        self.hi = []
    def add(self, x):
        heapq.heappush(self.lo, -x)
        heapq.heappush(self.hi, -heapq.heappop(self.lo))
        if len(self.hi) > len(self.lo):
            heapq.heappush(self.lo, -heapq.heappop(self.hi))
    def median(self):
        if len(self.lo) > len(self.hi):
            return float(-self.lo[0])
        return (-self.lo[0] + self.hi[0]) / 2
```
엣지 케이스 확인: 값이 하나일 때는 그 값, 둘일 때는 평균이에요. 음수는 최대 힙 구현에서 부호가 두 번 바뀌는 곳을 확인해요.

## 풀이 예시: 작업 스케줄: 우선순위가 같으면 먼저 들어온 순서로 꺼내기
문제: (우선순위, 이름) 작업을 add(p, name) 하고 pop() 하면 우선순위 숫자가 작은 것부터, 숫자가 같으면 먼저 add 한 것부터 이름을 돌려주는 클래스 TaskQueue 를 만들어요.
조건 먼저 정리해요:
1) 숫자가 작을수록 먼저예요
2) 같은 숫자는 들어온 순서(FIFO)예요
3) 이름이 달라도 이름 순서로 비교하면 안 돼요
풀이: 힙에 (우선순위, 들어온 번호, 이름) 을 넣어요. 들어온 번호가 두 번째 키가 되어 동점일 때 FIFO 가 돼요.
```python
import heapq
class TaskQueue:
    def __init__(self):
        self.h = []
        self.n = 0
    def add(self, p, name):
        heapq.heappush(self.h, (p, self.n, name))
        self.n += 1
    def pop(self):
        return heapq.heappop(self.h)[2]
```
엣지 케이스 확인: 이름을 두 번째 키로 두면 "b" 보다 "a" 가 먼저 나와서 틀려요. 들어온 번호를 꼭 끼워 넣어요.

## 풀이 예시: 최근 k개 값의 이동 평균 (큐)
문제: add(x) 를 호출할 때마다 최근 k개(아직 k개가 안 됐으면 있는 만큼)의 평균을 float 로 돌려주는 클래스 MovingAverage(k).
조건 먼저 정리해요:
1) k 개가 안 모였으면 지금까지 들어온 것의 평균
2) 오래된 값은 빠져야 해요
3) 합을 따로 유지해서 매번 전체를 더하지 않아요
풀이: deque 에 값을 넣고 합 total 을 같이 갱신해요. 길이가 k 를 넘으면 popleft 한 값을 total 에서 빼요.
```python
from collections import deque
class MovingAverage:
    def __init__(self, k):
        self.k = k
        self.q = deque()
        self.total = 0
    def add(self, x):
        self.q.append(x)
        self.total += x
        if len(self.q) > self.k:
            self.total -= self.q.popleft()
        return self.total / len(self.q)
```
엣지 케이스 확인: 처음 k 번은 값이 k 개 미만이라 길이로 나눠야 해요(k 로 나누면 틀려요).

## 풀이 예시: 괄호 안 문자열을 안쪽부터 뒤집기
문제: 소문자와 괄호로 된 문자열에서 가장 안쪽 괄호부터 괄호 안을 뒤집고 괄호를 없앤 결과를 돌려주는 reverse_in_parens(s). 예: "(u(love)i)" → "iloveu".
조건 먼저 정리해요:
1) 괄호는 항상 올바르게 짝이 맞아요
2) 안쪽 괄호를 먼저 뒤집고 바깥 괄호를 뒤집어요
3) 결과에 괄호는 남지 않아요
풀이: 스택에 "현재까지 모은 글자 리스트"를 쌓아요. "(" 면 새 리스트를 시작하고 ")" 면 지금 리스트를 뒤집어 이전 리스트 뒤에 붙여요.
```python
def reverse_in_parens(s):
    st = [[]]
    for c in s:
        if c == "(":
            st.append([])
        elif c == ")":
            t = st.pop()
            st[-1].extend(reversed(t))
        else:
            st[-1].append(c)
    return "".join(st[0])
```
엣지 케이스 확인: "(u(love)i)" 는 안쪽 love → evol 로 바뀐 뒤 "uevoli" 전체가 뒤집혀 "iloveu" 예요.

## 풀이 예시: 가장 오래 걸린 한 작업 순서: 대기 시간 평균 (SJF 같은 규칙 시뮬레이션)
문제: (도착 시각, 걸리는 시간) 작업들이 있고 한 번에 한 작업만 처리해요. 처리가 끝나면 그 시점에 도착해 있는 작업 중 걸리는 시간이 가장 짧은 것(같으면 먼저 도착한 것)을 다음에 처리해요. 모든 작업의 "끝난 시각 - 도착 시각" 의 평균을 정수 부분만 돌려주는 avg_turnaround(jobs).
조건 먼저 정리해요:
1) 처리 중에는 끊지 않아요(비선점)
2) 대기 중인 작업이 없으면 다음 도착 시각으로 시계를 건너뛰어요
3) 평균은 소수점 버림(정수 나눗셈)
4) 도착 시각 순서로 정렬돼 있지 않아요
풀이: 도착 순으로 정렬해 두고, 현재 시각까지 도착한 작업을 (걸리는 시간, 도착, 번호) 로 최소 힙에 넣어요. 힙이 비면 시계를 다음 도착 시각으로 옮겨요.
```python
import heapq
def avg_turnaround(jobs):
    js = sorted(jobs)
    t = i = 0
    h = []
    total = 0
    while i < len(js) or h:
        while i < len(js) and js[i][0] <= t:
            heapq.heappush(h, (js[i][1], js[i][0], i))
            i += 1
        if not h:
            t = js[i][0]
            continue
        d, a, _ = heapq.heappop(h)
        t += d
        total += t - a
    return total // len(jobs)
```
엣지 케이스 확인: 일이 없는 시간 구간은 시계를 건너뛰어요. (0,5),(0,2) 는 짧은 것을 먼저 처리해 2 와 7 에 끝나고 평균은 (2+7)//2 = 4 예요.

## 풀이 예시: 문자열 리스트를 길이 순, 같으면 사전순으로 정렬
문제: 문자열 리스트를 짧은 것부터, 길이가 같으면 사전순으로 정렬해 돌려주는 sort_by_len(words).
조건 먼저 정리해요:
1) 1순위는 길이 오름차순
2) 2순위는 사전순 오름차순
3) 원본 리스트는 바꾸지 않아요
풀이: key 를 (len(w), w) 튜플로 주면 두 기준이 순서대로 적용돼요. sorted 는 새 리스트를 돌려줘요.
```python
def sort_by_len(words):
    return sorted(words, key=lambda w: (len(w), w))
```
엣지 케이스 확인: 길이로만 정렬하면 같은 길이끼리 입력 순서가 남아 사전순이 안 맞아요.

## 풀이 예시: 이어 붙여 가장 큰 수 만들기
문제: 음이 아닌 정수 리스트를 이어 붙여 만들 수 있는 가장 큰 수를 문자열로 돌려주는 largest_number(nums). 예: [3,30,34,5,9] → "9534330".
조건 먼저 정리해요:
1) 단순히 큰 수 순서가 아니에요(3 과 30 은 "330" 이 "303" 보다 커서 3 이 앞)
2) 결과가 0 뿐이면 "000" 이 아니라 "0"
3) 숫자를 문자열로 바꿔 비교해야 해요
풀이: 두 수 a, b 를 a+b 와 b+a 로 이어 봐서 큰 쪽이 앞에 오도록 정렬해요. 파이썬은 cmp_to_key 로 비교 함수를 써요.
```python
from functools import cmp_to_key
def largest_number(nums):
    s = sorted(map(str, nums), key=cmp_to_key(lambda a, b: -1 if a + b > b + a else (1 if a + b < b + a else 0)))
    r = "".join(s)
    return "0" if r[0] == "0" else r
```
엣지 케이스 확인: [0,0] 은 "00" 이 아니라 "0". 12 와 121 은 "12121" 이 "12112" 보다 커요.

## 풀이 예시: 동전을 가장 적게 쓰는 거스름돈 (동전이 서로 배수일 때, 그리디)
문제: 동전 종류가 모두 앞 동전의 배수(예: 1, 5, 10, 50, 100)일 때 amount 를 만드는 최소 동전 개수를 돌려주는 min_coins_multiple(coins, amount).
조건 먼저 정리해요:
1) 동전은 각각 무제한이에요
2) 큰 동전부터 쓰는 그리디는 "서로 배수일 때"만 항상 맞아요
3) amount 가 0 이면 0
풀이: 동전을 큰 것부터 정렬해 amount // 동전 만큼 쓰고 나머지로 넘어가요. 배수 조건이 없으면 DP 를 써야 한다는 걸 기억해요.
```python
def min_coins_multiple(coins, amount):
    n = 0
    for c in sorted(coins, reverse=True):
        n += amount // c
        amount %= c
    return n
```
엣지 케이스 확인: 동전이 [1,3,4] 같이 배수가 아니면 6 = 3+3 인데 그리디는 4+1+1 로 틀려요. 이 풀이는 배수일 때만 써요.

## 풀이 예시: 활동 선택: 가장 일찍 끝나는 순서 (끝나는 시각이 같으면 시작이 빠른 것)
문제: (시작, 끝) 작업 중 서로 겹치지 않게 고르는 최대 개수와 그때 고른 작업 목록을 돌려주는 pick_jobs(jobs). 끝=시작이면 겹치지 않아요. 같은 최대 개수가 여럿이면 끝나는 시각 기준 그리디로 나온 것을 돌려줘요.
조건 먼저 정리해요:
1) 끝나는 시각 오름차순으로 정렬해요
2) 끝나는 시각이 같으면 시작 시각이 이른 것 먼저
3) 선택한 작업의 끝 시각 이상에서 시작하는 것만 고를 수 있어요
풀이: 정렬 후 마지막으로 고른 작업의 끝 시각 last 를 기억해요. 시작이 last 이상이면 고르고 last 를 갱신해요.
```python
def pick_jobs(jobs):
    chosen = []
    last = float("-inf")
    for s, e in sorted(jobs, key=lambda j: (j[1], j[0])):
        if s >= last:
            chosen.append((s, e))
            last = e
    return chosen
```
엣지 케이스 확인: (0,0),(0,0) 처럼 길이 0 작업은 서로 겹치지 않는 걸로 봐요(>= 비교). 빈 입력은 빈 리스트.

## 풀이 예시: 가장 적은 수의 화살로 풍선 터뜨리기 (구간 겹침 그리디)
문제: 풍선이 수평 구간 [시작, 끝] 으로 주어지고 화살은 한 x 좌표에서 위로 쏴요. 구간의 양 끝을 포함해 x 가 걸치면 터져요. 모든 풍선을 터뜨리는 최소 화살 수를 돌려주는 min_arrows(balloons).
조건 먼저 정리해요:
1) 구간의 끝점도 포함이라 [1,2] 와 [2,3] 은 x=2 한 발로 돼요
2) 풍선이 없으면 0
3) 끝 좌표 기준으로 정렬해요
풀이: 끝 좌표 순으로 정렬하고 첫 풍선 끝에 화살을 쏴요. 다음 풍선이 그 화살 위치보다 오른쪽에서 시작하면 새 화살이 필요해요.
```python
def min_arrows(balloons):
    n = 0
    pos = float("-inf")
    for s, e in sorted(balloons, key=lambda b: b[1]):
        if s > pos:
            n += 1
            pos = e
    return n
```
엣지 케이스 확인: 끝점이 닿는 경우를 포함하려고 "s > pos" 일 때만 새 화살을 써요(>= 로 쓰면 틀려요).

## 풀이 예시: 사전순으로 가장 작은 문자열 만들기 (k 글자 지우기)
문제: 숫자 문자열 num 에서 정확히 k 글자를 지워 만들 수 있는 가장 작은 수를 문자열로 돌려주는 remove_k_digits(num, k). 앞의 0 은 없애고 결과가 비면 "0".
조건 먼저 정리해요:
1) 지우는 글자 수는 정확히 k 예요
2) 남은 글자의 순서는 유지해요
3) 결과 앞의 0 은 제거하고 아무것도 안 남으면 "0"
풀이: 스택을 쓰며 앞 글자가 현재 글자보다 크면 k 가 남아 있는 동안 pop 해요. 끝나고도 k 가 남으면 뒤에서 잘라내요.
```python
def remove_k_digits(num, k):
    st = []
    for ch in num:
        while k and st and st[-1] > ch:
            st.pop()
            k -= 1
        st.append(ch)
    if k:
        st = st[:-k]
    return "".join(st).lstrip("0") or "0"
```
엣지 케이스 확인: 오름차순 입력("12345")은 한 번도 pop 되지 않아서 남은 k 를 뒤에서 지워야 해요.

## 풀이 예시: 사전순으로 가장 작은 부분 수열 (길이 k 로 고정)
문제: 정수 리스트 a 에서 길이가 정확히 k 인 부분 수열(순서 유지) 중 사전순으로 가장 작은 것을 돌려주는 smallest_subseq(a, k).
조건 먼저 정리해요:
1) 길이는 정확히 k 예요
2) 원래 순서를 유지해요
3) 비교는 첫 원소부터 사전순이에요
풀이: 스택을 쓰되, 뒤에 남은 원소 수가 충분할 때만 pop 해요(len(st)-1 + 남은 개수 >= k).
```python
def smallest_subseq(a, k):
    st = []
    n = len(a)
    for i, x in enumerate(a):
        while st and st[-1] > x and len(st) - 1 + (n - i) >= k:
            st.pop()
        if len(st) < k:
            st.append(x)
    return st
```
엣지 케이스 확인: "정확히 k" 라서 앞에서 작은 값을 고르려다 뒤에 원소가 모자라면 안 돼요. 남은 개수 조건이 그 장치예요.

## 풀이 예시: 주유소 한 바퀴 돌기 (시작 위치 찾기)
문제: gas[i] 는 i 번 주유소에서 얻는 기름, cost[i] 는 i 에서 i+1 로 가는 데 드는 기름이에요(원형). 빈 탱크로 출발해 한 바퀴 돌 수 있는 시작 번호를 돌려주고 불가능하면 -1 을 돌려주는 can_complete(gas, cost).
조건 먼저 정리해요:
1) 원형이라 마지막 다음은 0 번이에요
2) 탱크가 중간에 음수가 되면 실패
3) 답이 있으면 하나만 존재해요
풀이: 전체 합 gas-cost 가 음수면 -1. 아니면 누적이 음수가 되는 순간 시작점을 다음 칸으로 옮기고 누적을 0 으로 되돌려요.
```python
def can_complete(gas, cost):
    if sum(gas) < sum(cost):
        return -1
    start = tank = 0
    for i in range(len(gas)):
        tank += gas[i] - cost[i]
        if tank < 0:
            start = i + 1
            tank = 0
    return start
```
엣지 케이스 확인: 전체 합이 모자라면 어느 시작점도 안 돼요. 하나뿐인 주유소는 gas>=cost 면 0.

## 풀이 예시: 정렬된 리스트에서 처음과 마지막 위치 찾기 (이진 탐색 두 번)
문제: 오름차순 리스트 a 에 값 x 가 있으면 처음과 마지막 인덱스를 [첫, 마지막] 으로, 없으면 [-1, -1] 로 돌려주는 find_range(a, x). 중복 값이 있을 수 있어요.
조건 먼저 정리해요:
1) 중복이 있어서 아무 위치나 돌려주면 안 돼요
2) 없으면 [-1, -1]
3) O(log n)
풀이: bisect_left 로 첫 위치, bisect_right - 1 로 마지막 위치를 구해요. 첫 위치의 값이 x 인지 먼저 확인해요.
```python
from bisect import bisect_left, bisect_right
def find_range(a, x):
    i = bisect_left(a, x)
    if i == len(a) or a[i] != x:
        return [-1, -1]
    return [i, bisect_right(a, x) - 1]
```
엣지 케이스 확인: 값이 리스트 끝보다 크면 bisect_left 가 len(a) 를 돌려줘서 인덱스 범위 검사를 먼저 해요.

## 풀이 예시: 회전된 정렬 배열에서 값 찾기
문제: 오름차순 정렬(중복 없음)을 어떤 위치에서 회전시킨 리스트 a 에서 x 의 인덱스를, 없으면 -1 을 돌려주는 search_rotated(a, x). O(log n) 이에요.
조건 먼저 정리해요:
1) 예: [4,5,6,7,0,1,2] 는 정렬된 배열을 돌린 것
2) 중복 값은 없어요
3) O(log n) 이어야 해요(선형 탐색 금지)
풀이: 이진 탐색을 하되 매번 mid 를 기준으로 왼쪽 절반과 오른쪽 절반 중 정렬된 쪽을 찾아요. x 가 정렬된 쪽 범위 안이면 그쪽으로, 아니면 반대쪽으로 가요.
```python
def search_rotated(a, x):
    lo, hi = 0, len(a) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if a[mid] == x:
            return mid
        if a[lo] <= a[mid]:
            if a[lo] <= x < a[mid]:
                hi = mid - 1
            else:
                lo = mid + 1
        else:
            if a[mid] < x <= a[hi]:
                lo = mid + 1
            else:
                hi = mid - 1
    return -1
```
엣지 케이스 확인: a[lo] <= a[mid] 에서 등호가 필요해요(원소가 둘인 구간 [3,1]).

## 풀이 예시: 제곱근의 정수 부분 구하기 (이진 탐색)
문제: 음이 아닌 정수 n 의 제곱근을 소수점 버림한 정수를 돌려주는 isqrt(n). math.sqrt 와 ** 0.5 는 쓰지 않아요.
조건 먼저 정리해요:
1) n 은 최대 10**18 까지 와서 float 오차가 있어요
2) 결과 r 은 r*r <= n 인 가장 큰 정수
3) n = 0, 1 도 처리해요
풀이: 답의 범위 0..n 에서 mid*mid <= n 이면 후보로 두고 오른쪽을, 아니면 왼쪽을 봐요. 정수 연산만 써서 오차가 없어요.
```python
def isqrt(n):
    lo, hi, ans = 0, n, 0
    while lo <= hi:
        mid = (lo + hi) // 2
        if mid * mid <= n:
            ans = mid
            lo = mid + 1
        else:
            hi = mid - 1
    return ans
```
엣지 케이스 확인: 큰 수에서 float 제곱근은 10**9-1 같은 경계가 틀어질 수 있어서 정수만 써요.

## 풀이 예시: 책을 가장 빨리 나눠 읽기: 하루 최대 페이지를 최소화 (매개변수 탐색)
문제: 책 페이지 수 리스트 pages 를 순서대로 d 일 안에 나눠 읽어요(하루에 연속된 책만, 한 권을 쪼갤 수 없음). 하루 최대 읽는 페이지 수를 가장 작게 만들었을 때의 그 값을 돌려주는 min_daily_max(pages, d).
조건 먼저 정리해요:
1) 책 순서를 바꿀 수 없고 한 권을 둘로 나눌 수 없어요
2) 하루에 아무것도 안 읽는 날은 없다고 봐요(d <= 책 수)
3) 답을 가정하고 "가능한가" 를 판정하는 이진 탐색이에요
풀이: 답의 범위는 max(pages) ~ sum(pages) 예요. mid 를 하루 한도로 놓고 앞에서부터 채워 며칠이 드는지 세요. 일수가 d 이하면 더 줄여 보고, 아니면 늘려요.
```python
def min_daily_max(pages, d):
    def days(limit):
        n, cur = 1, 0
        for p in pages:
            if cur + p > limit:
                n += 1
                cur = 0
            cur += p
        return n
    lo, hi = max(pages), sum(pages)
    while lo < hi:
        mid = (lo + hi) // 2
        if days(mid) <= d:
            hi = mid
        else:
            lo = mid + 1
    return lo
```
엣지 케이스 확인: 하한을 max(pages) 로 둬야 한 권도 못 읽는 한도를 시도하지 않아요.

## 풀이 예시: 합이 s 이상인 가장 짧은 연속 구간의 길이
문제: 양의 정수 리스트 a 에서 합이 s 이상인 가장 짧은 연속 부분 배열의 길이를 돌려주는 shortest_sum_at_least(a, s). 없으면 0.
조건 먼저 정리해요:
1) 원소는 모두 양수예요(그래서 윈도우가 통해요)
2) "이상"이라 합이 정확히 s 가 아니어도 돼요
3) 없으면 0
풀이: 오른쪽 끝을 늘리며 합을 더하고, 합이 s 이상인 동안 길이를 기록하고 왼쪽 끝을 줄여요.
```python
def shortest_sum_at_least(a, s):
    best = len(a) + 1
    left = tot = 0
    for right, x in enumerate(a):
        tot += x
        while tot >= s:
            best = min(best, right - left + 1)
            tot -= a[left]
            left += 1
    return best if best <= len(a) else 0
```
엣지 케이스 확인: 합이 s 이상이 되는 순간에만 줄이는 while 이라 구간이 한 칸씩 줄어요. 끝까지 못 만들면 0.

## 풀이 예시: 서로 다른 글자가 최대 k 종류인 가장 긴 부분 문자열
문제: 문자열 s 에서 서로 다른 글자가 k 종류 이하인 가장 긴 부분 문자열의 길이를 돌려주는 longest_k_distinct(s, k).
조건 먼저 정리해요:
1) "이하"라서 정확히 k 종류일 필요는 없어요
2) 부분 문자열은 연속된 구간이에요
3) k 가 0 이면 0
풀이: 윈도우 안 글자 개수를 딕셔너리로 세요. 종류가 k 를 넘으면 왼쪽을 당기며 개수가 0 이 된 글자는 지워요.
```python
def longest_k_distinct(s, k):
    cnt = {}
    left = best = 0
    for right, ch in enumerate(s):
        cnt[ch] = cnt.get(ch, 0) + 1
        while len(cnt) > k:
            cnt[s[left]] -= 1
            if cnt[s[left]] == 0:
                del cnt[s[left]]
            left += 1
        best = max(best, right - left + 1)
    return best
```
엣지 케이스 확인: k=0 이면 윈도우가 항상 비어 0. 개수가 0 이 된 키를 지우지 않으면 종류 수가 틀려요.

## 풀이 예시: 각 윈도우(길이 k)의 최댓값 (단조 덱)
문제: 정수 리스트 a 에서 길이 k 의 모든 연속 구간 각각의 최댓값 리스트를 돌려주는 window_max(a, k).
조건 먼저 정리해요:
1) 결과 길이는 len(a)-k+1
2) k 는 1 이상이고 len(a) 이하
3) O(n) 이 되도록 덱으로 풀어요
풀이: 덱에 인덱스를 담아 값이 내림차순이 되게 유지해요. 뒤에서 새 값보다 작은 것은 버리고, 앞 인덱스가 윈도우 밖이면 버려요.
```python
from collections import deque
def window_max(a, k):
    dq, out = deque(), []
    for i, x in enumerate(a):
        while dq and a[dq[-1]] <= x:
            dq.pop()
        dq.append(i)
        if dq[0] <= i - k:
            dq.popleft()
        if i >= k - 1:
            out.append(a[dq[0]])
    return out
```
엣지 케이스 확인: 윈도우가 아직 k 개가 안 찼을 때는 결과를 내지 않아요(i >= k-1).

## 풀이 예시: 정렬된 리스트에서 합이 target 인 쌍의 개수 (같은 값 중복 처리)
문제: 오름차순 리스트 a 에서 i < j 이면서 a[i]+a[j]==target 인 위치 쌍의 개수를 돌려주는 count_pairs(a, target). 값이 같아도 위치가 다르면 다른 쌍이에요.
조건 먼저 정리해요:
1) 값이 아닌 "위치 쌍"의 개수예요
2) 같은 값이 여러 개면 조합으로 세요
3) (i, j) 와 (j, i) 는 한 쌍
풀이: 두 포인터로 합을 보며 같으면 양쪽 값의 연속 개수를 구해요. 두 값이 같으면 n*(n-1)/2, 다르면 두 개수의 곱을 더해요.
```python
def count_pairs(a, target):
    i, j, total = 0, len(a) - 1, 0
    while i < j:
        s = a[i] + a[j]
        if s < target:
            i += 1
        elif s > target:
            j -= 1
        else:
            if a[i] == a[j]:
                n = j - i + 1
                total += n * (n - 1) // 2
                break
            x, y = a[i], a[j]
            ci = cj = 0
            while a[i] == x:
                ci += 1
                i += 1
            while a[j] == y:
                cj += 1
                j -= 1
            total += ci * cj
    return total
```
엣지 케이스 확인: [2,2,2], 4 는 세 위치 쌍이라 3. 값이 같으면 조합 공식으로 세고 바로 끝내요.
