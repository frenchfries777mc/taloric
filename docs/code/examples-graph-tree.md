# Taloric 코딩 자료: 풀이 예시 (그래프·격자·트리)

## 풀이 예시: 격자에서 가장 큰 영역의 칸 수 (상하좌우로만 이어짐)
문제: 0 과 1 로 된 격자에서 1 이 상하좌우로 이어진 영역 중 가장 큰 것의 칸 수를 돌려주는 max_area(grid). 1 이 없으면 0.
조건 먼저 정리해요:
1) 이어짐은 상하좌우 4방향뿐이에요(대각선은 이어진 게 아니에요)
2) 가장 큰 영역의 칸 수를 구해요(영역 개수가 아니에요)
3) 1 이 하나도 없으면 0
풀이: 1 을 만나면 DFS 로 이어진 칸을 모두 방문 표시하며 개수를 세요. 방문한 칸은 0 으로 바꿔 두면 별도 집합이 필요 없어요. 입력을 바꾸지 않으려고 복사해서 써요.
```python
def max_area(grid):
    g = [row[:] for row in grid]
    n, m = len(g), len(g[0]) if g else 0
    best = 0
    for i in range(n):
        for j in range(m):
            if g[i][j] == 1:
                st, cnt = [(i, j)], 0
                g[i][j] = 0
                while st:
                    r, c = st.pop()
                    cnt += 1
                    for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        a, b = r + dr, c + dc
                        if 0 <= a < n and 0 <= b < m and g[a][b] == 1:
                            g[a][b] = 0
                            st.append((a, b))
                best = max(best, cnt)
    return best
```
엣지 케이스 확인: [[1,0],[0,1]] 는 대각선이라 이어지지 않아서 최대 1. 빈 격자는 m 을 구할 때 오류가 안 나게 처리해요.

## 풀이 예시: 대각선(8방향)으로도 움직일 때 미로 최단 거리
문제: 0 은 빈 칸, 1 은 벽인 격자에서 왼쪽 위에서 오른쪽 아래까지 가는 가장 적은 이동 횟수를 돌려주는 shortest_8(grid). 상하좌우뿐 아니라 대각선 4방향으로도 한 칸 이동할 수 있고, 갈 수 없으면 -1.
조건 먼저 정리해요:
1) 이동은 8방향이고 대각선 한 칸도 이동 1 번이에요
2) 벽 칸으로는 못 가요
3) 시작 또는 도착이 벽이면 -1
4) 시작=도착(1×1 빈 칸)이면 0
풀이: BFS 에서 방향 목록을 8개로 늘려요. 거리는 이동 횟수라서 가중치가 모두 1 이에요. 큐에 넣을 때 방문 표시를 해요.
```python
from collections import deque
def shortest_8(grid):
    n, m = len(grid), len(grid[0])
    if grid[0][0] or grid[n - 1][m - 1]:
        return -1
    q = deque([(0, 0, 0)])
    seen = {(0, 0)}
    dirs = [(a, b) for a in (-1, 0, 1) for b in (-1, 0, 1) if (a, b) != (0, 0)]
    while q:
        r, c, d = q.popleft()
        if (r, c) == (n - 1, m - 1):
            return d
        for dr, dc in dirs:
            a, b = r + dr, c + dc
            if 0 <= a < n and 0 <= b < m and not grid[a][b] and (a, b) not in seen:
                seen.add((a, b))
                q.append((a, b, d + 1))
    return -1
```
엣지 케이스 확인: [[0,1],[1,0]] 은 상하좌우로는 못 가지만 대각선 한 번이라 1. 4방향 문제와 방향 개수만 달라요.

