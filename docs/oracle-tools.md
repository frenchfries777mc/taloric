# Oracle 도구 서버 (Taloric 이 대화 중에 꺼내 쓰는 작은 앱)

Oracle 서버(ff777-host)에 도구 앱을 올려 두면 Taloric 의 Worker 가 같은 방식으로 불러 쓴다. 서고(`oracle/knowledge`, 포트 8791)와 같은 모양이다: 서버는 `127.0.0.1` 에서만 듣고, Cloudflare 터널의 공개 이름(`tools.…`)이 Worker 에만 열어 준다. 서버 코드는 `oracle/tools/`, Worker 쪽은 `worker/knowledge/oracletool.js`.

## 모든 도구가 똑같이 받는 것

| 항목 | 내용 |
|---|---|
| 요청 인증 | `Authorization: Bearer <도구 비밀 값>` + `x-tool-user`(사용자 번호의 해시 32자). 도구 비밀 값은 읽기용 `ORACLE_TOKEN` 에서 HMAC 으로 따로 만든다(`deriveToken`, Worker 도 같은 식으로 만든다). 새 비밀 값을 옮겨 적을 일이 없고, 도구 값이 새도 읽기용 값은 알 수 없다. `ORACLE_TOOLS_TOKEN` 으로 직접 지정할 수도 있다. |
| 시간·크기 제한 | 도구마다 `maxMs`(기본 60초)가 지나면 504, 본문은 도구가 `readJson(최대)` 로 제한, 서버 전체 분당 600번. Worker 쪽 호출도 도구마다 `timeoutMs` 가 있다. |
| 사용자별 한도 | 도구가 일을 열 때 `ctx.lease()` 를 부르면 동시 수·사람별 동시 수·사람별 하루 수를 세고(`limits`), 못 열면 429(`busy`·`user_busy`·`limit`). 서버 메모리에만 있는 한 겹 더 한 안전장치이고, 진짜 한도는 Worker 쪽(예: 서버 브라우저의 `taloric_web_hit`)에 있다. |
| 내부 주소 차단 | 도구가 밖으로 나갈 때는 `netguard.js` 의 프록시만 쓴다: `CONNECT 이름:443` 만 받고, 이름을 서버가 직접 풀어 모든 주소가 공개일 때만 그 주소로 연결한다(127.0.0.1, 사설망, 메타데이터 `169.254.169.254`, IPv6 사설, 숫자 IP, `.local/.internal` 은 거절. 풀 때와 연결할 때 주소가 달라지는 속임수도 안 통한다). |

## 새 도구를 더하는 법

1. `oracle/tools/tools/<이름>.js` 를 만든다(`ping.js` 가 틀). `export default (env) => ({ name, maxMs, limits, http, upgrade?, close? })`. 서버가 `tools/` 의 `_` 로 시작하지 않는 파일을 모두 올린다.
2. `worker/knowledge/oracletool.js` 의 `TOOLS` 에 같은 이름을 한 줄 더한다(`label`, `timeoutMs`).
3. Worker 에서 `callTool(env, '이름', 본문, 사용자번호)` 로 JSON 을 한 번 주고받거나, `toolFetch` 로 직접 부른다(웹소켓은 `Upgrade: websocket` 헤더). Oracle 이 꺼져 있으면 `{ ok:false, err:'off'|'net' }` 가 와서 부르는 쪽이 다른 길로 갈 수 있다.
4. 시험은 `oracle/tools/tools.test.mjs` 에 더한다.

## 도구 목록

