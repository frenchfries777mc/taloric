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

## 올리는 법

`oracle/tools/setup.sh`(서고를 깐 뒤) → 터널에 공개 이름 `tools` → `http://localhost:8792` 추가 → Worker 변수 `ORACLE_TOOLS_URL`. 한 화면 안내는 `taloric-handoff/46_oracle_tools_설치.md`.
