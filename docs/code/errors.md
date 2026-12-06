# Taloric 코딩 자료: 자주 만나는 오류 메시지와 해결

## Cannot read properties of undefined (reading 'x')
자바스크립트 오류 "TypeError: Cannot read properties of undefined (reading 'name')"는 값이 undefined(또는 null)인 변수에서 속성을 읽으려 했다는 뜻이에요. 원인은 비동기 데이터가 아직 도착하지 않았는데 쓰거나, 배열 인덱스가 범위를 벗어나거나, API 응답 모양이 예상과 다르거나, 변수 이름을 잘못 쓴 경우예요. 해결: 오류 메시지의 줄 번호에서 점(.) 바로 앞 값이 무엇인지 `console.log`로 확인하고, 옵셔널 체이닝 `user?.name`이나 기본값 `data ?? []`으로 방어하고, 왜 비어 있는지 근본 원인(로딩 순서, 응답 구조)을 찾아요. 리액트에서는 데이터가 오기 전 첫 렌더에서 자주 터져서 로딩 상태를 먼저 처리해요.

## x is not defined 와 x is not a function
`ReferenceError: x is not defined`는 선언하지 않은 이름을 썼다는 뜻이에요(오타, import 누락, 범위 밖 접근, 대소문자 틀림). `TypeError: x is not a function`은 함수가 아닌 값을 호출했다는 뜻이에요(import 이름이 틀려 undefined, 기본 export와 이름 export를 혼동, 배열에 문자열 메서드를 호출, 콜백 인자를 안 넘김, `.map`을 객체에 호출). 확인: `typeof x`와 `console.log(x)`로 실제 값을 보고, import 문과 export 이름이 같은지, 패키지 버전에서 그 함수가 있는지 확인해요. `x.map is not a function`은 대부분 배열이 아닌 값(객체, undefined)에 map을 쓴 것이에요.

## 파이썬 IndentationError와 SyntaxError
`IndentationError: unexpected indent` 또는 `expected an indented block`은 들여쓰기가 맞지 않다는 뜻이에요. 파이썬은 들여쓰기로 블록을 구분해서 같은 블록은 같은 칸 수여야 하고, 탭과 공백을 섞으면 안 돼요(편집기에서 공백 4칸으로 통일). `:`를 빼먹거나(`if x == 1` 뒤), 괄호·따옴표가 닫히지 않으면 `SyntaxError`예요. 오류가 가리킨 줄이 아니라 바로 앞 줄의 닫히지 않은 괄호가 원인인 경우가 많아요. 파이썬 2식 `print "a"`는 3에서 오류이고 `print("a")`로 써야 해요. `=`(대입)과 `==`(비교)를 혼동해도 SyntaxError가 나요.

## 파이썬 ModuleNotFoundError와 ImportError
`ModuleNotFoundError: No module named 'requests'`는 그 패키지가 지금 쓰는 파이썬 환경에 설치되지 않았다는 뜻이에요. 해결: `python -m pip install requests`(실행하는 파이썬과 같은 pip를 쓰기 위해 `python -m pip`를 권장), 가상환경을 켰는지 확인, 편집기의 인터프리터 선택이 맞는지 확인해요. 패키지 설치 이름과 import 이름이 다른 경우가 있어요(`pip install pillow` → `import PIL`, `opencv-python` → `import cv2`, `scikit-learn` → `import sklearn`). 내 파일 이름을 `requests.py`, `random.py`처럼 라이브러리와 같게 지으면 내 파일을 먼저 가져와서 ImportError가 나요.

## 파이썬 KeyError, IndexError, TypeError, AttributeError
`KeyError: 'name'`은 딕셔너리에 없는 키를 읽었어요(`d.get("name")`이나 `in` 검사로 확인). `IndexError: list index out of range`는 리스트 길이 밖 위치를 읽었어요(길이 `len(a)`와 0부터 시작하는 인덱스를 확인, 빈 리스트 주의). `TypeError: unsupported operand type(s) for +: 'int' and 'str'`은 숫자와 문자열을 더하는 식의 타입 불일치로 `int()`, `str()` 변환이 필요해요(`input()`은 항상 문자열). `AttributeError: 'NoneType' object has no attribute 'x'`는 None에서 속성을 찾았다는 뜻으로 앞선 함수가 값을 반환하지 않았거나(`return` 빠짐, `list.sort()`는 None 반환) 검색이 실패한 경우예요. `UnboundLocalError`는 함수 안에서 바깥 변수를 대입하려 할 때 `global`/`nonlocal`이 필요해서 생겨요.

