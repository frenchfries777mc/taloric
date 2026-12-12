# Taloric 코딩 자료: Cloudflare Workers

## Cloudflare Workers란
Cloudflare Workers는 코드를 Cloudflare의 전 세계 서버(엣지)에서 실행하는 서버리스 플랫폼이에요. 자바스크립트/타입스크립트(그리고 WebAssembly, 일부 Python)로 작성하고, 컨테이너나 서버 관리 없이 요청이 오면 실행돼요. V8 격리(isolate) 방식이라 시작이 거의 즉시고(콜드 스타트가 거의 없음), Node.js 전체가 아니라 웹 표준 API(`fetch`, `Request`, `Response`, `URL`, `crypto`)가 기본이에요. Node 호환 API는 `nodejs_compat` 플래그로 일부 켜요. 사용량 과금이며 무료 플랜 한도가 있어요(한도 수치는 바뀔 수 있으니 공식 문서 확인).

## Worker 기본 구조
```
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/hello") return new Response("안녕");
    return new Response("Not found", { status: 404 });
  }
};
```
`fetch` 핸들러가 HTTP 요청을 받아 `Response`를 돌려줘요. `env`는 바인딩(KV, D1, R2, 비밀 값, 변수)이 담긴 객체이고, `ctx`에는 `ctx.waitUntil(promise)`(응답을 보낸 뒤에도 끝까지 실행할 일, 예: 로그 저장)와 `ctx.passThroughOnException()`이 있어요. 전역 변수에 요청별 상태를 저장하면 같은 격리를 재사용하는 다른 요청과 섞일 수 있으니 피해요.

## wrangler 사용법
wrangler는 Workers 공식 명령줄 도구예요. `npm create cloudflare@latest`로 프로젝트 생성, `npx wrangler dev`(로컬 개발 서버), `npx wrangler deploy`(배포), `npx wrangler tail`(실시간 로그), `npx wrangler login`(로그인)이에요. 설정은 `wrangler.toml`이나 `wrangler.jsonc`에 `name`, `main`(진입 파일), `compatibility_date`(동작 버전을 고정하는 날짜), 바인딩, `[triggers]`(cron), 라우트를 적어요. `compatibility_date`를 안 올리면 새 동작이 적용되지 않으니 새 프로젝트는 최근 날짜로 시작해요.

## 환경 변수와 비밀 값(secrets)
일반 변수는 wrangler 설정의 `[vars]`에 적고 코드에서는 `env.NAME`으로 읽어요(설정 파일은 깃에 올라가니 비밀 값은 넣지 않아요). 비밀 값은 `npx wrangler secret put API_KEY`로 암호화 저장하고 로컬 개발은 `.dev.vars` 파일(깃에 올리지 않기)에 적어요. 대시보드에서도 설정할 수 있어요. 비밀 값을 응답이나 로그에 출력하지 않도록 주의해요. 브라우저로 내려가는 코드에는 비밀 키를 절대 넣지 않고, 외부 API 호출은 Worker가 대신 해요.

## KV 저장소
Workers KV는 전 세계에 캐시되는 키-값 저장소로 읽기가 많고 쓰기가 적은 데이터(설정, 캐시, 짧은 세션)에 알맞아요. 바인딩 `env.MY_KV`로 `await env.MY_KV.get("key")`, `put("key", value, { expirationTtl: 3600 })`, `delete`, `list({ prefix })`를 써요. 값 변경이 모든 지역에 퍼지는 데 시간이 걸리는 최종 일관성이라(최대 약 1분) 방금 쓴 값을 바로 다른 곳에서 읽는 로직이나 카운터처럼 정확한 값이 필요한 용도에는 맞지 않아요. 그런 곳엔 Durable Objects나 D1을 써요. 값 크기와 키 이름 길이에는 제한이 있어요.

## D1 데이터베이스
D1은 Cloudflare의 서버리스 SQLite 데이터베이스예요. 바인딩 `env.DB`로 `await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first()`, 여러 건은 `.all()`, 쓰기는 `.run()`, 여러 문장을 한 번에 원자적으로는 `env.DB.batch([...])`를 써요. 항상 `bind`로 값을 넘겨서 SQL 인젝션을 막아요. 마이그레이션은 `wrangler d1 migrations create/apply`, 로컬 시험은 `--local`이에요. SQLite 문법이라 PostgreSQL 전용 기능(jsonb 연산자 등)은 없어요. 데이터베이스 크기와 요청 한도가 있어서 아주 큰 서비스는 다른 DB를 함께 고려해요.