## 풀이 예시: 여러 곳에서 동시에 퍼지는 BFS (썩은 토마토)
문제: 격자에서 0 은 빈 칸, 1 은 신선한 토마토, 2 는 썩은 토마토예요. 매 분마다 썩은 토마토가 상하좌우의 신선한 토마토를 썩게 해요. 모두 썩는 데 걸리는 분을 돌려주고, 모두 썩을 수 없으면 -1, 처음부터 신선한 토마토가 없으면 0 을 돌려주는 rot_time(grid).
조건 먼저 정리해요:
1) 출발점이 여러 개라 처음에 모두 큐에 넣어요
2) 빈 칸(0)은 전달되지 않아요
3) 썩을 수 없는 토마토가 남으면 -1
4) 신선한 토마토가 없으면 0
풀이: 썩은 토마토를 모두 큐에 넣고 층(분) 단위로 BFS 해요. 신선한 토마토 개수를 세어 두었다가 끝에 0 이면 걸린 분을, 남아 있으면 -1 을 돌려줘요.
```python
from collections import deque
def rot_time(grid):
    n, m = len(grid), len(grid[0])
    q = deque((i, j) for i in range(n) for j in range(m) if grid[i][j] == 2)
    fresh = sum(row.count(1) for row in grid)
    g = [row[:] for row in grid]
    t = 0
    while q and fresh:
        for _ in range(len(q)):
            r, c = q.popleft()
            for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                a, b = r + dr, c + dc
                if 0 <= a < n and 0 <= b < m and g[a][b] == 1:
                    g[a][b] = 2
                    fresh -= 1
                    q.append((a, b))
        t += 1
    return t if fresh == 0 else -1
```
엣지 케이스 확인: 신선한 토마토가 처음부터 없으면 while 이 돌지 않아 0. 썩은 게 하나도 없는데 신선한 게 있으면 -1.

## 풀이 예시: 무방향 그래프의 연결 요소 개수
문제: 정점 0..n-1 과 무방향 간선 목록 edges 가 주어질 때 연결 요소(서로 오갈 수 있는 정점 묶음)의 개수를 돌려주는 components(n, edges).
조건 먼저 정리해요:
1) 간선이 없는 정점도 하나의 연결 요소예요
2) 간선은 양방향이에요
3) n=0 이면 0
풀이: 유니온 파인드로 간선마다 두 집합을 합치고, 합치기에 성공할 때마다 요소 수를 하나씩 줄여요. 처음 요소 수는 n 이에요.
```python
def components(n, edges):
    p = list(range(n))
    def find(x):
        while p[x] != x:
            p[x] = p[p[x]]
            x = p[x]
        return x
    cnt = n
    for a, b in edges:
        ra, rb = find(a), find(b)
        if ra != rb:
            p[ra] = rb
            cnt -= 1
    return cnt
```
엣지 케이스 확인: 같은 간선이 두 번 와도 이미 합쳐졌다면 개수를 줄이지 않아요.

## 풀이 예시: 무방향 그래프에 사이클이 있는지
문제: 정점 0..n-1 과 무방향 간선 목록으로 사이클이 있으면 True 인 has_cycle(n, edges). 같은 두 정점 사이의 간선이 두 번 있으면 사이클로 봐요.
조건 먼저 정리해요:
1) 무방향이라 (a,b) 와 (b,a) 는 같은 간선이에요
2) 같은 간선이 중복으로 들어오면 길이 2 의 사이클이에요
3) 자기 자신으로의 간선 (a,a) 도 사이클
풀이: 유니온 파인드에서 간선의 두 끝이 이미 같은 집합이면 사이클이에요. 중복 간선과 자기 간선도 자연스럽게 걸려요.
```python
def has_cycle(n, edges):
    p = list(range(n))
    def find(x):
        while p[x] != x:
            p[x] = p[p[x]]
            x = p[x]
        return x
    for a, b in edges:
        ra, rb = find(a), find(b)
        if ra == rb:
            return True
        p[ra] = rb
    return False
```
엣지 케이스 확인: (0,1),(1,0) 은 같은 간선이 두 번이라 사이클이에요. 트리는 간선이 n-1 개예요.

