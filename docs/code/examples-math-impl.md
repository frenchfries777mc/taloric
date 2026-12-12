# Taloric 코딩 자료: 풀이 예시 (수학·구현·시뮬레이션)

## 풀이 예시: 두 수의 최대공약수와 최소공배수
문제: 양의 정수 a, b 의 최대공약수와 최소공배수를 (gcd, lcm) 으로 돌려주는 gcd_lcm(a, b).
조건 먼저 정리해요:
1) 둘 다 양의 정수예요
2) lcm = a*b // gcd 인데 곱하기 전에 나누면 큰 수에서 안전해요
3) 반환 순서는 (gcd, lcm)
풀이: 유클리드 호제법으로 gcd 를 구하고 lcm = a // gcd * b 로 계산해요.
```python
def gcd_lcm(a, b):
    x, y = a, b
    while y:
        x, y = y, x % y
    return (x, a // x * b)
```
엣지 케이스 확인: 서로소면 gcd 1, lcm 은 두 수의 곱이에요.

## 풀이 예시: 소수 판별과 n 이하 소수 목록 (에라토스테네스의 체)
문제: n 이하의 소수를 오름차순 리스트로 돌려주는 primes_upto(n). n 은 최대 10**6 이에요.
조건 먼저 정리해요:
1) 1 은 소수가 아니에요
2) n 이 2 미만이면 빈 리스트
3) n 이 10**6 이라 하나씩 나눠 보는 방법은 느려요
풀이: 불리언 배열을 만들고 p 가 소수면 p*p 부터 p 씩 건너뛰며 합성수로 표시해요. p*p > n 이면 멈춰요.
```python
def primes_upto(n):
    if n < 2:
        return []
    s = [True] * (n + 1)
    s[0] = s[1] = False
    p = 2
    while p * p <= n:
        if s[p]:
            for k in range(p * p, n + 1, p):
                s[k] = False
        p += 1
    return [i for i, v in enumerate(s) if v]
```
엣지 케이스 확인: n 이 소수일 때도 포함돼야 해서 배열 길이를 n+1 로 잡아요.

## 풀이 예시: 소인수분해 (소인수와 지수)
문제: 2 이상의 정수 n 을 소인수분해해 (소수, 지수) 쌍을 소수 오름차순 리스트로 돌려주는 factorize(n). 예: 12 → [(2,2),(3,1)].
조건 먼저 정리해요:
1) n 자신이 소수면 [(n,1)]
2) 지수까지 함께 돌려줘요
3) 제곱근까지만 나눠도 돼요
풀이: 2 부터 d*d <= n 인 동안 나눠 떨어지면 반복해서 나누며 지수를 세요. 끝나고 1 보다 큰 값이 남으면 그것이 마지막 소수예요.
```python
def factorize(n):
    out = []
    d = 2
    while d * d <= n:
        if n % d == 0:
            e = 0
            while n % d == 0:
                n //= d
                e += 1
            out.append((d, e))
        d += 1
    if n > 1:
        out.append((n, 1))
    return out
```
엣지 케이스 확인: 나눈 뒤 남은 큰 소수(예: 14 = 2 × 7 의 7)를 빼먹지 않아요.

## 풀이 예시: 진법 변환 (10진수를 2~16진법 문자열로)
문제: 0 이상의 정수 n 을 base(2~16) 진법 문자열로 바꾸는 to_base(n, base). 10 이상의 자릿수는 대문자 A-F 로 써요.
조건 먼저 정리해요:
1) n=0 이면 "0"
2) 대문자 A~F
3) 내장 함수 bin, hex 는 쓰지 않아요
풀이: n 을 base 로 나눈 나머지를 모으고 몫으로 계속 나눠요. 나머지는 거꾸로 읽어야 해요.
```python
def to_base(n, base):
    digits = "0123456789ABCDEF"
    if n == 0:
        return "0"
    out = []
    while n:
        n, r = divmod(n, base)
        out.append(digits[r])
    return "".join(reversed(out))
```
엣지 케이스 확인: 0 은 반복문이 한 번도 안 돌아서 빈 문자열이 되기 쉬워요. 먼저 처리해요.

