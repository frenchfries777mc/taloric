# Taloric 코딩 자료: 파이썬

## 파이썬 기본 자료형과 변경 가능 여부
파이썬 기본 자료형: int, float, bool, str, list, tuple, dict, set이 있어요. 숫자·문자열·튜플은 바꿀 수 없는(immutable) 자료형이고, 리스트·딕셔너리·집합은 바꿀 수 있는(mutable) 자료형이에요. 딕셔너리의 키나 집합의 원소는 해시할 수 있어야 해서 리스트는 쓸 수 없고 튜플은 쓸 수 있어요. 문자열은 `s[0] = "a"`처럼 일부만 고칠 수 없고 새 문자열을 만들어야 해요. `type(x)`로 자료형을, `isinstance(x, int)`로 종류를 확인해요.

## 리스트 자주 쓰는 메서드
파이썬 리스트(list) 메서드: `append(x)`는 끝에 추가, `extend(iterable)`은 여러 개 이어 붙이기, `insert(i, x)`는 i번 위치에 끼우기, `pop()`은 마지막 꺼내기(`pop(i)`는 i번), `remove(x)`는 처음 나오는 값 지우기, `index(x)`는 위치 찾기, `count(x)`는 개수, `sort()`는 제자리 정렬, `reverse()`는 제자리 뒤집기예요. `append`는 원소 하나를 통째로 넣고 `extend`는 풀어서 넣어요(`[1].append([2])`는 `[1, [2]]`, `[1].extend([2])`는 `[1, 2]`). 리스트 맨 앞 삽입·삭제는 느리니 큐가 필요하면 `collections.deque`를 써요.

## 딕셔너리 사용법
파이썬 딕셔너리(dict)는 키-값 쌍 저장소예요. `d = {"a": 1}`, 값 읽기 `d["a"]`(없으면 KeyError), 안전하게 읽기 `d.get("b", 0)`, 추가·수정 `d["b"] = 2`, 삭제 `del d["a"]` 또는 `d.pop("a", None)`예요. 반복은 `for k, v in d.items()`, 키만 `d.keys()`, 값만 `d.values()`예요. 키가 없으면 기본값을 만드는 `collections.defaultdict(list)`, 개수 세기는 `collections.Counter`가 편해요. 3.7부터 넣은 순서가 유지돼요. 합치기는 `d1 | d2`(3.9 이상)나 `{**d1, **d2}`예요.

## 슬라이싱과 인덱싱
파이썬 슬라이싱: `seq[start:stop:step]`이고 stop 위치는 포함하지 않아요. `a[1:3]`은 1, 2번째, `a[:2]`는 앞 두 개, `a[-2:]`는 뒤 두 개, `a[::2]`는 한 칸 건너, `a[::-1]`은 뒤집기예요. 음수 인덱스는 뒤에서부터라서 `a[-1]`이 마지막 원소예요. 범위를 벗어난 슬라이스는 오류 없이 빈 결과가 나오지만, 범위를 벗어난 인덱스(`a[10]`)는 IndexError예요. 슬라이스는 얕은 복사본을 만들어요. 리스트·튜플·문자열에서 모두 같은 문법이에요.

## 리스트 컴프리헨션과 제너레이터 표현식
컴프리헨션은 반복문으로 컬렉션을 만드는 짧은 문법이에요. 리스트 `[x*x for x in range(5) if x % 2 == 0]`은 `[0, 4, 16]`, 딕셔너리 `{k: v for k, v in pairs}`, 집합 `{x % 3 for x in nums}`예요. 대괄호 대신 소괄호를 쓰는 제너레이터 표현식 `(x*x for x in range(10**6))`은 값을 하나씩 만들어서 메모리를 거의 안 써요. `sum(x for x in nums)`처럼 바로 함수에 넘길 수도 있어요. 조건이 너무 복잡하거나 중첩이 깊으면 일반 for문이 더 읽기 좋아요.