## 풀이 예시: 방향 그래프에 사이클이 있는지 (수강 가능 여부)
문제: 과목 0..n-1 과 (a, b) = "b 를 먼저 들어야 a 를 들을 수 있음" 목록 prereq 가 주어질 때 모든 과목을 들을 수 있으면 True 인 can_finish(n, prereq).
조건 먼저 정리해요:
1) (a,b) 는 b → a 방향이에요
2) 사이클이 있으면 False
3) 선수 과목이 없으면 True
풀이: 진입 차수를 세어 0 인 과목부터 큐에 넣어 꺼내며 이웃의 진입 차수를 줄여요. 처리한 과목 수가 n 이면 사이클이 없는 거예요.
```python
from collections import deque
def can_finish(n, prereq):
    adj = [[] for _ in range(n)]
    indeg = [0] * n
    for a, b in prereq:
        adj[b].append(a)
        indeg[a] += 1
    q = deque(i for i in range(n) if indeg[i] == 0)
    done = 0
    while q:
        x = q.popleft()
        done += 1
        for y in adj[x]:
            indeg[y] -= 1
            if indeg[y] == 0:
                q.append(y)
    return done == n
```
엣지 케이스 확인: (a,b) 의 방향을 거꾸로 읽으면 순서가 뒤집혀요. 자기 자신을 선수로 하면 사이클이에요.

## 풀이 예시: 이분 그래프인지 확인 (두 색으로 칠하기)
문제: 무방향 그래프의 정점 0..n-1 을 인접한 정점끼리 다른 색이 되도록 두 색으로 칠할 수 있으면 True 인 is_bipartite(n, edges). 그래프가 여러 덩어리로 끊겨 있을 수 있어요.
조건 먼저 정리해요:
1) 끊긴 덩어리마다 따로 검사해야 해요
2) 자기 자신으로의 간선이 있으면 False
3) 홀수 길이 사이클이 있으면 False
풀이: 아직 색이 없는 정점에서 BFS 를 시작해 이웃에 반대 색을 칠하고, 이웃이 이미 같은 색이면 False 예요. 모든 정점에서 반복해요.
```python
from collections import deque
def is_bipartite(n, edges):
    adj = [[] for _ in range(n)]
    for a, b in edges:
        adj[a].append(b)
        adj[b].append(a)
    color = [-1] * n
    for s in range(n):
        if color[s] != -1:
            continue
        color[s] = 0
        q = deque([s])
        while q:
            x = q.popleft()
            for y in adj[x]:
                if color[y] == -1:
                    color[y] = color[x] ^ 1
                    q.append(y)
                elif color[y] == color[x]:
                    return False
    return True
```
엣지 케이스 확인: 정점 0 에서만 BFS 를 하면 따로 떨어진 덩어리를 놓쳐요. 모든 정점을 시작점 후보로 돌려요.

## 풀이 예시: 가중치 그래프의 최단 거리 (다익스트라)
문제: 정점 0..n-1 과 방향 간선 (a, b, w) (w >= 0) 가 주어질 때 정점 0 에서 모든 정점까지의 최단 거리 리스트를 돌려주는 dijkstra(n, edges). 갈 수 없는 정점은 -1.
조건 먼저 정리해요:
1) 간선은 방향이 있어요(a→b)
2) 가중치는 0 이상이라 다익스트라가 맞아요
3) 도달 불가는 -1
4) 같은 두 정점 사이 간선이 여러 개일 수 있어요
풀이: 최소 힙에 (거리, 정점) 을 넣고 꺼낼 때, 이미 더 짧은 거리가 확정돼 있으면 건너뛰어요. 이웃의 거리를 줄일 수 있으면 갱신해 힙에 넣어요.
```python
import heapq
def dijkstra(n, edges):
    adj = [[] for _ in range(n)]
    for a, b, w in edges:
        adj[a].append((b, w))
    INF = float("inf")
    dist = [INF] * n
    dist[0] = 0
    h = [(0, 0)]
    while h:
        d, x = heapq.heappop(h)
        if d > dist[x]:
            continue
        for y, w in adj[x]:
            if d + w < dist[y]:
                dist[y] = d + w
                heapq.heappush(h, (dist[y], y))
    return [d if d != INF else -1 for d in dist]
```
엣지 케이스 확인: 간선이 방향이라 (1,0) 이 있어도 0 에서 못 가요. 같은 간선이 여러 개면 가장 짧은 것이 선택돼요.