## 풀이 예시: 각 자리 숫자의 합이 한 자리가 될 때까지 반복 (디지털 루트)
문제: 음이 아닌 정수 n 의 각 자리 숫자를 더하는 일을 한 자리가 될 때까지 반복한 결과를 돌려주는 digital_root(n).
조건 먼저 정리해요:
1) 0 은 0
2) 반복하는 횟수가 아니라 최종 한 자리 값이에요
3) n 은 매우 커도 돼요(파이썬 정수)
풀이: 문자열로 바꿔 자리 합을 구하고 10 이상이면 다시 합해요.
```python
def digital_root(n):
    while n >= 10:
        n = sum(int(c) for c in str(n))
    return n
```
엣지 케이스 확인: 9 의 배수는 항상 9 가 돼요(0 만 예외).

## 풀이 예시: 윤년 판별과 월의 일수
문제: 연도 y 와 월 m(1~12)이 주어지면 그 달의 일수를 돌려주는 days_in_month(y, m). 윤년은 4 의 배수이면서 100 의 배수가 아니거나, 400 의 배수예요.
조건 먼저 정리해요:
1) 윤년이면 2월이 29일
2) 100 의 배수는 400 의 배수일 때만 윤년(1900 은 평년, 2000 은 윤년)
3) 나머지 달은 고정
풀이: 30 일인 달 집합 {4,6,9,11} 과 2월을 따로 처리해요. 윤년 판정은 함수로 분리해요.
```python
def days_in_month(y, m):
    if m == 2:
        leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
        return 29 if leap else 28
    return 30 if m in (4, 6, 9, 11) else 31
```
엣지 케이스 확인: 1900 은 100 의 배수이지만 400 의 배수가 아니라서 평년이에요.

## 풀이 예시: 시각 문자열 두 개의 차이(분)
문제: "HH:MM" 형식의 시작 시각과 끝 시각 사이 경과 분을 돌려주는 minutes_between(a, b). 끝이 시작보다 이르면 다음 날 그 시각으로 봐요(자정을 넘김).
조건 먼저 정리해요:
1) 같은 시각이면 0 분이에요(24 시간이 아니에요)
2) 끝이 더 이르면 자정을 넘긴 것
3) 시각은 00:00~23:59
풀이: 각 시각을 분으로 바꿔 차이를 구하고 음수면 1440 을 더해요. 같은 시각은 차이 0 그대로예요.
```python
def minutes_between(a, b):
    def mins(t):
        h, m = t.split(":")
        return int(h) * 60 + int(m)
    d = mins(b) - mins(a)
    return d + 1440 if d < 0 else d
```
엣지 케이스 확인: "d <= 0" 으로 쓰면 같은 시각이 1440 분이 돼서 틀려요.

## 풀이 예시: 요일 구하기 (기준 날짜에서 날 수로 계산)
문제: 2024-01-01 은 월요일이에요. 2024 년 안의 날짜 (월, 일)이 주어지면 그날의 요일을 "월 화 수 목 금 토 일" 중 한 글자로 돌려주는 weekday_2024(month, day). 2024 는 윤년이에요.
조건 먼저 정리해요:
1) 요일은 1 월 1 일부터 지난 날 수를 7 로 나눈 나머지로 정해요
2) 2월은 29 일까지
3) 입력은 항상 올바른 날짜
풀이: 월별 일수 리스트로 1 월 1 일부터의 지난 날 수를 구해요. 그 수 % 7 로 요일 문자열을 골라요.
```python
def weekday_2024(month, day):
    days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    n = sum(days[:month - 1]) + day - 1
    return "월화수목금토일"[n % 7]
```
엣지 케이스 확인: 1 월 1 일은 지난 날 수 0 이라서 day-1 을 더해요.

## 풀이 예시: 은행 계좌 클래스 (출금 한도, 잔액 부족 처리)
문제: 입금 deposit(x), 출금 withdraw(x), 잔액 balance 를 가진 클래스 Account 를 만들어요. 잔액보다 큰 출금은 실패해서 False 를 돌려주고 잔액은 그대로예요. 성공하면 True. 0 이하 금액은 거절(False)해요.
조건 먼저 정리해요:
1) 출금 금액이 잔액과 같으면 성공(잔액 0)
2) 잔액 부족이면 False 이고 잔액 불변
3) 0 이나 음수 금액은 입금도 출금도 False
풀이: 메서드마다 먼저 금액 검사를 하고, 출금은 잔액과 비교한 뒤에만 빼요. 반환값으로 성공 여부를 알려요.
```python
class Account:
    def __init__(self):
        self.balance = 0
    def deposit(self, x):
        if x <= 0:
            return False
        self.balance += x
        return True
    def withdraw(self, x):
        if x <= 0 or x > self.balance:
            return False
        self.balance -= x
        return True
```
엣지 케이스 확인: 잔액과 똑같은 금액 출금은 성공이라서 "x >= balance" 가 아니라 "x > balance" 로 거절해요.