## R2 객체 저장소
R2는 S3 호환 객체 저장소로, 이미지·동영상·백업 같은 큰 파일에 쓰고 외부로 나가는 전송(egress) 요금이 없는 것이 특징이에요. 바인딩 `env.BUCKET`으로 `await env.BUCKET.put("a.png", body)`, `get("a.png")`(결과의 `.body`를 Response에 넘기면 스트리밍), `delete`, `list`를 써요. S3 API 호환이라 aws-sdk로도 접근할 수 있고 서명된 URL로 직접 업로드시킬 수도 있어요. 공개 접근은 커스텀 도메인이나 Worker를 거쳐 열어요.

## Workers AI와 Vectorize
Workers AI는 Cloudflare 네트워크에서 모델(텍스트 생성, 임베딩, 이미지, 음성 인식 등)을 실행하는 서비스예요. 바인딩 `env.AI`로 `await env.AI.run("@cf/meta/llama-3.1-8b-instruct", { messages: [...] })`처럼 호출해요(모델 이름은 카탈로그에서 확인하며 바뀔 수 있어요). 임베딩 모델과 Vectorize(벡터 데이터베이스)를 합치면 의미 검색(RAG)을 Cloudflare 안에서 만들 수 있어요. 무료 사용량은 일일 한도(뉴런 단위)가 있어요. LoRA 어댑터는 호환되는 모델만 지원해서 모델마다 가능 여부가 달라요.

## Durable Objects
Durable Objects는 이름(또는 ID) 하나당 정확히 하나만 존재하는 상태 있는 Worker예요. 같은 ID로 오는 모든 요청이 한 인스턴스로 모이고 그 안에서 순서대로 처리돼서, 카운터, 채팅방, 실시간 협업, 속도 제한, 예약 같은 "한곳에서 조율해야 하는 상태"를 안전하게 만들 수 있어요. 내부 저장소(`ctx.storage`, SQLite 기반)는 강한 일관성을 가져요. WebSocket을 모아 중계하는 방에도 알맞아요. KV와 달리 쓰고 바로 읽어도 일관돼요. 한 객체가 처리할 수 있는 처리량에는 한계가 있어서 방·사용자별로 쪼개서 써요.

## 제한과 흔한 오류
Worker 요청 하나의 CPU 시간, 메모리, 서브요청 수에는 제한이 있고 플랜(무료/유료)마다 달라요. 오래 걸리는 일을 한 요청에서 처리하면 시간 초과가 나서 `ctx.waitUntil`, Queues, Workflows, Cron으로 나눠요. "Error 1101"은 Worker 코드에서 예외가 났다는 뜻이라 `wrangler tail`로 로그를 봐요. 1102는 자원 한도 초과예요. 같은 도메인의 다른 Worker로 `fetch`할 때는 서비스 바인딩을 써요. 요청 본문은 한 번만 읽을 수 있어서 두 번 읽으려면 `request.clone()`을 해요.

## CORS와 라우팅 처리
브라우저에서 호출되는 Worker API는 CORS를 직접 처리해야 해요. `OPTIONS` 요청에 `204`와 `Access-Control-Allow-Origin`, `-Methods`, `-Headers`를 돌려주고, 일반 응답에도 `Access-Control-Allow-Origin`을 붙여요. 허용 도메인은 `*` 대신 목록에서 `Origin`과 비교해 맞는 것만 돌려주는 게 안전해요. 경로 분기는 `new URL(request.url).pathname`으로 하거나 Hono, itty-router 같은 가벼운 라우터를 써요. 응답에 `Response.json(data)`와 `headers`를 지정하고, 에러도 JSON으로 통일해요.

## Cron 트리거와 Pages
정기 실행은 wrangler 설정의 `[triggers] crons = ["0 * * * *"]`로 등록하고 `scheduled(event, env, ctx)` 핸들러를 만들어요(시간은 UTC 기준이에요). 정적 사이트와 프런트엔드 프레임워크 배포는 Cloudflare Pages 또는 Workers의 정적 자산(assets) 기능을 써요. 도메인 연결은 Cloudflare DNS에서 Worker 라우트나 커스텀 도메인으로 해요. 새 프로젝트는 Pages보다 Workers(정적 자산 포함)를 권장하는 흐름이라 공식 문서의 최신 안내를 확인하세요. 배포 연동은 GitHub 저장소를 연결하면 push 때마다 자동 빌드·배포돼요.