- `ping`: 연결 확인과 틀.
- `browser`: 서버 브라우저의 손. Cloudflare Browser Run 이 하던 CDP 대화(`POST /v1/devtools/browser`, 웹소켓 `/v1/devtools/browser/<세션>`)를 그대로 받아 헤드리스 크롬으로 이어 준다. 세션 하나가 크롬 하나이고(임시 프로필, 로그인·쿠키 없음), 연결을 끊어도 `keep_alive` 동안 남으며, 최대 8분이 지나거나 `Browser.close` 면 크롬을 죽이고 폴더를 지운다. 크롬은 `netguard` 프록시로만 나가고 loopback 우회도 끈다. 동시 2개(`TOOLS_BROWSER_MAX`), 사람 하루 40번(`TOOLS_BROWSER_USER_DAY`). 크롬은 Playwright 가 내려받은 것(`oracle/tools/setup.sh`).

- `run`: 코드 실행 확인. 코딩 답에 든 짧은 JS·파이썬(6천 자까지)을 돌려 결과만 돌려준다. 새 사용자·네트워크 공간(`unshare -U -n`, 루프백도 꺼짐)에서 돌고, `prlimit` 으로 메모리(data 384MB)·CPU·프로세스·파일 크기를 묶고, 벽시계 3초(`TOOLS_RUN_WALL_MS`)를 넘으면 프로세스 그룹째 죽인다. 새 임시 폴더, 비밀 없는 환경변수, 빈 표준 입력, 출력 4천 자 제한. `unshare` 가 안 되는 서버면 코드를 돌리지 않고 503 으로 닫는다. 동시 3개, 사람 동시 1개, 하루 200번. 한계: 보통 사용자와 똑같이 세상이 읽을 수 있는 파일은 읽을 수 있다(비밀 값 파일은 root 만 읽게 설치된다).

- `acct`: 전용 계정 관리(목록·넣기·지우기). 비밀번호는 받기만 하고 돌려주지 않는다. 자세히는 `docs/site-accounts.md`.

## 코드 실행 확인 (화면)

Worker `/run`(`worker/knowledge/coderun.js`, 로그인, 사람당 분당 6번, `CODERUN=off` 로 끔) → `run` 도구. 화면(`js/coderun.js`)은 **답을 먼저 보여 준 뒤** 그 답의 맨 앞 ```js·```python 블록을 따로 보내고, 결과를 👍/👎 줄 위에 붙인다. 6.5초 안에 안 오거나 Oracle 이 꺼져 있거나 자리가 없으면 아무것도 안 붙인다(답은 그대로). 입력을 기다리거나 브라우저·네트워크·서버를 쓰는 코드는 돌려 볼 뜻이 없어 부르지 않는다. 그래서 응답이 늦어지는 일은 없고, 결과가 답 아래에 0.1~3초 뒤 나타난다. 시험: `node worker/knowledge/coderun.test.mjs`, `node test/coderun.test.js`.

## 자동 배포

`oracle/knowledge/deploy.sh`(1분 타이머가 부른다)가 먼저 `oracle/tools/deploy.sh` 를 부른다: 코드(`server.js`, `netguard.js`, `vault.js`, `acct-login.js`, `tools/`, `sites/`)나 서비스 파일(`taloric-tools.service`)이 바뀌었으면 문법 검사 → 이전 코드 보관 → 교체 → 재시작 → `/health`, 안 되면 되돌린다. `package.json` 이 바뀐 커밋은 크롬 다운로드가 필요할 수 있어 건드리지 않고 `setup.sh` 를 다시 돌리라고 기록만 한다. 시험: `bash oracle/tools/deploy.test.sh`.

## 올리는 법

자동이다. 서고 자동 배포 타이머(1분)가 `/opt/taloric-tools` 가 없으면 `setup.sh` 를 백그라운드로 한 번 돌린다(기록 `/var/log/taloric-tools-setup.log`, 같은 커밋으로는 한 번만). Cloudflare 쪽은 터널 공개 이름 `tkit.<도메인>` → `http://localhost:8792` 이고, Worker 는 변수 `ORACLE_TOOLS_URL` 이 없으면 `ORACLE_URL`(https://kb.<도메인>)에서 `https://tkit.<도메인>` 을 만들어 쓴다. 손으로 깔 때는 `sudo bash oracle/tools/setup.sh`.