## 풀이 예시: 단어 사다리: 한 글자씩 바꿔 목표 단어까지 최소 변환 횟수
문제: 시작 단어 begin 에서 목표 단어 end 까지 한 번에 글자 하나만 바꿔서 가요. 바꾼 결과는 반드시 사전 words 에 있어야 해요(begin 은 없어도 됨). 최소 변환 횟수를 돌려주고 불가능하면 -1 을 돌려주는 ladder(begin, end, words).
조건 먼저 정리해요:
1) 한 번에 정확히 한 글자만 달라야 해요
2) 중간 단어는 모두 사전에 있어야 해요
3) begin 이 end 와 같으면 0 이에요
4) end 가 사전에 없으면 -1
풀이: BFS 로 거리를 세요. 단어마다 글자 하나를 "*" 로 바꾼 패턴(h*t)을 키로 이웃을 묶어 두면 비교가 빨라요.
```python
from collections import deque, defaultdict
def ladder(begin, end, words):
    ws = set(words)
    if begin == end:
        return 0
    if end not in ws:
        return -1
    q = deque([(begin, 0)])
    seen = {begin}
    while q:
        w, d = q.popleft()
        for i in range(len(w)):
            for ch in "abcdefghijklmnopqrstuvwxyz":
                nw = w[:i] + ch + w[i + 1:]
                if nw == end:
                    return d + 1
                if nw in ws and nw not in seen:
                    seen.add(nw)
                    q.append((nw, d + 1))
    return -1
```
엣지 케이스 확인: 횟수는 단어 개수가 아니라 변환 횟수예요. end 가 사전에 없으면 도달할 수 없어요.

## 풀이 예시: 이진 트리의 최대 깊이와 리프 개수
문제: 이진 트리를 (값, 왼쪽, 오른쪽) 튜플로 표현해요(자식이 없으면 None). 깊이(루트만 있으면 1)와 리프 개수를 (깊이, 리프 수) 로 돌려주는 tree_stats(t). 빈 트리는 (0, 0).
조건 먼저 정리해요:
1) 루트만 있는 트리의 깊이는 1
2) 리프는 자식이 둘 다 None 인 노드
3) 빈 트리(None)는 (0, 0)
풀이: 재귀로 왼쪽과 오른쪽 결과를 구해 깊이는 1 + max, 리프 수는 합으로 계산해요. 자식이 둘 다 없는 노드는 리프 1 로 처리해요.
```python
def tree_stats(t):
    if t is None:
        return (0, 0)
    _, l, r = t
    if l is None and r is None:
        return (1, 1)
    dl, ll = tree_stats(l)
    dr, lr = tree_stats(r)
    return (1 + max(dl, dr), ll + lr)
```
엣지 케이스 확인: 자식이 하나만 있는 노드는 리프가 아니에요. 빈 트리와 단일 노드를 구분해요.

## 풀이 예시: 이진 트리를 레벨(층)별로 묶어 돌려주기
문제: (값, 왼쪽, 오른쪽) 튜플 트리를 위에서 아래, 왼쪽에서 오른쪽 순서로 층마다 값 리스트로 묶어 돌려주는 levels(t). 빈 트리는 [].
조건 먼저 정리해요:
1) 층마다 리스트를 따로 만들어요
2) 같은 층에서는 왼쪽 자식 값이 먼저
3) 빈 트리는 빈 리스트(빈 층을 넣지 않아요)
풀이: BFS 큐를 쓰되 한 층의 크기 len(q) 만큼 꺼내서 한 리스트로 묶어요.
```python
from collections import deque
def levels(t):
    if t is None:
        return []
    out, q = [], deque([t])
    while q:
        row = []
        for _ in range(len(q)):
            v, l, r = q.popleft()
            row.append(v)
            if l: q.append(l)
            if r: q.append(r)
        out.append(row)
    return out
```
엣지 케이스 확인: 층 경계를 알려면 "현재 큐 길이"를 먼저 고정해야 해요.