## 풀이 예시: LRU 캐시 (용량 초과 시 가장 오래 안 쓴 것 제거)
문제: get(key), put(key, value) 가 평균 O(1) 인 용량 cap 의 캐시 LRUCache(cap) 를 만들어요. 없는 키의 get 은 -1. 용량이 넘으면 가장 오래 쓰지 않은 키를 지워요. get 과 put 모두 "사용" 이에요.
조건 먼저 정리해요:
1) get 으로 읽는 것도 사용한 것으로 쳐요
2) 이미 있는 키를 put 하면 값을 바꾸고 사용한 것으로 쳐요
3) 용량을 넘기는 순간 가장 오래된 키 하나만 제거
풀이: OrderedDict 를 쓰고 사용할 때마다 move_to_end 로 맨 뒤로 보내요. 넘치면 popitem(last=False) 로 맨 앞을 지워요.
```python
from collections import OrderedDict
class LRUCache:
    def __init__(self, cap):
        self.cap = cap
        self.d = OrderedDict()
    def get(self, key):
        if key not in self.d:
            return -1
        self.d.move_to_end(key)
        return self.d[key]
    def put(self, key, value):
        if key in self.d:
            self.d.move_to_end(key)
        self.d[key] = value
        if len(self.d) > self.cap:
            self.d.popitem(last=False)
```
엣지 케이스 확인: 이미 있는 키를 갱신할 때는 용량이 늘지 않으니 제거하지 않아요(len > cap 일 때만 제거).

## 풀이 예시: 이벤트 로그에서 사용자별 마지막 접속 시각 (딕셔너리 갱신)
문제: (시각, 사용자) 로그 리스트가 시각 순서와 상관없이 주어질 때 사용자별로 가장 늦은 시각을 딕셔너리로 돌려주는 last_seen(logs).
조건 먼저 정리해요:
1) 로그가 시간순으로 정렬돼 있다고 가정하면 안 돼요
2) 가장 큰 시각이 마지막이에요
3) 로그가 없으면 {}
풀이: 딕셔너리에 현재 값보다 큰 시각일 때만 덮어써요. 입력 순서가 뒤섞여 있어도 최댓값이 남아요.
```python
def last_seen(logs):
    d = {}
    for t, u in logs:
        if u not in d or t > d[u]:
            d[u] = t
    return d
```
엣지 케이스 확인: 마지막으로 읽은 로그가 가장 늦은 시각이라는 보장이 없어요. 비교해서 갱신해요.

## 풀이 예시: 엘리베이터 시뮬레이션: 이동한 총 층 수
문제: 엘리베이터가 start 층에서 출발해 요청 층 목록 requests 를 주어진 순서대로 방문해요. 총 이동한 층 수를 돌려주는 total_floors(start, requests).
조건 먼저 정리해요:
1) 요청 순서를 바꾸지 않아요(최적화 금지)
2) 같은 층이면 이동 0
3) 요청이 없으면 0
풀이: 현재 층에서 다음 요청 층까지 절댓값 차이를 더하고 현재 층을 갱신해요.
```python
def total_floors(start, requests):
    cur, total = start, 0
    for f in requests:
        total += abs(f - cur)
        cur = f
    return total
```
엣지 케이스 확인: 순서를 바꿔 정렬하면 이동 거리가 달라져요. 문제에서 "순서대로" 라고 했는지 확인해요.

