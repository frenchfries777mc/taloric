# Taloric 코딩 자료: 풀이 예시 (재귀·백트래킹·DP)

## 풀이 예시: 부분집합 모두 만들기 (크기 순, 같은 크기면 사전순)
문제: 서로 다른 정수 리스트 a 의 모든 부분집합을 돌려주는 subsets(a). 원소는 입력 순서를 유지하고, 부분집합들은 크기가 작은 것부터, 크기가 같으면 입력 순서 기준 사전순으로 돌려줘요.
조건 먼저 정리해요:
1) 빈 집합과 전체 집합도 포함이에요
2) 각 부분집합 안의 순서는 입력 순서
3) 결과 순서가 정해져 있어요(크기 → 사전순)
풀이: itertools.combinations 를 크기 0 부터 n 까지 차례로 돌리면 정확히 그 순서로 나와요.
```python
from itertools import combinations
def subsets(a):
    return [list(c) for r in range(len(a) + 1) for c in combinations(a, r)]
```
엣지 케이스 확인: 빈 리스트의 부분집합은 [[]] 하나예요(빈 결과가 아니에요).

## 풀이 예시: 중복이 있는 리스트의 순열 (중복 제거, 사전순)
문제: 중복 값이 있을 수 있는 정수 리스트 a 의 서로 다른 순열을 사전순으로 돌려주는 unique_perms(a).
조건 먼저 정리해요:
1) 같은 값이 여러 개여도 같은 순열을 두 번 만들면 안 돼요
2) 결과는 사전순(리스트 비교)
3) 빈 리스트는 [[]]
풀이: 먼저 정렬하고 백트래킹해요. 같은 깊이에서 이전과 같은 값을 다시 고르지 않으면 중복이 사라져요.
```python
def unique_perms(a):
    a = sorted(a)
    used = [False] * len(a)
    cur, out = [], []
    def go():
        if len(cur) == len(a):
            out.append(cur[:])
            return
        prev = None
        for i in range(len(a)):
            if used[i] or a[i] == prev:
                continue
            prev = a[i]
            used[i] = True
            cur.append(a[i])
            go()
            cur.pop()
            used[i] = False
    go()
    return out
```
엣지 케이스 확인: 정렬 후 "같은 깊이에서 직전과 같은 값 건너뛰기"가 중복 제거의 핵심이에요.

## 풀이 예시: 합이 target 인 조합 찾기 (같은 숫자 여러 번 사용 가능)
문제: 서로 다른 양의 정수 리스트 nums 로 합이 target 이 되는 모든 조합을 돌려주는 combo_sum(nums, target). 같은 숫자를 여러 번 써도 돼요. 순서만 다른 조합은 같은 것으로 봐요.
조건 먼저 정리해요:
1) 같은 숫자를 무제한 재사용
2) [2,3] 과 [3,2] 는 같은 조합이라 한 번만
3) 결과는 사전순(조합 안은 오름차순)
풀이: 오름차순 정렬 후 시작 인덱스 start 를 넘겨서 같거나 뒤쪽 숫자만 고르게 해요. 재사용이라 재귀 때 start 를 i 로 유지해요.
```python
def combo_sum(nums, target):
    nums = sorted(nums)
    out, cur = [], []
    def go(start, rem):
        if rem == 0:
            out.append(cur[:])
            return
        for i in range(start, len(nums)):
            if nums[i] > rem:
                break
            cur.append(nums[i])
            go(i, rem - nums[i])
            cur.pop()
    go(0, target)
    return out
```
엣지 케이스 확인: target 0 은 빈 조합 하나가 답이에요. 정렬돼 있어서 큰 수를 만나면 break 해요.

## 풀이 예시: N-Queens 해의 개수
문제: n×n 체스판에 퀸 n개를 서로 공격하지 않게(같은 행, 열, 대각선 금지) 놓는 방법의 수를 돌려주는 queens(n).
조건 먼저 정리해요:
1) 가로, 세로뿐 아니라 두 대각선도 금지예요
2) 한 행에 하나씩 놓는 방식으로 줄여요
3) n=1 이면 1
풀이: 행마다 열을 고르며 사용한 열, 대각선(r-c), 반대 대각선(r+c) 을 집합으로 기록해요. 놓을 수 없으면 가지치기해요.
```python
def queens(n):
    cols, d1, d2 = set(), set(), set()
    def go(r):
        if r == n:
            return 1
        t = 0
        for c in range(n):
            if c in cols or r - c in d1 or r + c in d2:
                continue
            cols.add(c); d1.add(r - c); d2.add(r + c)
            t += go(r + 1)
            cols.discard(c); d1.discard(r - c); d2.discard(r + c)
        return t
    return go(0)
```
엣지 케이스 확인: n=2, 3 은 해가 0 개예요. 되돌릴 때 세 집합 모두에서 빼야 해요.