## 풀이 예시: 트리에서 루트부터 리프까지 합이 target 인 경로가 있는지
문제: (값, 왼쪽, 오른쪽) 튜플 트리에서 루트에서 리프까지의 값 합이 target 인 경로가 있으면 True 인 has_path_sum(t, target). 값은 음수일 수 있어요. 빈 트리는 False.
조건 먼저 정리해요:
1) 경로는 반드시 루트에서 시작해 "리프"에서 끝나요(중간 노드에서 끝나면 안 돼요)
2) 값에 음수가 있을 수 있어서 합이 넘으면 멈추는 가지치기를 하면 안 돼요
3) 빈 트리는 False
풀이: 재귀로 내려가며 target 에서 현재 값을 빼요. 리프(자식 없음)에 도착했을 때 남은 값이 0 인지 확인해요.
```python
def has_path_sum(t, target):
    if t is None:
        return False
    v, l, r = t
    if l is None and r is None:
        return target == v
    return has_path_sum(l, target - v) or has_path_sum(r, target - v)
```
엣지 케이스 확인: (5,(4),None) 에서 5 는 리프가 아니라서 합 5 로 끝나는 경로가 아니에요(자식 4 가 있음).

## 풀이 예시: 이진 탐색 트리가 올바른지 검사
문제: (값, 왼쪽, 오른쪽) 튜플 트리가 이진 탐색 트리(왼쪽 서브트리 전부 < 루트 < 오른쪽 서브트리 전부, 같은 값 금지)이면 True 인 is_bst(t). 빈 트리는 True.
조건 먼저 정리해요:
1) 부모 바로 아래만이 아니라 서브트리 전체가 조건을 지켜야 해요
2) 같은 값은 허용하지 않아요
3) 빈 트리는 True
풀이: 재귀로 내려가며 허용 범위 (lo, hi) 를 넘겨요. 왼쪽으로 가면 hi 가 루트 값이 되고 오른쪽으로 가면 lo 가 루트 값이 돼요. 값이 범위 밖이면 False.
```python
def is_bst(t, lo=float("-inf"), hi=float("inf")):
    if t is None:
        return True
    v, l, r = t
    if not (lo < v < hi):
        return False
    return is_bst(l, lo, v) and is_bst(r, v, hi)
```
엣지 케이스 확인: (10,(5,None,15),None) 는 15 가 5 의 오른쪽이라 5 에는 맞지만 10 의 왼쪽 서브트리에 있어서 False 예요.

## 풀이 예시: 최소 신장 트리의 총 비용 (크루스칼)
문제: 정점 0..n-1 과 가중치 간선 (a, b, w) 가 주어질 때 모든 정점을 잇는 최소 비용을 돌려주는 mst_cost(n, edges). 모두 이을 수 없으면 -1.
조건 먼저 정리해요:
1) 간선은 양방향이에요
2) n-1 개 간선으로 모든 정점이 이어져야 해요
3) 이어지지 않으면 -1
4) n=1 이면 0
풀이: 간선을 가중치 순으로 정렬하고 유니온 파인드로 사이클을 만들지 않는 간선만 고르며 비용을 더해요. 고른 간선이 n-1 개가 아니면 -1.
```python
def mst_cost(n, edges):
    p = list(range(n))
    def find(x):
        while p[x] != x:
            p[x] = p[p[x]]
            x = p[x]
        return x
    total = used = 0
    for a, b, w in sorted(edges, key=lambda e: e[2]):
        ra, rb = find(a), find(b)
        if ra != rb:
            p[ra] = rb
            total += w
            used += 1
    return total if used == n - 1 else -1
```
엣지 케이스 확인: 고른 간선 수가 n-1 인지 확인해야 이어지지 않는 경우를 -1 로 잡아요.