## 풀이 예시: 카드 게임 시뮬레이션: 두 사람이 번갈아 가장 큰 카드를 가져가기
문제: 카드 점수 리스트 cards 가 있고 두 사람이 번갈아 가며 남은 카드 중 가장 큰 것을 가져가요(앞사람부터). 첫 번째 사람의 점수 합에서 두 번째 사람의 점수 합을 뺀 값을 돌려주는 card_diff(cards).
조건 먼저 정리해요:
1) 매번 "남은 것 중 가장 큰 것"을 가져가요
2) 첫 번째 사람이 먼저
3) 카드가 없으면 0
풀이: 내림차순 정렬하면 짝수 번째(0, 2, ...)는 첫 사람, 홀수 번째는 둘째 사람 몫이에요. 부호를 번갈아 더해요.
```python
def card_diff(cards):
    s = sorted(cards, reverse=True)
    return sum(s[0::2]) - sum(s[1::2])
```
엣지 케이스 확인: 카드 수가 홀수면 첫 사람이 하나 더 가져가요.

## 풀이 예시: 명령어 목록 실행: 로봇이 걸어간 최종 위치
문제: 로봇이 (0,0) 에서 북쪽을 보고 시작해요. 명령 문자열의 "F" 는 앞으로 한 칸, "L" 은 제자리 왼쪽 90도, "R" 은 오른쪽 90도 회전이에요. 북쪽은 y 증가, 동쪽은 x 증가일 때 최종 좌표 (x, y) 를 돌려주는 robot(cmds).
조건 먼저 정리해요:
1) 시작 방향은 북쪽(0,+1)
2) L 과 R 은 위치를 바꾸지 않아요
3) F 는 현재 보는 방향으로 한 칸
풀이: 방향을 (dx, dy) 리스트 [북,동,남,서] 의 인덱스로 두고 R 은 +1, L 은 -1(mod 4) 해요.
```python
def robot(cmds):
    dirs = [(0, 1), (1, 0), (0, -1), (-1, 0)]
    x = y = d = 0
    for c in cmds:
        if c == "F":
            x += dirs[d][0]
            y += dirs[d][1]
        elif c == "R":
            d = (d + 1) % 4
        elif c == "L":
            d = (d - 1) % 4
    return (x, y)
```
엣지 케이스 확인: (d - 1) % 4 는 파이썬에서 음수가 되지 않지만 다른 언어에서는 +4 를 해 줘야 해요.

## 풀이 예시: 문자열로 된 수식 "3+5-2" 계산 (괄호와 곱셈 없음)
문제: 정수와 +, - 만 있는 수식 문자열(공백 없음, 맨 앞에 -가 올 수 있음)을 계산하는 calc_simple(s).
조건 먼저 정리해요:
1) 곱셈, 나눗셈, 괄호는 없어요
2) 맨 앞의 -는 음수 부호예요
3) 여러 자리 숫자
풀이: 부호 sign 과 현재 숫자를 모으다가 +, - 를 만나면 합에 더하고 부호를 갱신해요. 끝에서 마지막 숫자를 더해요.
```python
def calc_simple(s):
    total, num, sign = 0, 0, 1
    for ch in s:
        if ch.isdigit():
            num = num * 10 + int(ch)
        else:
            total += sign * num
            num = 0
            sign = 1 if ch == "+" else -1
    return total + sign * num
```
엣지 케이스 확인: 마지막 숫자는 루프가 끝난 뒤에 더해야 해요. 맨 앞 "-" 는 num 이 0 인 상태에서 합에 0 을 더하고 부호만 바꿔요.

## 풀이 예시: 문자열 곱셈표 출력 (줄 바꿈으로 이어 붙인 문자열 반환)
문제: n 단 구구단을 "n x i = 결과" 형식으로 i=1..9 까지 줄바꿈("\n")으로 이어 붙인 문자열(맨 끝 줄바꿈 없음)을 돌려주는 times_table(n).
조건 먼저 정리해요:
1) 형식은 정확히 "2 x 3 = 6" 처럼 공백 포함
2) 1 부터 9 까지 9 줄
3) 마지막 줄 뒤에 줄바꿈을 붙이지 않아요
풀이: 리스트 컴프리헨션으로 줄을 만든 뒤 "\n".join 으로 이어요. join 은 마지막에 구분자를 붙이지 않아요.
```python
def times_table(n):
    return "\n".join(f"{n} x {i} = {n * i}" for i in range(1, 10))
```
엣지 케이스 확인: 줄 수는 9 줄이고 range(1, 10) 이에요(10 이 아니에요).