## 풀이 예시: 괄호 쌍 n개로 만들 수 있는 올바른 문자열 모두 (사전순)
문제: 여는 괄호와 닫는 괄호 n 쌍으로 만들 수 있는 올바른 괄호 문자열을 모두, 사전순으로 돌려주는 gen_parens(n). 사전순에서 "(" 가 ")" 보다 앞이에요.
조건 먼저 정리해요:
1) 항상 올바른 괄호열만 만들어요
2) "(" 가 먼저인 순서가 사전순이에요
3) n=0 이면 [""]
풀이: 여는 개수 o 와 닫는 개수 c 를 세요. o < n 이면 "(" 를, c < o 이면 ")" 를 붙이며 재귀해요. "(" 를 먼저 시도하면 사전순이 돼요.
```python
def gen_parens(n):
    out = []
    def go(s, o, c):
        if len(s) == 2 * n:
            out.append(s)
            return
        if o < n:
            go(s + "(", o + 1, c)
        if c < o:
            go(s + ")", o, c + 1)
    go("", 0, 0)
    return out
```
엣지 케이스 확인: 닫는 괄호는 열린 것보다 많아질 수 없어서 c < o 일 때만 붙여요.

## 풀이 예시: 스도쿠 한 칸에 놓을 수 있는 숫자 후보
문제: 9×9 스도쿠 board(0 은 빈 칸)와 칸 (r, c) 가 주어질 때 그 칸에 놓을 수 있는 숫자를 오름차순 리스트로 돌려주는 candidates(board, r, c).
조건 먼저 정리해요:
1) 같은 행, 같은 열, 같은 3×3 상자에 이미 있는 숫자는 못 써요
2) 칸이 이미 채워져 있어도 "다른 칸들 기준" 후보를 계산해요(자기 칸 값은 제외하지 않아도 돼요)
3) 후보는 1~9 중에서
풀이: 행, 열, 상자(시작 (r//3*3, c//3*3) 에서 3×3)의 숫자를 한 집합에 모아 1~9 에서 빼요.
```python
def candidates(board, r, c):
    used = set(board[r]) | {board[i][c] for i in range(9)}
    br, bc = r // 3 * 3, c // 3 * 3
    for i in range(br, br + 3):
        for j in range(bc, bc + 3):
            used.add(board[i][j])
    return [d for d in range(1, 10) if d not in used]
```
엣지 케이스 확인: 상자는 행과 열을 각각 3 으로 나눈 몫으로 정해요. 0 은 숫자가 아니라 빈 칸 표시라 후보에서 따로 처리할 필요가 없어요.

## 풀이 예시: 집 털기: 인접한 집은 같이 못 털 때 최대 금액 (DP)
문제: 일렬로 놓인 집의 돈 리스트 a 에서 인접한 두 집은 같이 털 수 없을 때 얻는 최대 금액을 돌려주는 rob(a).
조건 먼저 정리해요:
1) 바로 옆집을 같이 털면 안 돼요
2) 돈은 0 이상이에요
3) 집이 없으면 0
풀이: dp 를 두 변수로 줄여요. 지금 집을 털면 (전전 집까지 최대 + 지금), 안 털면 (직전 집까지 최대) 중 큰 값이에요.
```python
def rob(a):
    prev2 = prev1 = 0
    for x in a:
        prev2, prev1 = prev1, max(prev1, prev2 + x)
    return prev1
```
엣지 케이스 확인: [2,1,1,2] 는 양 끝 집을 털어 4 예요. 인접만 막지 "한 칸 건너" 규칙이 아니에요.

