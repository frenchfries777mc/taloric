# Taloric 코딩 자료: Redis, MongoDB, GitHub Actions, Supabase, 그 외 도구

## Redis 기본
Redis는 메모리에 데이터를 두는 키-값 저장소라서 매우 빠르고 캐시, 세션, 순위표, 속도 제한, 작업 대기열에 써요. 자료구조가 풍부해요: 문자열 `SET key value EX 60`(60초 후 만료)과 `GET`, 해시 `HSET`/`HGET`, 리스트 `LPUSH`/`RPOP`(큐), 집합 `SADD`, 정렬 집합 `ZADD`/`ZRANGE`(순위표), `INCR`(원자적 카운터), 발행·구독 `PUBLISH`/`SUBSCRIBE`예요. 데이터가 메모리에 있어서 크기 한계가 있고 재시작 때 사라질 수 있어서 영속화(RDB 스냅샷, AOF 로그)를 설정해요. 만료 시간(TTL)을 안 주면 캐시가 계속 쌓여요. 기본 포트는 6379이고 외부에 비밀번호 없이 열면 안 돼요. 오래 걸리는 `KEYS *` 대신 `SCAN`을 써요.

## MongoDB와 NoSQL
MongoDB는 JSON과 비슷한 문서(BSON)를 컬렉션에 저장하는 NoSQL 데이터베이스예요. 스키마가 유연해서 모양이 자주 바뀌는 데이터에 편하지만 테이블 조인과 엄격한 제약은 약해요. 쿼리: `db.users.find({ age: { $gt: 20 } })`, `insertOne`, `updateOne({_id}, { $set: { name: "새" } })`, `deleteOne`, 집계 파이프라인 `aggregate([{ $match }, { $group }])`예요. 자주 검색하는 필드에는 `createIndex`를 만들어요. 관계가 많고 정합성이 중요하면 관계형(PostgreSQL)이, 문서 단위로 읽고 쓰는 데이터와 빠른 개발에는 문서형이 어울려요. NoSQL이 항상 더 빠르다는 건 오해예요.

## SQLite
SQLite는 서버 없이 파일 하나로 동작하는 내장형 관계형 데이터베이스예요. 설치가 필요 없고 파이썬(`import sqlite3`), 안드로이드, 브라우저, 앱 설정 저장에 쓰이고 Cloudflare D1의 바탕이에요. 읽기는 빠르고 동시에 쓰기는 한 번에 하나만 가능(WAL 모드로 개선)해서 동시 쓰기가 많은 대형 서비스에는 알맞지 않아요. 타입은 유연해서(컬럼 타입이 느슨함) 엄격하게 하려면 `STRICT` 테이블을 써요. `PRAGMA foreign_keys = ON`을 켜야 외래키가 검사돼요. 작은 규모의 서비스나 시험, 배포 쉬움이 필요할 때 좋은 선택이에요.

## GitHub Actions 워크플로 작성
저장소의 `.github/workflows/ci.yml`에 자동화를 적어요.
```
name: ci
on:
  push:
    branches: [main]
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npm test
```
`on`은 실행 조건(push, pull_request, `schedule` cron, `workflow_dispatch` 수동), `jobs` 안의 `steps`에서 `uses`(남이 만든 액션)와 `run`(셸 명령)을 써요. 비밀 값은 `${{ secrets.NAME }}`, 작업 간 결과 전달은 artifact나 `needs`, 같은 워크플로가 겹치면 `concurrency`로 제어해요. 외부 PR에서는 비밀 값이 전달되지 않아요. 실행 시간(분)에 한도가 있어요.