## 풀이 예시: 나이트(체스 말)가 목표 칸까지 가는 최소 이동 횟수
문제: 8×8 체스판에서 나이트(L자 이동: 한 방향 2칸, 수직으로 1칸)가 (r1,c1) 에서 (r2,c2) 까지 가는 최소 이동 횟수를 돌려주는 knight_moves(r1, c1, r2, c2). 좌표는 0~7.
조건 먼저 정리해요:
1) 이동은 상하좌우나 대각선 한 칸이 아니라 8가지 L자 이동이에요
2) 판 밖으로 나갈 수 없어요
3) 같은 칸이면 0
풀이: BFS 로 방향 8개를 (±1, ±2), (±2, ±1) 로 정의해요. 이동마다 거리가 1 이라 BFS 가 최단이에요.
```python
from collections import deque
def knight_moves(r1, c1, r2, c2):
    q = deque([(r1, c1, 0)])
    seen = {(r1, c1)}
    moves = [(1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1)]
    while q:
        r, c, d = q.popleft()
        if (r, c) == (r2, c2):
            return d
        for dr, dc in moves:
            a, b = r + dr, c + dc
            if 0 <= a < 8 and 0 <= b < 8 and (a, b) not in seen:
                seen.add((a, b))
                q.append((a, b, d + 1))
    return -1
```
엣지 케이스 확인: (0,0)→(1,1) 은 바로 옆 대각선인데도 4 번이 걸려요. 칸의 거리와 나이트 이동은 달라요.

## 풀이 예시: 나선형(소용돌이) 순서로 행렬 읽기
문제: 직사각형 행렬 m 을 왼쪽 위에서 시작해 오른쪽, 아래, 왼쪽, 위 순서로 시계 방향으로 돌며 값을 한 리스트로 돌려주는 spiral(m). 행과 열 개수가 달라도 돼요.
조건 먼저 정리해요:
1) 정사각형이 아니어도 돼요
2) 같은 칸을 두 번 읽으면 안 돼요
3) 빈 행렬은 빈 리스트
풀이: 위, 아래, 왼쪽, 오른쪽 경계 네 개를 두고 한 줄씩 읽으며 경계를 안쪽으로 줄여요. 한 줄만 남았을 때 중복해서 읽지 않게 경계 검사를 해요.
```python
def spiral(m):
    if not m:
        return []
    top, bot, left, right = 0, len(m) - 1, 0, len(m[0]) - 1
    out = []
    while top <= bot and left <= right:
        out += [m[top][c] for c in range(left, right + 1)]
        top += 1
        out += [m[r][right] for r in range(top, bot + 1)]
        right -= 1
        if top <= bot:
            out += [m[bot][c] for c in range(right, left - 1, -1)]
            bot -= 1
        if left <= right:
            out += [m[r][left] for r in range(bot, top - 1, -1)]
            left += 1
    return out
```
엣지 케이스 확인: 한 행이나 한 열만 있을 때 아래 줄과 왼쪽 줄을 다시 읽으면 중복이 생겨요. if 로 막아요.

## 풀이 예시: 파스칼의 삼각형 n 번째 줄
문제: 파스칼의 삼각형에서 k 번째 줄(0번째 줄은 [1])을 리스트로 돌려주는 pascal_row(k).
조건 먼저 정리해요:
1) 0 번째 줄은 [1]
2) 각 값은 위 줄의 이웃한 두 값의 합
3) 양 끝은 항상 1
풀이: [1] 에서 시작해 줄마다 양 끝에 0 을 붙이고 이웃한 값끼리 더해 다음 줄을 만들어요.
```python
def pascal_row(k):
    row = [1]
    for _ in range(k):
        row = [a + b for a, b in zip([0] + row, row + [0])]
    return row
```
엣지 케이스 확인: 줄 번호가 0 부터인지 1 부터인지 문제에서 확인해요(여기서는 0 부터).