## 풀이 예시: 원형으로 놓인 집 털기 (처음과 마지막도 인접)
문제: 집이 원형으로 놓여 첫 집과 마지막 집도 서로 인접해요. 인접한 집을 같이 털 수 없을 때 최대 금액을 돌려주는 rob_circle(a).
조건 먼저 정리해요:
1) 첫 집과 마지막 집도 같이 못 털어요
2) 집이 하나면 그 집만 털 수 있어요
3) 선형 버전(rob)을 재사용해요
풀이: "첫 집을 뺀 경우"와 "마지막 집을 뺀 경우" 두 번 선형 문제를 풀어 큰 값을 골라요. 집이 하나일 때는 따로 처리해요.
```python
def rob_circle(a):
    def lin(b):
        p2 = p1 = 0
        for x in b:
            p2, p1 = p1, max(p1, p2 + x)
        return p1
    if len(a) == 1:
        return a[0]
    return max(lin(a[1:]), lin(a[:-1]))
```
엣지 케이스 확인: [2,3,2] 는 양 끝이 인접이라 2+2 가 안 돼서 3. 집 하나는 a[1:] 와 a[:-1] 이 빈 리스트가 되므로 따로 처리해요.

## 풀이 예시: 가장 큰 연속 부분합 (최소 한 개 포함)
문제: 정수 리스트에서 비어 있지 않은 연속 부분 배열의 합 중 최댓값을 돌려주는 max_subarray(a).
조건 먼저 정리해요:
1) 반드시 한 개 이상 골라야 해요(빈 구간 합 0 은 불가)
2) 모두 음수면 가장 큰 음수가 답이에요
3) 연속된 구간이에요
풀이: 지금까지의 "끝이 현재 위치인 최대 합" cur 를 max(x, cur+x) 로 갱신하고 전체 최댓값을 따로 기록해요. 초기값은 0 이 아니라 첫 원소예요.
```python
def max_subarray(a):
    best = cur = a[0]
    for x in a[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best
```
엣지 케이스 확인: 모두 음수일 때 초기값을 0 으로 두면 0 이 나와서 틀려요. 첫 원소로 시작해요.

## 풀이 예시: 두 문자열의 가장 긴 공통 부분 수열(LCS) 길이
문제: 문자열 a, b 의 가장 긴 공통 부분 수열의 길이를 돌려주는 lcs(a, b). 부분 수열은 순서만 유지하면 돼요(연속 아님).
조건 먼저 정리해요:
1) "부분 문자열(연속)" 이 아니라 "부분 수열" 이에요
2) 한쪽이 비어 있으면 0
3) 글자가 같으면 대각선 +1, 다르면 위/왼쪽 중 큰 값
풀이: dp[i][j] = a 앞 i글자와 b 앞 j글자의 LCS 길이로 정의해요. 점화식을 쓰고 (n+1)×(m+1) 표를 0 으로 시작해요.
```python
def lcs(a, b):
    dp = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            if a[i - 1] == b[j - 1]:
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])
    return dp[-1][-1]
```
엣지 케이스 확인: 표의 0 행과 0 열이 "빈 문자열" 이라서 한쪽이 비면 0 이에요.

## 풀이 예시: 편집 거리 (삽입, 삭제, 교체 각 1)
문제: 문자열 a 를 b 로 바꾸는 데 필요한 삽입, 삭제, 교체의 최소 횟수를 돌려주는 edit_distance(a, b).
조건 먼저 정리해요:
1) 세 연산의 비용이 모두 1
2) 한쪽이 비면 다른 쪽 길이
3) 교체는 글자가 다를 때만 비용 1
풀이: dp[i][j] = a 앞 i글자를 b 앞 j글자로 바꾸는 최소 비용이에요. 첫 행, 첫 열은 i, j 로 채우고 나머지는 세 연산 중 최솟값이에요.
```python
def edit_distance(a, b):
    n, m = len(a), len(b)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        dp[i][0] = i
    for j in range(m + 1):
        dp[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            if a[i - 1] == b[j - 1]:
                dp[i][j] = dp[i - 1][j - 1]
            else:
                dp[i][j] = 1 + min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
    return dp[n][m]
```
엣지 케이스 확인: 빈 문자열에서 b 로 가는 비용이 len(b) 라서 첫 행 초기화를 빼먹으면 안 돼요.