## 함수 인자: 기본값, *args, **kwargs
파이썬 함수 정의: `def f(a, b=1, *args, c=2, **kwargs)`. 위치 인자는 순서대로, 키워드 인자는 `f(1, b=3)`처럼 이름으로 넘겨요. `*args`는 남은 위치 인자를 튜플로, `**kwargs`는 남은 키워드 인자를 딕셔너리로 받아요. 호출할 때 `f(*lst)`, `f(**dic)`으로 풀어서 넘길 수도 있어요. `*` 뒤에 오는 매개변수는 키워드로만 넘길 수 있고, `/` 앞의 매개변수는 위치로만 넘길 수 있어요(3.8 이상). 반환값을 여러 개 쓰고 싶으면 튜플로 반환하고 `a, b = f()`로 풀어요.

## 가변 기본 인자 함정
`def add(x, bucket=[])`처럼 리스트나 딕셔너리를 기본값으로 쓰면 함수를 정의할 때 딱 한 번 만들어진 객체를 모든 호출이 공유해서, 호출할 때마다 값이 쌓이는 버그가 생겨요. 해결은 기본값을 `None`으로 두고 함수 안에서 새로 만드는 거예요: `def add(x, bucket=None): if bucket is None: bucket = []`. 같은 이유로 클래스 변수에 리스트를 두면 모든 인스턴스가 공유해요. 불변 값(숫자, 문자열, None, 튜플)은 기본값으로 써도 안전해요.

## 얕은 복사와 깊은 복사
파이썬에서 `b = a`는 복사가 아니라 같은 객체를 가리키는 이름을 하나 더 붙이는 거예요. `a.copy()`, `list(a)`, `a[:]`는 얕은 복사로, 바깥 리스트만 새로 만들고 안쪽 객체는 공유해요. 그래서 `[[0]*3]*3`처럼 만든 2차원 리스트는 행이 모두 같은 객체예요. 안쪽까지 완전히 복사하려면 `import copy; copy.deepcopy(a)`를 써요. 2차원 리스트는 `[[0]*3 for _ in range(3)]`로 만들어요. `is`는 같은 객체인지, `==`는 값이 같은지 비교해요.

## is와 ==의 차이
`==`는 두 값이 같은지(`__eq__`), `is`는 정확히 같은 객체인지(메모리 주소가 같은지) 비교해요. `None`, `True`, `False`는 하나뿐이라서 `x is None`처럼 `is`로 비교하는 게 관례예요. 작은 정수와 일부 문자열은 파이썬이 재사용해서 `a is b`가 우연히 True가 되기도 하지만 믿으면 안 돼요. 값 비교는 항상 `==`를 쓰세요. 또 `if x:`는 0, 빈 문자열, 빈 리스트, None을 모두 False로 보니, "None인지"를 정확히 보려면 `is None`을 써야 해요.

## f-string과 문자열 메서드
f-string은 문자열 앞에 f를 붙여 중괄호 안에 식을 넣는 방법이에요(3.6 이상). `f"{name}님 {score:.1f}점"`, 자리수 `{n:05d}`, 천 단위 `{n:,}`, 정렬 `{s:>10}`, 디버깅용 `{x=}`도 돼요. 자주 쓰는 메서드: `split(",")`, `",".join(list)`, `strip()`, `replace(a, b)`, `startswith`, `endswith`, `find`, `lower`, `upper`, `zfill`예요. 문자열을 반복해서 이어 붙일 땐 `+=` 대신 리스트에 모아서 `"".join()`을 쓰면 빨라요. 여러 줄 문자열은 따옴표 세 개 `"""..."""`를 써요.

## 클래스, __init__, self
파이썬 클래스: `class Dog: def __init__(self, name): self.name = name; def bark(self): return f"{self.name} 멍"`. `__init__`은 생성자이고 첫 매개변수 `self`는 인스턴스 자기 자신이에요. `Dog("보리").bark()`처럼 쓰고, 상속은 `class Puppy(Dog):`, 부모 호출은 `super().__init__(name)`이에요. 클래스 변수(클래스 본문에 선언)는 모든 인스턴스가 공유하고 인스턴스 변수(`self.x`)는 각자 가져요. `__str__`은 print용 문자열, `__repr__`은 개발자용 표현이에요. `@staticmethod`는 self 없이, `@classmethod`는 cls를 받아요.