## CORS 오류: blocked by CORS policy
브라우저 콘솔의 "Access to fetch at ... has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header"는 서버가 내 사이트(출처)에서 오는 요청을 허용하는 헤더를 주지 않았다는 뜻이에요. 서버나 프록시(Worker, 백엔드)에서 `Access-Control-Allow-Origin`을 응답에 넣고, 사전 요청(OPTIONS)에도 올바르게 응답해야 해요. 프런트엔드 코드만으로는 해결할 수 없어요. 개발 중에는 개발 서버의 프록시 기능을 쓰거나 같은 도메인의 서버가 대신 호출(프록시)하게 해요. 사전 요청이 실패하면 보통 `Authorization`이나 `Content-Type: application/json` 헤더 허용이 빠진 거예요. 쿠키를 보낼 땐 Allow-Origin에 `*`를 쓸 수 없어요. 상태 코드가 4xx·5xx인 응답에 CORS 헤더가 없어서 CORS 오류처럼 보이는 경우도 있어서 네트워크 탭에서 실제 상태를 확인해요.

## npm 오류: ERESOLVE, EACCES, MODULE_NOT_FOUND
`npm ERR! ERESOLVE unable to resolve dependency tree`는 패키지들의 요구 버전이 충돌한다는 뜻이에요. 호환되는 버전으로 맞추는 게 정석이고 급하면 `--legacy-peer-deps`를 쓰지만 나중에 문제가 될 수 있어요. `EACCES permission denied`는 전역 설치 폴더 권한 문제라서 `sudo`로 해결하려 하지 말고 nvm으로 Node를 설치하거나 npm의 prefix를 바꿔요. `Error: Cannot find module 'x'`는 설치 안 됨(`npm install`), 경로 오타, 대소문자(리눅스는 구분) 문제예요. 이상하면 `node_modules`와 `package-lock.json`을 지우고 `npm install`을 다시 해요(락 파일은 신중히). Node 버전 요구는 `node -v`와 package.json의 `engines`를 확인해요.

## EADDRINUSE와 ECONNREFUSED
`Error: listen EADDRINUSE: address already in use :::3000`은 그 포트를 이미 다른 프로세스가 쓰고 있다는 뜻이에요. `lsof -i :3000`이나 `ss -ltnp | grep 3000`으로 찾아 종료하거나 다른 포트를 써요(이전에 켜 둔 개발 서버가 남아 있는 경우가 많아요). `ECONNREFUSED 127.0.0.1:5432`는 그 주소·포트에서 듣는 서버가 없다는 뜻이에요: DB나 서버가 안 켜졌는지, 포트와 호스트가 맞는지, 도커 컨테이너 안에서 `localhost`를 쓰고 있지 않은지(컨테이너 이름이나 `host.docker.internal` 사용), 방화벽이 막았는지 확인해요. `ETIMEDOUT`은 응답이 없어서 시간 초과, `ENOTFOUND`는 도메인 이름을 못 찾은 거예요(DNS, 오타).

## git push rejected와 흔한 git 오류
`! [rejected] main -> main (fetch first)` 또는 `non-fast-forward`는 원격에 내게 없는 커밋이 있다는 뜻이에요. `git pull --rebase` 후 다시 push해요(강제 push는 남의 작업을 덮을 수 있어요). `fatal: not a git repository`는 git 저장소 폴더가 아니라는 뜻(`git init` 또는 폴더 위치 확인), `Permission denied (publickey)`는 SSH 키가 등록되지 않았다는 뜻, `remote: Permission to ... denied`나 `Authentication failed`는 토큰·권한 문제예요(비밀번호 인증은 중단되어 개인 액세스 토큰을 써요). `error: Your local changes would be overwritten by merge`는 커밋이나 stash 후 다시 시도해요. `detached HEAD`는 브랜치가 아닌 특정 커밋을 보고 있는 상태라서 `git switch -c 새브랜치`로 브랜치를 만들어 이어가요.

## Permission denied와 command not found
`Permission denied`는 파일 권한이 없다는 뜻이에요. 스크립트는 `chmod +x 파일`로 실행 권한을 주고, 읽기·쓰기 권한은 `ls -l`로 소유자와 권한을 확인해요. 시스템 폴더 작업은 `sudo`가 필요하지만 `sudo`를 습관적으로 붙이면 파일 소유자가 root로 바뀌어 나중에 더 꼬여요. `command not found`는 프로그램이 설치되지 않았거나 PATH에 없다는 뜻이에요(`which 명령`, `echo $PATH` 확인, 설치 후 새 터미널 열기). 윈도우 PowerShell의 "스크립트 실행 안 됨"은 실행 정책 때문이에요. 윈도우 줄바꿈(CRLF)이 든 셸 스크립트는 `\r` 때문에 `bad interpreter` 오류가 나서 LF로 바꿔요.