## 풀이 예시: 카이사르 암호 (알파벳만 이동, 대소문자 유지)
문제: 알파벳을 shift 칸 뒤로 밀어 암호화하는 caesar(s, shift). 대소문자를 유지하고 알파벳이 아닌 글자는 그대로 둬요. shift 는 음수나 26 이상일 수 있어요.
조건 먼저 정리해요:
1) z 다음은 a 로 돌아와요(순환)
2) 대문자는 대문자로, 소문자는 소문자로
3) 알파벳이 아닌 글자는 변하지 않아요
4) shift 가 음수여도 동작
풀이: 글자 위치(0~25)에 shift 를 더하고 26 으로 나눈 나머지를 써요. 파이썬은 음수도 나머지가 0~25 로 나와요.
```python
def caesar(s, shift):
    out = []
    for ch in s:
        if ch.isalpha() and ch.isascii():
            base = ord("A") if ch.isupper() else ord("a")
            out.append(chr((ord(ch) - base + shift) % 26 + base))
        else:
            out.append(ch)
    return "".join(out)
```
엣지 케이스 확인: 한글이나 숫자는 isascii 와 isalpha 검사로 건너뛰어요.

## 풀이 예시: 로마 숫자로 바꾸기 (정수 → 로마 숫자)
문제: 1 이상 3999 이하의 정수를 로마 숫자 문자열로 바꾸는 to_roman(n). 4 는 IV, 9 는 IX, 40 은 XL 처럼 뺄셈 표기를 써요.
조건 먼저 정리해요:
1) 뺄셈 표기(IV, IX, XL, XC, CD, CM)를 써야 해요
2) 큰 값부터 반복해서 빼요
3) 범위는 1~3999
풀이: 값과 기호 쌍을 큰 것부터 나열하되 뺄셈 표기 쌍(900=CM 등)도 목록에 넣어요. 나눗셈 몫만큼 기호를 붙여요.
```python
def to_roman(n):
    table = [(1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]
    out = []
    for v, s in table:
        k, n = divmod(n, v)
        out.append(s * k)
    return "".join(out)
```
엣지 케이스 확인: 뺄셈 표기를 목록에 넣지 않으면 4 가 IIII 로 나와서 틀려요.

## 풀이 예시: 길이 압축을 풀기 (a2b3 → aabbb)
문제: 글자 뒤에 반복 횟수가 붙은 문자열 "a2b3c" 를 풀어 "aabbbc" 로 만드는 decode_rle(s). 횟수가 없으면 1 번이고 횟수는 여러 자리일 수 있어요.
조건 먼저 정리해요:
1) 횟수가 없으면 한 번
2) 횟수는 두 자리 이상일 수 있어요("a12")
3) 글자는 알파벳이에요
풀이: 글자를 만나면 기억해 두고, 뒤따르는 숫자 덩어리를 모두 읽어 정수로 만든 뒤 반복해요. 숫자가 없으면 1.
```python
def decode_rle(s):
    out, i = [], 0
    while i < len(s):
        ch = s[i]
        i += 1
        j = i
        while j < len(s) and s[j].isdigit():
            j += 1
        out.append(ch * (int(s[i:j]) if j > i else 1))
        i = j
    return "".join(out)
```
엣지 케이스 확인: "a12" 를 a 1 번 + 숫자 2 로 읽지 않도록 숫자를 끝까지 모아요.

## 풀이 예시: 정확히 k 종류의 서로 다른 값을 가진 부분 배열의 개수
문제: 양의 정수 리스트 a 에서 서로 다른 값이 "정확히" k 종류인 연속 부분 배열의 개수를 돌려주는 count_exact_k(a, k).
조건 먼저 정리해요:
1) "정확히 k"는 "이하"와 달라요
2) 연속 부분 배열(길이 1 이상)
3) 위치가 다르면 다른 부분 배열
풀이: "종류가 k 이하인 구간 수" 를 윈도우로 세는 함수 at_most 를 만들고 정확히 k = at_most(k) - at_most(k-1) 로 구해요.
```python
def count_exact_k(a, k):
    def at_most(k):
        if k < 0:
            return 0
        cnt, left, res = {}, 0, 0
        for right, x in enumerate(a):
            cnt[x] = cnt.get(x, 0) + 1
            while len(cnt) > k:
                cnt[a[left]] -= 1
                if cnt[a[left]] == 0:
                    del cnt[a[left]]
                left += 1
            res += right - left + 1
        return res
    return at_most(k) - at_most(k - 1)
```
엣지 케이스 확인: k=0 이면 at_most(0) 은 0 이고 at_most(-1) 도 0 이라 결과 0 이에요.