## Supabase 구조와 사용
Supabase는 PostgreSQL 위에 인증(Auth), 자동 REST/GraphQL API(PostgREST), 실시간(Realtime), 저장소(Storage), 엣지 함수를 얹은 서비스예요. 브라우저에서는 `createClient(url, anon_key)`로 접속하고 `supabase.from("posts").select("*").eq("user_id", id)`처럼 쿼리하며 보안은 RLS 정책이 맡아요. 서버에서 RLS를 우회하는 관리자 키는 절대 프런트엔드에 넣지 않아요. 로그인은 이메일, 소셜(OAuth), 매직 링크를 지원하고 `auth.uid()`로 현재 사용자를 정책에서 써요. 무료 플랜은 데이터베이스 크기(500MB)와 사용량 한도가 있고 한도에 가까우면 쓰기가 제한될 수 있어요. 마이그레이션 SQL로 스키마를 관리해요.

## Postman, curl 등으로 API 시험하기
API를 만들면 코드를 붙이기 전에 도구로 먼저 호출해 봐요. curl은 명령줄, Postman·Insomnia·Bruno는 화면에서 요청을 저장해 두고 환경 변수(토큰, 주소)로 바꿔 쓰는 도구예요. VS Code의 REST Client 확장은 `.http` 파일에 요청을 적어 바로 실행해요. 확인할 것은 상태 코드, 응답 본문 모양, 응답 시간, 오류 응답 형식, 인증이 없을 때 거부되는지예요. 토큰 같은 비밀 값이 든 요청 컬렉션을 공유하거나 깃에 올리지 않게 주의해요. 문서화는 OpenAPI(Swagger) 명세 파일로 하면 도구가 문서와 클라이언트 코드를 만들어줘요.

## JSON, YAML, TOML, CSV 형식 차이
JSON은 `{ "a": 1 }`처럼 키를 큰따옴표로 쓰고 주석과 마지막 쉼표를 허용하지 않아요(API 교환의 표준). YAML은 들여쓰기로 구조를 표현하고 주석 `#`을 쓸 수 있어서 설정 파일(GitHub Actions, Docker Compose, Kubernetes)에 많이 쓰지만 들여쓰기 실수와 `no`/`yes`가 불리언으로 해석되는 함정이 있어요. TOML은 `[섹션]`과 `key = "value"` 형식으로 사람이 읽고 쓰기 쉬워 설정에 써요(wrangler.toml, pyproject.toml). CSV는 쉼표로 구분한 표 형식으로 한글이 깨지면 엑셀용은 UTF-8 BOM이나 CP949를 확인하고, 값에 쉼표나 줄바꿈이 있으면 큰따옴표로 감싸야 해요.

## 마크다운 문법
마크다운은 간단한 기호로 서식을 표현하는 글쓰기 형식이에요. `# 제목`(`##`, `###`로 단계), `**굵게**`, `*기울임*`, `` `코드` ``, 코드 블록은 ``` 세 개로 감싸고 언어 이름을 붙이면 색이 입혀져요. 목록 `- 항목`이나 `1. 항목`, 링크 `[글자](주소)`, 이미지 `![설명](주소)`, 인용 `> 글`, 표 `| 열 | 열 |` 아래줄 `|---|---|`, 체크박스 `- [ ]`이에요. README.md와 GitHub 이슈·PR 설명, 문서 사이트에 쓰이고 줄바꿈은 빈 줄로 문단을 나누거나 줄 끝에 공백 두 칸이 필요해요.

## 개발 환경 도구: VS Code, 터미널, 패키지 관리자 선택
VS Code는 가장 널리 쓰는 무료 편집기로 확장(Prettier, ESLint, Python, GitLens)과 통합 터미널, 디버거를 써요. 자주 쓰는 단축키: `Ctrl+P`(파일 열기), `Ctrl+Shift+P`(명령 팔레트), `Ctrl+D`(같은 단어 다음 선택), `Alt+↑/↓`(줄 이동), `Ctrl+/`(주석 토글), `F2`(이름 바꾸기). 윈도우에서 리눅스 환경은 WSL로 쓰면 좋아요. 패키지 관리자는 JS는 npm/pnpm/yarn, 파이썬은 pip/uv/poetry, 맥은 Homebrew, 윈도우는 winget을 써요. 팀에서는 편집기 설정(`.editorconfig`, 포매터)과 런타임 버전(`.nvmrc`, `.python-version`)을 저장소에 같이 올려서 환경 차이를 줄여요.