## dataclass 사용법
`from dataclasses import dataclass`를 쓰면 `__init__`, `__repr__`, `__eq__`를 자동으로 만들어줘요. `@dataclass class Point: x: int; y: int = 0`처럼 타입 표기와 함께 필드를 적어요. `@dataclass(frozen=True)`는 값을 못 바꾸게 하고 해시도 가능해져요. 리스트 같은 가변 기본값은 `field(default_factory=list)`로 줘야 해요. `order=True`를 주면 정렬 비교도 돼요. `asdict(obj)`로 딕셔너리로 바꿔요. 단순히 데이터를 담는 클래스는 dataclass가 코드를 크게 줄여줘요. 검증과 변환이 필요하면 외부 라이브러리 pydantic을 많이 써요.

## 예외 처리 try/except
```
try:
    n = int(text)
except ValueError as e:
    print("숫자가 아니에요", e)
except (KeyError, IndexError):
    ...
else:
    print("오류 없을 때만")
finally:
    print("항상 실행")
```
except는 위에서부터 맞는 첫 번째가 실행돼요. 모든 예외를 삼키는 `except:`나 `except Exception: pass`는 버그를 숨기니 피하세요. 직접 일으킬 땐 `raise ValueError("메시지")`, 다시 던질 땐 `raise`, 원인을 이어 붙일 땐 `raise NewError() from e`예요. 자주 보는 예외: KeyError(없는 키), IndexError(범위 밖), TypeError(타입 안 맞음), ValueError(값이 이상함), FileNotFoundError, ZeroDivisionError예요.

## with 문과 파일 읽고 쓰기
`with open("a.txt", "r", encoding="utf-8") as f: text = f.read()`처럼 쓰면 블록을 나갈 때 파일이 자동으로 닫혀요(예외가 나도). 모드: "r" 읽기, "w" 덮어쓰기, "a" 이어쓰기, "b"를 붙이면 바이너리예요. 한 줄씩은 `for line in f:`, 줄 목록은 `f.readlines()`예요. 한글 파일은 `encoding="utf-8"`을 꼭 적는 게 안전해요(윈도우 기본값이 달라서 깨질 수 있어요). `pathlib.Path("a.txt").read_text(encoding="utf-8")`가 더 간단해요. 직접 만든 클래스에 `__enter__`, `__exit__`를 구현하거나 `contextlib.contextmanager`로 with를 쓸 수 있어요.

## 제너레이터와 yield
함수 안에 `yield`가 있으면 제너레이터 함수가 되어, 호출하면 값을 한꺼번에 만들지 않고 하나씩 내보내는 이터레이터를 돌려줘요. `def count(n): i = 0; while i < n: yield i; i += 1`. `for x in count(3)`이나 `next(gen)`으로 꺼내고, 다 끝나면 StopIteration이에요. 파일이 아주 크거나 무한 수열일 때 메모리를 아끼는 용도로 좋아요. 제너레이터는 한 번 다 쓰면 다시 쓸 수 없어서, 여러 번 돌려야 하면 리스트로 만들어요. `yield from other`는 다른 이터러블을 그대로 넘겨줘요.

## 데코레이터
데코레이터는 함수를 받아 기능을 덧붙인 새 함수를 돌려주는 함수예요. `@timer`를 함수 위에 쓰면 `f = timer(f)`와 같아요.
```
import functools, time
def timer(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        t = time.perf_counter()
        r = fn(*args, **kwargs)
        print(time.perf_counter() - t)
        return r
    return wrapper
```
`functools.wraps`를 붙이면 원래 함수의 이름과 설명이 유지돼요. 인자를 받는 데코레이터는 함수를 한 겹 더 감싸요. 자주 쓰는 내장: `@property`, `@staticmethod`, `@functools.lru_cache`(결과 캐시)예요.