## HTTP 오류 400, 401, 403, 404, 500, 502
400은 요청 형식이 잘못됐어요(JSON 문법, 필수 값 누락, Content-Type). 401은 인증이 안 됐어요(토큰 없음·만료·형식 `Bearer 토큰` 확인). 403은 인증은 됐지만 권한이 없어요(역할, API 키 권한, 접근 제한, 봇 차단). 404는 주소나 리소스가 없어요(경로 오타, 슬래시, 라우팅 설정, 배포 안 됨). 429는 호출 한도 초과예요(재시도 간격을 늘림). 500은 서버 코드 오류이니 서버 로그를 봐요. 502/504는 앞단(프록시·CDN)이 뒤쪽 서버에서 응답을 못 받았어요(서버 다운, 시간 초과). 프런트에서 오류를 볼 땐 네트워크 탭의 요청 URL, 상태, 응답 본문을 먼저 확인해요.

## SQL 오류: syntax error, 중복 키, 외래키 위반
`syntax error at or near "..."`는 지정한 위치 바로 앞뒤에 문법 오류가 있어요(쉼표, 따옴표, 예약어를 컬럼 이름으로 사용). `column "x" does not exist`는 컬럼 이름 오타나 대소문자 따옴표 문제(PostgreSQL은 따옴표 없으면 소문자로 바꿔요), `relation "t" does not exist`는 테이블이 없거나 스키마(`public.`)가 달라요. `duplicate key value violates unique constraint`는 유일해야 하는 값이 이미 있다는 뜻이라서 UPSERT를 쓰거나 중복 확인을 해요. `violates foreign key constraint`는 없는 부모 행을 참조하거나 자식이 있는 부모를 지우려 했다는 뜻이에요. `column must appear in the GROUP BY clause`는 집계하지 않은 컬럼을 GROUP BY에 넣거나 집계 함수로 감싸요. `permission denied for table`은 권한이나 RLS 정책 문제예요.

## 리액트 오류: Hooks, key, 무한 렌더링
`Invalid hook call`은 훅을 함수 컴포넌트나 커스텀 훅 최상위 밖(조건문, 반복문, 일반 함수 안)에서 부르거나, 리액트가 두 벌 설치된 경우예요. `Warning: Each child in a list should have a unique "key" prop`은 `map`으로 만든 목록에 안정적이고 유일한 `key`(보통 id, 배열 인덱스는 순서가 바뀌면 문제)를 주라는 뜻이에요. `Too many re-renders`와 무한 루프는 렌더 중에 `setState`를 직접 호출했거나(`onClick={setX(1)}` 대신 `onClick={() => setX(1)}`), `useEffect`의 의존성 배열 안 객체·함수가 매 렌더마다 새로 만들어져 effect가 계속 다시 실행되는 경우예요. 상태를 바꿨는데 화면이 안 바뀌면 객체나 배열을 직접 수정하지 않았는지(새 값을 만들어 set) 확인해요.

## 메모리와 디스크 오류
`JavaScript heap out of memory`는 Node 메모리 한도 초과예요(`NODE_OPTIONS=--max-old-space-size=4096`으로 늘리거나, 큰 데이터를 스트림·분할로 처리하고 메모리 누수를 찾아요). 파이썬 `MemoryError`와 리눅스의 `Killed`(OOM killer)도 같은 종류예요: 데이터를 청크로 읽기, 불필요한 복사 제거, 더 큰 서버를 써요. `ENOSPC: no space left on device`는 디스크가 가득 찼다는 뜻이라 `df -h`, `du -sh *`로 큰 것을 찾아 정리해요(로그, 도커 이미지, node_modules). 도커에서는 `docker system prune`으로 정리해요(볼륨 삭제는 데이터 손실에 주의). 파일을 열어 둔 프로세스가 있으면 지워도 공간이 안 돌아와요.

## 무한 루프, 느림, 멈춤 점검
프로그램이 멈추거나 CPU가 100%이면 무한 루프나 종료 조건 오류, 정규식 재앙적 백트래킹, 데이터 폭증이 원인일 수 있어요. 방법: 반복 안에서 상태가 실제로 바뀌는지 로그로 확인, 입력 크기를 줄여서 재현, 중단점 디버거로 멈춘 곳 확인(`Ctrl+C` 후 스택 트레이스 보기, 파이썬 `faulthandler`, Node `--inspect`), 프로파일러로 가장 오래 걸리는 함수 찾기. 웹이 느리면 브라우저 개발자 도구의 Network와 Performance 탭, 서버는 느린 쿼리 로그와 EXPLAIN을 봐요. `while True`에는 항상 `break` 조건이 있어야 하고, 재귀에는 종료 조건이 있어야 해요.
