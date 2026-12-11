# 서버 브라우저 (설치 없이 사이트 누르고 입력하기)

Taloric 에게 "쿠팡에서 생수 최저가 찾아 줘"처럼 말하면, 확장 없이도 Taloric 서버의 가상 브라우저가 사이트를 열고 한 단계씩 누르고 입력한다. 로그인한 사람이 쓴다. 확장(`docs/browse-ext.md`)이 연결돼 있으면 확장(내 크롬 탭)이 먼저다.

## 어떤 브라우저를 쓰나

1. Oracle 서버의 헤드리스 크롬(`oracle/tools` 의 browser 도구, `docs/oracle-tools.md`)이 먼저다. 시간 제한이 없고 Cloudflare 의 하루 10분 한도를 쓰지 않는다. Worker 변수 `ORACLE_TOOLS_URL` 이 있고 `ORACLE_TOKEN` 이 있어야 켜진다.
2. Oracle 이 응답하지 못하면(꺼짐·네트워크·시작 실패) 그 일은 Cloudflare Browser Run(바인딩 `BROWSER`)으로 하고, 60초 동안은 Oracle 에 다시 묻지 않는다. Oracle 이 "자리 없음"(429)이면 살아 있다고 보고 다음에도 묻는다.
3. 일 하나는 처음 열린 쪽에서 끝까지 한다(표 `sid` 의 세션 번호가 `o_` 로 시작하면 Oracle). Oracle 만 있고 `BROWSER` 바인딩이 없어도 켜지고, 둘 다 없으면 꺼진다. `WEB_ORACLE=off` 로 Oracle 만 끌 수 있다.

## 어떻게 도나

머리는 확장 때와 같은 `js/browse.js`(하이쿠가 화면 글을 보고 다음 동작 하나를 JSON 으로, 최대 20단계)이고, 손만 다르다. 카드가 `TaloricBrowse.runTask` 를 돌리되 확장 대신 knowledge Worker 의 `/web/*` 를 부른다.

1. `begin` 시작 주소 검사 → 한도 세기 → 브라우저 열기(`worker/knowledge/cdp.js`) → 이동. 서명된 표(`sid`)를 받는다.
2. 한 단계마다 `snap`(화면 요소 읽기 + 작은 화면 사진) → AI 가 동작 하나 선택 → `act`(진짜 마우스·키보드 입력). 부를 때마다 새 표를 돌려주므로 화면은 받은 최신 표를 쓴다.
3. `end` 에서 브라우저를 닫는다(열려 있는 동안 비용이 든다). 실패·중단도 모두 닫는다.

Worker 는 단계 사이에 상태가 없다. 화면 번호(`window.__tl`)는 브라우저 안에, 사람·남은 시간·동작 수·대상 탭은 서명된 표에 있다. 브라우저는 연결을 끊어도 `keep_alive`(2분) 동안 남아 다음 단계가 이어 붙는다.

## 안전장치

| 장치 | 내용 |
|---|---|
| 로그인 | 로그인한 사람만. 한 사람 하루 `WEB_USER_DAY`(5)번, 서비스 전체 하루 `WEB_DAY_MAX`(30)번(SQL `taloric_web_hit`). 관리자는 사람 한도에서 빠진다. |
| 사설망 차단(SSRF) | (Oracle 크롬은 이 검사에 더해 `oracle/tools/netguard.js` 프록시로만 밖에 나간다: 안쪽 주소는 크롬이 직접 못 닿는다.) https·443·공개 이름만. IP 주소, localhost, 점 없는 이름, `.local/.internal` 같은 끝말, 비밀번호가 든 주소는 거절. 이름을 DoH 로 실제 주소로 풀어 사설·내부 주소(10.x, 192.168.x, 169.254.x, ::1 …)면 막고, 페이지가 보내는 문서 요청(이동·리다이렉트)도 같은 검사를 거친다. 허용 밖에 닿으면 빈 페이지로 돌리고 멈춘다. |
| 위험한 동작 | 돈·삭제·전송·가입·로그아웃·POST 양식은 AI 말과 무관하게 서버가 알아채 `confirm` 오류를 돌려주고, 카드가 무엇을 누르려는지 글과 테두리 친 화면 사진으로 보여 준 뒤 「허용」을 눌러야만 한다(100초 안에 안 누르면 건너뜀). |
| 비밀 칸 | 비밀번호·카드·인증번호 칸에는 입력하지 않고, 카드번호(Luhn 통과 13~19자리)처럼 보이는 글도 입력하지 않는다. |
| 범위 | 일 하나는 최대 6분(`WEB_TASK_MS`), 동작 30번(`WEB_MAX_ACTS`). 표는 사람에게 묶여 있어 다른 사람이 못 쓴다. 분당 요청은 IP 별 `WEB_PER_MIN`(120). |
| 중단 | 카드의 「중단」. 서버 브라우저를 바로 닫는다. |
| 끄기 | Worker 변수 `WEB=off`(화면에는 안 보임), `BROWSER` 바인딩이 없으면 자동으로 꺼진다. 화면 설정 `webrun: { enabled: false }` 로도 끌 수 있다. |

## 한계

- 이 브라우저에는 로그인된 계정이 없다. 로그인이 필요한 사이트는 못 하고, AI 가 그렇게 알린다(로그인이 필요하면 확장).
- Cloudflare 의 브라우저는 항상 봇으로 표시된다. 캡차나 로봇 확인을 하는 사이트는 막힐 수 있고, 우회하지 않는다.
- 맨 위 문서만 읽는다(iframe·닫힌 shadow DOM 안은 못 봄). 파일 올리기·드래그·다운로드는 못 한다.
- Cloudflare 브라우저 한도(Oracle 이 못 할 때의 되돌림 길에만 해당): 무료 플랜은 계정 전체 하루 10분·동시 3개, 유료(Workers Paid)는 한 달 10시간 포함 + 초과분 시간당 $0.09. 무료 한도가 차면 `browser_limit` 로 "오늘은 더 열 수 없어요".

## 올리는 순서

1. SQL: `supabase/migrations/20261211000000_taloric_web.sql`(표 1개와 함수 1개, DELETE 없음, 여러 번 실행해도 안전). 없으면 `/web/begin` 이 `setup`(503)을 돌려주고 카드는 "아직 쓸 수 없어요"라고만 한다.
2. Oracle 쪽은 `docs/oracle-tools.md` 와 `taloric-handoff/46_oracle_tools_설치.md` 를 따른다(없어도 Cloudflare 로 돈다).
3. 머지하면 Workers Builds 가 `wrangler.toml` 의 `[browser] binding = "BROWSER"` 와 함께 올린다. 변수·비밀 값은 그대로 남는다(`keep_vars`).

## 시험

```
node test/browse.test.js                  # 머리: 서버 판 프롬프트, 확인·건너뛰기·중단, 표 갈아 쓰기, 실패해도 닫기
node test/browse-browser.test.js          # 카드: 확장이 없어도 로그인하면 후보, 허용·건너뛰기·중단 단추, 화면 사진
node oracle/tools/tools.test.mjs          # Oracle 도구 서버(cd oracle/tools && npm ci 한 뒤)
node worker/knowledge/webrun.test.mjs     # 손: 주소·사설 주소 거르기, 표 서명, 한도, 위험 승인, 비밀 칸, 리다이렉트 차단. Playwright 크롬이 있으면 진짜 CDP 로 끝에서 끝까지
```