## 풀이 예시: 문자열에서 글자 하나를 지워 만들 수 있는 사전순 최소 문자열
문제: 문자열 s 에서 글자를 정확히 하나 지워 만들 수 있는 사전순으로 가장 작은 문자열을 돌려주는 delete_one_min(s). 길이는 1 이상.
조건 먼저 정리해요:
1) "정확히 하나" 를 지워야 해요(안 지우면 안 돼요)
2) 사전순 비교(abc < abd)
3) 길이 1 이면 빈 문자열
풀이: 앞에서부터 보다가 다음 글자보다 큰 첫 글자를 지워요. 끝까지 내리막이 없으면(오름차순) 마지막 글자를 지워요.
```python
def delete_one_min(s):
    for i in range(len(s) - 1):
        if s[i] > s[i + 1]:
            return s[:i] + s[i + 1:]
    return s[:-1]
```
엣지 케이스 확인: 이미 오름차순이어도 하나는 꼭 지워야 해서 마지막 글자를 지워요.

## 풀이 예시: 문자열을 회전해서 만들 수 있는 사전순 최소 문자열
문제: 문자열 s 를 앞에서 글자를 떼어 뒤에 붙이는 회전을 여러 번 해서 얻을 수 있는 문자열(회전 0 번 포함) 중 사전순으로 가장 작은 것을 돌려주는 min_rotation(s).
조건 먼저 정리해요:
1) 회전을 하지 않은 원본도 후보예요
2) 모든 회전의 길이는 len(s)
3) 빈 문자열은 빈 문자열
풀이: (s + s) 에서 길이 len(s) 인 구간을 모두 후보로 보고 min 을 구해요. 길이가 짧다면 이 방법으로 충분해요.
```python
def min_rotation(s):
    if not s:
        return ""
    d = s + s
    return min(d[i:i + len(s)] for i in range(len(s)))
```
엣지 케이스 확인: 같은 글자가 반복돼도 동작해요(aaaa 는 aaaa).

## 풀이 예시: 원소가 모두 서로 다른 리스트의 다음 순열 (사전순)
문제: 정수 리스트 a 의 바로 다음 사전순 순열을 돌려주는 next_perm(a). 이미 가장 큰 순열이면 가장 작은 순열(오름차순)로 돌아가요. 원본은 바꾸지 않아요.
조건 먼저 정리해요:
1) 사전순으로 "바로 다음"이에요
2) 마지막 순열이면 처음(오름차순)으로
3) 원소 중복이 있어도 동작해야 해요
풀이: 뒤에서부터 a[i] < a[i+1] 인 첫 i 를 찾고, 뒤쪽에서 a[i] 보다 큰 가장 오른쪽 값과 바꾼 뒤 i 이후를 뒤집어요. i 가 없으면 전체를 뒤집어요.
```python
def next_perm(a):
    a = a[:]
    i = len(a) - 2
    while i >= 0 and a[i] >= a[i + 1]:
        i -= 1
    if i >= 0:
        j = len(a) - 1
        while a[j] <= a[i]:
            j -= 1
        a[i], a[j] = a[j], a[i]
    a[i + 1:] = reversed(a[i + 1:])
    return a
```
엣지 케이스 확인: 내림차순이면 i 가 -1 이 되어 전체를 뒤집어요. 비교에 >= 를 써야 중복 값에서도 맞아요.

## 풀이 예시: 같은 비트 수를 가진 수 세기와 비트 연산 기초
문제: 정수 n 을 이진수로 썼을 때 1 의 개수를 돌려주는 popcount(n). n 은 0 이상이고 bin 이나 count 를 쓰지 않아요.
조건 먼저 정리해요:
1) n=0 이면 0
2) 음수는 없어요
3) 비트 연산으로 풀어요
풀이: n & (n-1) 은 가장 오른쪽 1 비트를 지워요. 0 이 될 때까지 몇 번 지우는지 세요.
```python
def popcount(n):
    c = 0
    while n:
        n &= n - 1
        c += 1
    return c
```
엣지 케이스 확인: 비트 위치를 하나씩 보는 방법도 되지만 n & (n-1) 은 1 의 개수만큼만 반복해요.