## 풀이 예시: 동전으로 금액을 만드는 "방법의 수" (순서만 다른 건 같은 방법)
문제: 동전 종류 coins 로 amount 를 만드는 서로 다른 조합의 수를 돌려주는 count_ways(coins, amount). 동전 순서만 다른 것은 같은 방법이에요.
조건 먼저 정리해요:
1) 최소 개수가 아니라 방법의 "수"예요
2) [1,2] 와 [2,1] 은 같은 방법(조합)
3) amount 0 은 방법 1 가지(아무것도 안 쓰기)
풀이: 동전을 바깥 루프, 금액을 안쪽 루프로 돌리며 dp[x] += dp[x-동전] 해요. 순서를 바꾸면 순열을 세어 틀려요.
```python
def count_ways(coins, amount):
    dp = [1] + [0] * amount
    for c in coins:
        for x in range(c, amount + 1):
            dp[x] += dp[x - c]
    return dp[amount]
```
엣지 케이스 확인: [1,2], 3 은 {1,1,1} 과 {1,2} 두 가지예요(순열로 세면 3).

## 풀이 예시: 무한 배낭: 같은 물건을 여러 번 넣을 때 최대 가치
문제: 물건 (무게, 가치) 리스트와 용량 cap 이 주어질 때 같은 물건을 여러 번 넣을 수 있다면 얻는 최대 가치를 돌려주는 unbounded_knapsack(items, cap).
조건 먼저 정리해요:
1) 각 물건은 개수 제한이 없어요(0/1 이 아니에요)
2) 가방을 꼭 채울 필요는 없어요
3) 무게 0 이하 물건은 없다고 가정
풀이: dp[c] = 용량 c 에서 최대 가치. 용량을 작은 쪽에서 큰 쪽으로(오름차순) 돌려야 같은 물건이 여러 번 쓰여요.
```python
def unbounded_knapsack(items, cap):
    dp = [0] * (cap + 1)
    for c in range(1, cap + 1):
        for w, v in items:
            if w <= c:
                dp[c] = max(dp[c], dp[c - w] + v)
    return dp[cap]
```
엣지 케이스 확인: 0/1 배낭과 달리 용량 루프를 오름차순으로 돌려요. 용량이 모자라 하나도 못 넣으면 0.

## 풀이 예시: 격자 왼쪽 위에서 오른쪽 아래까지 경로 수 (장애물 있음, 오른쪽/아래만)
문제: 0 은 빈 칸, 1 은 장애물인 격자에서 왼쪽 위에서 오른쪽 아래까지 오른쪽 또는 아래로만 가는 서로 다른 경로의 수를 돌려주는 count_paths(grid). 시작이나 도착이 장애물이면 0.
조건 먼저 정리해요:
1) 이동은 오른쪽과 아래 두 방향뿐이에요(대각선, 위, 왼쪽 불가)
2) 장애물 칸은 지나갈 수 없어요
3) 시작 또는 도착 칸이 장애물이면 0
풀이: dp[r][c] = 그 칸에 오는 경로 수. 장애물이면 0, 아니면 위쪽 칸과 왼쪽 칸의 합이에요. 시작 칸은 1.
```python
def count_paths(grid):
    n, m = len(grid), len(grid[0])
    if grid[0][0] or grid[n - 1][m - 1]:
        return 0
    dp = [[0] * m for _ in range(n)]
    dp[0][0] = 1
    for r in range(n):
        for c in range(m):
            if grid[r][c]:
                dp[r][c] = 0
            elif (r, c) != (0, 0):
                dp[r][c] = (dp[r - 1][c] if r else 0) + (dp[r][c - 1] if c else 0)
    return dp[n - 1][m - 1]
```
엣지 케이스 확인: 1×1 빈 칸은 경로 1 개예요. r=0 이나 c=0 일 때 음수 인덱스로 반대편 값을 읽지 않게 조건을 달아요.

