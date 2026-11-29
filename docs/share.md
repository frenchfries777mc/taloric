# 대화 공유 링크 (1단계: 보기만)

로그인한 사람이 지금 보는 대화를 링크로 내보낸다. 링크를 아는 사람은 **로그인 없이** 읽고, 버튼 하나로 자기 브라우저 안에 복사해서 이어 쓴다(서버에는 아무것도 안 쌓인다). 같이 쓰기(방)는 2단계.

- 파일: `js/share.js`, `css/share.css`, SQL `supabase/migrations/20261129600000_taloric_shares.sql`(핸드오프 `18_sql_shares.sql`).
- 시험: `node test/share.test.js`, `node test/share-browser.test.js`, SQL은 `psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129500000_taloric_chats.sql -f supabase/migrations/20261129600000_taloric_shares.sql -f supabase/tests/shares.test.sql`.
- 설정 스위치 없음. 로그인 전 공유 버튼은 잠긴 모양이고 누르면 로그인 창. SQL 적용 전에는 버튼이 숨는다.

## 동작
- 공유 창: 기간(7일·30일·계속, 기본 30일)과 **공유되는 내용 미리보기**. 메시지마다 체크로 뺄 수 있고, 가려질 값은 `가려짐`으로 보인다.
- 만들기: 브라우저가 대화를 먼저 계정에 올린 뒤(`TaloricChatSync.pushNow`) 서버 함수 `taloric_share_create(chat, updated, ttl, skip)` 를 부른다. 서버가 **`taloric_chats` 의 내 행**에서 직접 읽고 비밀 값을 다시 가려 사본으로 저장한다. 브라우저가 보낸 글은 쓰지 않는다.
- 같은 대화를 다시 공유하면 링크는 그대로이고 내용과 만료만 바뀐다("최신으로 갱신"). 대화 하나에 링크 하나.
- 중지: 표에서 줄 삭제 → 링크는 바로 "공유가 끝났어요". 원본 대화를 지우거나 계정 저장 한도로 정리돼도 공유가 같이 끝난다(DB 트리거). 만료된 줄은 읽히지 않고 새로 만들 때 청소된다.
- 링크: `https://<주소>/#/s/<토큰 22자>`. `#` 뒤라서 서버 기록과 Referer 로 새지 않는다. 토큰은 서버가 만든 무작위 값. 읽는 길은 `taloric_share_open(토큰)` 하나뿐(anon 가능, 틀린·만료·없는 토큰은 모두 같은 null).
- 링크를 연 화면: 읽기 전용 띠(남은 날), 말풍선(마크다운은 안전하게), 허용된 주소의 출처만. `내 대화로 이어 쓰기`는 새 대화로 복사하고 기억 추출 대상에서 뺀다.

## 가리기(서버와 브라우저가 같은 규칙)
`taloric_share_redact`(SQL)와 `redact`(`js/share.js`)는 같은 규칙이고, 같은 시험 문장으로 둘 다 확인한다. 키(sk-, ghp_, AKIA, AIza, xox…), JWT, Bearer, 개인 키 블록, `password/secret/token/비밀번호:` 뒤 값, 32자 이상 섞인 긴 코드, 이메일, 전화번호, 주민번호·카드번호 모양. 한글에 붙어 있어도 가린다. 정규식이라 모든 비밀을 못 잡으므로 미리보기에서 직접 뺄 수 있게 했다.

## 한도
한 사람 활성 공유 20개, 한 시간에 새 링크 10개, 공유 하나 256KB(메시지 4,000자·200개), 표 전체 20MB. 넘으면 새 링크가 거절된다(문구는 `errText`).