## 풀이 예시: 가장 가까운 2 의 거듭제곱 (올림)
문제: 양의 정수 n 보다 크거나 같은 가장 작은 2 의 거듭제곱을 돌려주는 next_pow2(n).
조건 먼저 정리해요:
1) n 자신이 2 의 거듭제곱이면 n 그대로
2) 1 은 2**0 이라 1
3) n 은 양의 정수
풀이: (n-1) 의 비트 길이를 구해 1 << 길이 로 만들어요. n=1 이면 n-1=0, 길이 0 이라 1<<0 = 1 이에요.
```python
def next_pow2(n):
    return 1 << (n - 1).bit_length()
```
엣지 케이스 확인: n 이 이미 2 의 거듭제곱이면 그대로여야 해서 n 이 아니라 n-1 로 길이를 재요.

## 풀이 예시: 우선순위가 있는 기능 요청 정리: 정렬 키가 여러 개일 때 (안정 정렬 활용)
문제: (이름, 점수, 나이) 튜플 리스트를 점수 내림차순으로, 점수가 같으면 나이 오름차순으로, 둘 다 같으면 입력 순서를 유지해 정렬하는 rank_people(people).
조건 먼저 정리해요:
1) 1순위 점수 큰 순, 2순위 나이 작은 순
2) 둘 다 같으면 입력 순서(안정성)
3) 새 리스트를 돌려줘요
풀이: sorted 는 안정 정렬이라 key 를 (-점수, 나이) 로 주기만 하면 나머지는 입력 순서가 유지돼요.
```python
def rank_people(people):
    return sorted(people, key=lambda p: (-p[1], p[2]))
```
엣지 케이스 확인: "a" 와 "c" 는 점수와 나이가 같아 입력 순서(a 먼저)를 유지해요.

## 풀이 예시: 주어진 합이 되는 서로 다른 세 수 (3Sum, 중복 조합 제거)
문제: 정수 리스트에서 서로 다른 위치의 세 수의 합이 0 인 값 조합(오름차순 리스트)을 중복 없이 모두 돌려주는 three_sum(a). 결과는 사전순.
조건 먼저 정리해요:
1) 같은 값 조합은 한 번만(위치가 달라도 값이 같으면 중복)
2) 각 조합은 오름차순
3) 세 개 위치는 서로 달라야 해요
풀이: 정렬한 뒤 첫 수를 고정하고 나머지 둘을 양 끝 두 포인터로 찾아요. 같은 값이 연속되면 건너뛰어 중복을 막아요.
```python
def three_sum(a):
    a = sorted(a)
    out = []
    for i in range(len(a) - 2):
        if i and a[i] == a[i - 1]:
            continue
        lo, hi = i + 1, len(a) - 1
        while lo < hi:
            s = a[i] + a[lo] + a[hi]
            if s < 0:
                lo += 1
            elif s > 0:
                hi -= 1
            else:
                out.append([a[i], a[lo], a[hi]])
                lo += 1
                hi -= 1
                while lo < hi and a[lo] == a[lo - 1]:
                    lo += 1
    return out
```
엣지 케이스 확인: [0,0,0,0] 은 [0,0,0] 하나만 나와야 해요.

## 풀이 예시: 가장 가까운 합 (세 수의 합이 target 에 가장 가까운 값)
문제: 정수 리스트에서 서로 다른 위치 세 수를 골라 합이 target 에 가장 가까운 합을 돌려주는 closest_sum3(a, target). 리스트 길이는 3 이상.
조건 먼저 정리해요:
1) 세 수의 합 자체를 돌려줘요(차이가 아니에요)
2) 가장 가까운 합이 둘이면 아무거나여도 되지만 테스트는 하나만 만들어요
3) 길이 3 이상
풀이: 정렬 후 첫 수를 고정하고 두 포인터로 합을 target 에 맞춰요. 차이가 더 작을 때만 답을 갱신해요.
```python
def closest_sum3(a, target):
    a = sorted(a)
    best = a[0] + a[1] + a[2]
    for i in range(len(a) - 2):
        lo, hi = i + 1, len(a) - 1
        while lo < hi:
            s = a[i] + a[lo] + a[hi]
            if abs(s - target) < abs(best - target):
                best = s
            if s < target:
                lo += 1
            elif s > target:
                hi -= 1
            else:
                return s
    return best
```
엣지 케이스 확인: 차이를 돌려주는 게 아니라 합을 돌려줘요.
