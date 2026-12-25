"""코딩 정확도 시험 10문제. 서버(127.0.0.1:8793)의 모델에게 파이썬 코드를 쓰게 하고, 답에서 코드를 뽑아 실제로 돌려 맞는지 본다.
쓰는 법:  curl -fsSL https://raw.githubusercontent.com/frenchfries777mc/taloric/main/oracle/llm/bench.py | python3 -
한 번만 푼다(온도 0). 서버 한 대를 쓰므로 문제당 30~60초, 전체 5~10분. Cloudflare 는 부르지 않는다."""
import json, re, subprocess, sys, tempfile, time, urllib.request, os

URL = os.environ.get("LLM_URL", "http://127.0.0.1:8793/v1/chat/completions")
P = [
 ("문자열이 팰린드롬인지 보는 함수 is_palindrome(s). 영문자와 숫자만 보고 대소문자는 무시한다.",
  "assert is_palindrome('A man, a plan, a canal: Panama') is True\nassert is_palindrome('race a car') is False\nassert is_palindrome('') is True\nassert is_palindrome('0P') is False"),
 ("two_sum(nums, target): 합이 target 인 두 원소의 인덱스를 (작은 인덱스, 큰 인덱스) 튜플로 돌려준다. 답은 항상 하나 있다.",
  "assert two_sum([2,7,11,15],9)==(0,1)\nassert two_sum([3,2,4],6)==(1,2)\nassert two_sum([3,3],6)==(0,1)"),
 ("roman_to_int(s): 로마 숫자 문자열을 정수로 바꾼다 (IV=4, IX=9, XL=40, XC=90, CD=400, CM=900 같은 뺄셈 표기 포함).",
  "assert roman_to_int('III')==3\nassert roman_to_int('LVIII')==58\nassert roman_to_int('MCMXCIV')==1994"),
 ("merge_intervals(iv): [시작,끝] 리스트들을 겹치거나 맞닿으면 합쳐서 시작 순으로 돌려준다. 입력은 정렬돼 있지 않을 수 있다.",
  "assert merge_intervals([[1,3],[2,6],[8,10],[15,18]])==[[1,6],[8,10],[15,18]]\nassert merge_intervals([[1,4],[4,5]])==[[1,5]]\nassert merge_intervals([[5,6],[1,2]])==[[1,2],[5,6]]\nassert merge_intervals([])==[]"),
 ("클래스 LRUCache(capacity): get(key)은 없으면 -1, put(key, value)는 용량이 넘치면 가장 오래 안 쓴 항목을 지운다. get 도 '쓴 것'으로 친다.",
  "c=LRUCache(2)\nc.put(1,1);c.put(2,2)\nassert c.get(1)==1\nc.put(3,3)\nassert c.get(2)==-1\nc.put(4,4)\nassert c.get(1)==-1\nassert c.get(3)==3\nassert c.get(4)==4"),
 ("flatten(x): 임의로 깊게 중첩된 리스트를 한 겹 리스트로 펴서 돌려준다. 문자열은 펴지 않는다.",
  "assert flatten([1,[2,[3,[4]],5]])==[1,2,3,4,5]\nassert flatten([])==[]\nassert flatten(['ab',[['c']]])==['ab','c']"),
 ("valid_parentheses(s): ()[]{} 괄호가 올바르게 짝지어졌고 순서가 맞는지 True/False 로 돌려준다.",
  "assert valid_parentheses('()[]{}') is True\nassert valid_parentheses('(]') is False\nassert valid_parentheses('([)]') is False\nassert valid_parentheses('{[]}') is True\nassert valid_parentheses('(') is False"),
 ("top_k_words(text, k): 소문자로 바꿔 공백으로 나눈 단어 중 많이 나온 k개를 [(단어, 횟수), ...] 로, 횟수가 같으면 사전순으로 돌려준다.",
  "assert top_k_words('b a b c a b',2)==[('b',3),('a',2)]\nassert top_k_words('x y z',2)==[('x',1),('y',1)]\nassert top_k_words('A a B',1)==[('a',2)]"),
 ("lower_bound(a, x): 오름차순 리스트 a 에서 x 이상인 첫 원소의 인덱스를 이진 탐색으로 구한다. 없으면 len(a).",
  "assert lower_bound([1,2,4,4,5],4)==2\nassert lower_bound([1,2,4,4,5],3)==2\nassert lower_bound([1,2],9)==2\nassert lower_bound([],1)==0\nassert lower_bound([1,2],0)==0"),
 ("parse_duration(s): '1h30m15s' 같은 문자열을 초로 바꾼다. h, m, s 는 각각 없을 수도 있고 순서는 h, m, s 이다. 예: '90s'=90, '2h'=7200.",
  "assert parse_duration('1h30m15s')==5415\nassert parse_duration('90s')==90\nassert parse_duration('2h')==7200\nassert parse_duration('5m')==300\nassert parse_duration('1h1s')==3601"),
]

def ask(q):
    body = {"messages": [{"role": "user", "content": "파이썬으로 작성해. 코드블록 하나만, 설명 없이.\n" + q}], "temperature": 0, "max_tokens": 700}
    r = urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    t = time.time()
    j = json.load(urllib.request.urlopen(r, timeout=900))
    return j["choices"][0]["message"]["content"], time.time() - t, j.get("usage", {}).get("completion_tokens", 0)

def code_of(text):
    blocks = re.findall(r"```(?:python|py)?\n(.*?)```", text, re.S)
    return max(blocks, key=len) if blocks else text

ok = 0
t0 = time.time()
for i, (q, test) in enumerate(P, 1):
    try:
        text, sec, n = ask(q)
        with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as f:
            f.write(code_of(text) + "\n\n" + test + "\n")
        r = subprocess.run([sys.executable, "-I", f.name], capture_output=True, text=True, timeout=5)
        good = r.returncode == 0
        why = "" if good else (r.stderr.strip().splitlines() or ["?"])[-1][:80]
    except Exception as e:
        good, sec, n, why = False, 0, 0, str(e)[:80]
    ok += good
    print("%2d %s  %4.0f초 %4d토큰  %s" % (i, "통과" if good else "실패", sec, n, why), flush=True)
print("\n%d/10 통과, 전체 %.0f초" % (ok, time.time() - t0))