## 풀이 예시: 문자열을 사전 단어로 나눌 수 있는지 (단어 분리)
문제: 문자열 s 를 사전 words 의 단어들을 이어 붙여 만들 수 있으면 True 인 can_segment(s, words). 같은 단어를 여러 번 써도 돼요.
조건 먼저 정리해요:
1) 사전의 단어는 재사용 가능해요
2) s 전체를 빠짐없이 덮어야 해요
3) 빈 문자열은 True
풀이: dp[i] = 앞 i글자를 만들 수 있는가. dp[0]=True 이고, dp[j] 가 True 이면서 s[j:i] 가 사전에 있으면 dp[i]=True.
```python
def can_segment(s, words):
    ws = set(words)
    dp = [True] + [False] * len(s)
    for i in range(1, len(s) + 1):
        for j in range(i):
            if dp[j] and s[j:i] in ws:
                dp[i] = True
                break
    return dp[len(s)]
```
엣지 케이스 확인: 빈 문자열은 dp[0] 그대로 True. 사전이 비면 비어 있지 않은 s 는 False.

## 풀이 예시: 계단을 한 번에 1, 2, 3칸 중 정확히 하나씩 올라 n 칸 오르는 방법 수
문제: 한 걸음에 1칸, 2칸, 3칸 중 하나를 올라 정확히 n 칸 꼭대기에 도착하는 방법의 수를 돌려주는 stairs3(n). 걸음 순서가 다르면 다른 방법이에요.
조건 먼저 정리해요:
1) 정확히 n 칸에 도착해야 하고 넘어서면 안 돼요
2) 순서가 다르면 다른 방법(1+2 와 2+1 은 다름)
3) n=0 이면 1 가지
풀이: dp[i] = dp[i-1] + dp[i-2] + dp[i-3]. 음수 인덱스는 0 으로 보고 시작값은 dp[0]=1 이에요.
```python
def stairs3(n):
    dp = [0] * (n + 1)
    dp[0] = 1
    for i in range(1, n + 1):
        dp[i] = sum(dp[i - k] for k in (1, 2, 3) if i - k >= 0)
    return dp[n]
```
엣지 케이스 확인: n=3 은 1+1+1, 1+2, 2+1, 3 으로 4 가지예요.

## 풀이 예시: 가장 긴 팰린드롬 부분 수열의 길이
문제: 문자열 s 에서 글자를 지워서 만들 수 있는 가장 긴 회문(팰린드롬) 부분 수열의 길이를 돌려주는 lps(s). 연속일 필요는 없어요.
조건 먼저 정리해요:
1) 연속 부분 문자열이 아니라 부분 수열이에요
2) 빈 문자열은 0
3) 한 글자는 길이 1
풀이: s 와 뒤집은 s 의 LCS 길이가 곧 답이에요. 앞의 lcs 풀이를 그대로 써요.
```python
def lps(s):
    t = s[::-1]
    dp = [[0] * (len(s) + 1) for _ in range(len(s) + 1)]
    for i in range(1, len(s) + 1):
        for j in range(1, len(s) + 1):
            if s[i - 1] == t[j - 1]:
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])
    return dp[-1][-1]
```
엣지 케이스 확인: "bbbab" 는 b,b,b,b 네 개를 골라 "bbbb". 연속이 아니어도 되는 점을 확인해요.

## 풀이 예시: 정확히 k 번 이하로 주식을 사고팔아 얻는 최대 이익 (k 번 거래)
문제: 일별 가격 prices 에서 거래(매수 한 번과 그 뒤의 매도 한 번)를 최대 k 번까지 할 수 있을 때 얻는 최대 이익을 돌려주는 max_profit_k(prices, k). 동시에 두 주식을 보유할 수 없어요.
조건 먼저 정리해요:
1) "최대 k 번"이라 k 번을 다 안 써도 돼요
2) 매도하기 전에 다시 매수할 수 없어요
3) 이익이 없으면 0
풀이: hold[j] 는 j번째 거래의 매수 상태, sold[j] 는 매도 상태 최대 이익이에요. 가격마다 j 를 돌며 hold[j] = max(hold[j], sold[j-1]-p), sold[j] = max(sold[j], hold[j]+p) 로 갱신해요.
```python
def max_profit_k(prices, k):
    if not prices or k == 0:
        return 0
    hold = [float("-inf")] * (k + 1)
    sold = [0] * (k + 1)
    for p in prices:
        for j in range(1, k + 1):
            hold[j] = max(hold[j], sold[j - 1] - p)
            sold[j] = max(sold[j], hold[j] + p)
    return sold[k]
```
엣지 케이스 확인: 가격이 계속 내리면 0. 거래 횟수를 다 못 써도 sold[k] 가 이전 단계 값을 포함해서 맞아요.