## lambda, map, filter, sorted
`lambda x: x*2`는 이름 없는 한 줄 함수예요. `sorted(items, key=lambda x: x[1], reverse=True)`처럼 정렬 기준에 많이 써요. `sorted`는 새 리스트를 돌려주고 `list.sort()`는 제자리에서 정렬해요(반환값 None). 여러 기준은 튜플로 `key=lambda p: (p.age, p.name)`예요. `map(f, xs)`와 `filter(f, xs)`는 지연 평가 이터레이터를 돌려주니 `list()`로 감싸야 보여요. 읽기 쉬움 면에서는 컴프리헨션이 map/filter보다 낫다는 의견이 많아요. 정렬은 안정 정렬이라 같은 값의 원래 순서가 유지돼요.

## 가상환경 venv와 pip
프로젝트마다 패키지 버전이 충돌하지 않게 가상환경을 만들어요: `python -m venv .venv`, 켜기는 리눅스·맥 `source .venv/bin/activate`, 윈도우 `.venv\Scripts\activate`, 끄기는 `deactivate`예요. 켠 뒤 `pip install requests`, 목록 `pip list`, 기록 `pip freeze > requirements.txt`, 복원 `pip install -r requirements.txt`예요. `python -m pip ...`처럼 쓰면 어떤 파이썬의 pip인지 헷갈리지 않아요. `.venv`는 깃에 올리지 않고 `.gitignore`에 넣어요. 더 편한 도구로 uv, poetry, pipenv가 있어요.

## 모듈과 import
파일 하나가 모듈이에요. `import math`, `from math import sqrt`, `import numpy as np`처럼 가져와요. `from x import *`는 이름이 섞여서 피해요. 폴더에 `__init__.py`를 두면 패키지로 쓸 수 있어요(3.3 이상은 없어도 동작하지만 두는 게 안전). `if __name__ == "__main__":` 아래 코드는 파일을 직접 실행할 때만 돌고 import 때는 안 돌아요. 파일 이름을 `random.py`처럼 표준 라이브러리 이름과 같게 짓거나 서로 import하는 순환 참조를 만들면 오류가 나요.

## 타입 힌트
`def add(a: int, b: int = 0) -> int:`처럼 타입을 적어도 실행 중에 강제되지는 않고, mypy나 pyright 같은 검사 도구와 편집기가 읽어요. `list[int]`, `dict[str, int]`(3.9 이상), `int | None`(3.10 이상, 이전엔 `Optional[int]`), `Callable`, `Any`, `TypedDict`, `Protocol`, `Literal`이 자주 나와요. `from __future__ import annotations`를 쓰면 타입을 문자열처럼 늦게 평가해요. 힌트는 문서 역할과 자동완성, 버그 조기 발견에 도움이 돼요.

## asyncio 비동기 기본
`async def`로 코루틴을 만들고 `await`로 기다려요. 실행은 `asyncio.run(main())`이에요. `await asyncio.gather(a(), b())`로 여러 작업을 동시에 진행하고, `asyncio.sleep(1)`처럼 비동기용 대기를 써요. 입출력(네트워크, 파일) 대기가 많은 작업에 좋고, 계산이 무거운 작업은 이벤트 루프를 막으니 `multiprocessing`이나 `run_in_executor`로 넘겨요. 코루틴 안에서 `time.sleep()`이나 `requests.get()`처럼 막는 함수를 쓰면 전체가 멈춰요. HTTP는 `aiohttp`나 `httpx`의 비동기 클라이언트를 써요. 파이썬의 GIL 때문에 스레드로는 CPU 계산이 빨라지지 않아요.

## 자주 만나는 표준 라이브러리
`os`와 `pathlib`(경로), `sys`(인자·종료), `json`(`json.loads`, `json.dumps(obj, ensure_ascii=False)`), `csv`, `re`(정규식), `datetime`(날짜), `random`, `math`, `collections`(Counter, deque, defaultdict), `itertools`(조합·순열·chain), `functools`(lru_cache, partial), `argparse`(명령줄 옵션), `logging`(print 대신 로그), `subprocess`(외부 명령 실행), `urllib.request`, `sqlite3`(내장 DB), `unittest`, `threading`, `typing`이 있어요. 한글이 들어간 JSON을 저장할 땐 `ensure_ascii=False`와 `encoding="utf-8"`을 같이 써요.