## 풀이 예시: 트라이(접두사 트리)로 접두사로 시작하는 단어 개수 세기
문제: insert(word) 로 단어를 넣고 count_prefix(p) 로 p 로 시작하는 단어(중복 삽입은 각각 센다)의 개수를 돌려주는 클래스 Trie 를 만들어요.
조건 먼저 정리해요:
1) 같은 단어를 두 번 넣으면 두 번 세요
2) 접두사 p 가 빈 문자열이면 지금까지 넣은 전체 개수
3) 단어 자신도 접두사로 시작하는 단어예요
풀이: 노드마다 자식 딕셔너리와 "여기를 지난 단어 수" pass 를 두어요. insert 때 지나는 노드마다 pass 를 올리고, count_prefix 는 접두사 끝 노드의 pass 를 돌려줘요.
```python
class Trie:
    def __init__(self):
        self.root = {"n": 0, "c": {}}
    def insert(self, word):
        node = self.root
        node["n"] += 1
        for ch in word:
            node = node["c"].setdefault(ch, {"n": 0, "c": {}})
            node["n"] += 1
    def count_prefix(self, p):
        node = self.root
        for ch in p:
            if ch not in node["c"]:
                return 0
            node = node["c"][ch]
        return node["n"]
```
엣지 케이스 확인: 빈 접두사는 루트의 개수(전체 삽입 수)를 돌려줘요. 없는 접두사는 0.

## 풀이 예시: 열쇠가 필요한 문이 있는 미로 (상태에 열쇠 포함 BFS)
문제: 격자 문자열 리스트 grid 에서 "S" 시작, "E" 도착, "#" 벽, "." 빈 칸, 소문자 a-d 는 열쇠(밟으면 얻음), 대문자 A-D 는 같은 알파벳 열쇠가 있어야 지나갈 수 있는 문이에요. 상하좌우로 움직일 때 S 에서 E 까지 최소 이동 횟수를 돌려주는 key_maze(grid). 갈 수 없으면 -1.
조건 먼저 정리해요:
1) 열쇠는 한 번 얻으면 계속 가져요
2) 열쇠가 없는 문과 벽으로는 못 가요
3) 같은 칸이라도 가진 열쇠가 다르면 다른 상태예요
4) 이동은 상하좌우 4방향
풀이: 방문 기록을 (행, 열, 열쇠 비트마스크) 로 해요. 열쇠 a~d 를 비트 4 개로 표시하고 열쇠 칸에 들어가면 마스크에 비트를 켜요.
```python
from collections import deque
def key_maze(grid):
    n, m = len(grid), len(grid[0])
    for i in range(n):
        for j in range(m):
            if grid[i][j] == "S":
                sr, sc = i, j
    q = deque([(sr, sc, 0, 0)])
    seen = {(sr, sc, 0)}
    while q:
        r, c, k, d = q.popleft()
        if grid[r][c] == "E":
            return d
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            a, b = r + dr, c + dc
            if not (0 <= a < n and 0 <= b < m):
                continue
            ch = grid[a][b]
            if ch == "#":
                continue
            if "A" <= ch <= "D" and not (k >> (ord(ch) - 65)) & 1:
                continue
            nk = k | (1 << (ord(ch) - 97)) if "a" <= ch <= "d" else k
            if (a, b, nk) not in seen:
                seen.add((a, b, nk))
                q.append((a, b, nk, d + 1))
    return -1
```
엣지 케이스 확인: 열쇠를 얻기 전과 후는 같은 칸이라도 다른 상태라서 방문 집합에 열쇠 마스크를 넣어요. 도착 글자 E 와 겹치지 않게 문은 A~D 만 써요(A~F 로 하면 E 가 문으로 읽혀요).
