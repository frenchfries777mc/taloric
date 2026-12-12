# Taloric 코딩 자료: HTTP, REST, 웹 기초

## HTTP 요청과 응답 구조
HTTP는 클라이언트가 요청(request)을 보내고 서버가 응답(response)을 돌려주는 규약이에요. 요청은 시작줄(`GET /users?id=1 HTTP/1.1`), 헤더들, 빈 줄, 본문(body)이고, 응답은 상태줄(`HTTP/1.1 200 OK`), 헤더, 본문이에요. 헤더 예: `Host`, `Content-Type`, `Authorization`, `User-Agent`, `Accept`. HTTP는 요청 사이에 상태를 기억하지 않는(stateless) 프로토콜이라서, 로그인 유지는 쿠키나 토큰으로 해요. 주소(URL)는 `https://호스트:포트/경로?쿼리#해시` 구조예요.

## HTTP 메서드와 멱등성
`GET`은 조회(본문 없음, 안전), `POST`는 생성이나 처리 요청, `PUT`은 전체 교체, `PATCH`는 일부 수정, `DELETE`는 삭제, `HEAD`는 헤더만, `OPTIONS`는 가능한 메서드 확인(CORS 사전 요청)이에요. 멱등(idempotent)은 같은 요청을 여러 번 보내도 결과가 한 번과 같다는 뜻으로, GET·PUT·DELETE는 멱등이고 POST는 아니에요(두 번 보내면 두 개 생성될 수 있어요). 결제처럼 중복이 위험한 POST는 `Idempotency-Key` 헤더로 중복 처리를 막아요. GET으로 데이터를 바꾸면 크롤러나 미리 읽기로 의도치 않게 실행될 수 있어요.

## HTTP 상태 코드
200 OK, 201 Created(생성됨), 204 No Content(본문 없는 성공), 301 영구 이동, 302/307 임시 이동, 304 Not Modified(캐시 그대로 써도 됨), 400 Bad Request(요청 잘못), 401 Unauthorized(인증 안 됨/로그인 필요), 403 Forbidden(권한 없음), 404 Not Found, 405 허용 안 되는 메서드, 409 Conflict(충돌), 413 너무 큰 본문, 422 검증 실패, 429 Too Many Requests(요청 너무 많음), 500 서버 내부 오류, 502 Bad Gateway(뒤쪽 서버 응답 이상), 503 서비스 불가, 504 Gateway Timeout이에요. 앞자리로 2xx 성공, 3xx 이동, 4xx 클라이언트 잘못, 5xx 서버 잘못이에요.

## CORS 이해하기
브라우저는 보안을 위해 다른 출처(origin: 프로토콜+도메인+포트)의 응답을 자바스크립트가 읽는 것을 막아요(동일 출처 정책). 서버가 `Access-Control-Allow-Origin: https://내사이트.com` 헤더로 허용해야 읽을 수 있어요. JSON 전송이나 `Authorization` 헤더처럼 단순하지 않은 요청은 브라우저가 먼저 `OPTIONS` 사전 요청(preflight)을 보내서 `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`를 확인해요. 쿠키를 같이 보내려면 `credentials: "include"`와 `Access-Control-Allow-Credentials: true`가 필요하고, 이때 Allow-Origin에 `*`는 쓸 수 없어요. CORS는 브라우저 규칙이라 서버끼리 호출(curl, 백엔드)에는 적용되지 않아요. CORS 오류는 서버가 고쳐야 해요.

## 쿠키와 세션, 토큰 인증
쿠키는 서버가 `Set-Cookie`로 브라우저에 저장시키고 이후 요청마다 자동으로 보내는 작은 데이터예요. 보안 속성: `HttpOnly`(자바스크립트 접근 차단, XSS 완화), `Secure`(HTTPS만), `SameSite=Lax/Strict`(다른 사이트에서 오는 요청에 쿠키 제한, CSRF 완화), `Max-Age`, `Path`, `Domain`이에요. 세션 방식은 서버가 로그인 상태를 저장하고 쿠키엔 세션 ID만 두며, 토큰(JWT) 방식은 서명된 토큰을 클라이언트가 들고 있다가 `Authorization: Bearer 토큰`으로 보내요. JWT는 만료 전에 서버가 강제로 무효화하기 어려워서 만료를 짧게 하고 갱신 토큰을 함께 써요. 로컬스토리지에 토큰을 두면 XSS에 취약해요.

## JWT 구조
JWT(JSON Web Token)는 점으로 구분된 세 부분 `헤더.페이로드.서명`이고 앞 두 부분은 Base64URL로 인코딩된 JSON이에요. 페이로드(claims)에는 `sub`(주체), `exp`(만료 시각), `iat`(발급 시각), `iss`(발급자) 등이 들어가요. 서명은 위변조를 막을 뿐 내용을 암호화하지 않아서 누구나 페이로드를 읽을 수 있으니 비밀번호 같은 민감 정보를 넣으면 안 돼요. 서버는 매번 서명과 `exp`를 검증해야 하고, 알고리즘을 `none`으로 속이는 공격을 막으려고 허용 알고리즘을 고정해요.

## REST API 설계 원칙
REST API는 자원(resource)을 URL 명사로, 동작을 HTTP 메서드로 표현해요. 좋은 예: `GET /users`(목록), `GET /users/42`, `POST /users`, `PATCH /users/42`, `DELETE /users/42`, `GET /users/42/orders`. 나쁜 예: `/getUser`, `/deleteUser?id=42`. 복수 명사를 쓰고, 필터·정렬·페이지는 쿼리(`?status=open&sort=-created&page=2`)로, 버전은 `/v1/...`로 구분하는 게 흔해요. 응답은 JSON과 알맞은 상태 코드, 오류는 일정한 모양(`{"error": {"code": "...", "message": "..."}}`)으로 통일해요. 새로 만들었으면 201과 `Location` 헤더를 줘요.

## 캐시 헤더
`Cache-Control: max-age=3600`은 1시간 동안 다시 묻지 않고 재사용, `no-store`는 저장 금지, `no-cache`는 쓰기 전에 서버에 확인(재검증), `public`/`private`은 공유 캐시(CDN) 허용 여부, `s-maxage`는 CDN용 시간이에요. 재검증은 `ETag`(내용 지문)와 `If-None-Match`, `Last-Modified`와 `If-Modified-Since`로 하고 바뀌지 않았으면 304를 돌려줘요. 해시가 이름에 붙은 정적 파일(`app.3f2a.js`)은 `max-age=31536000, immutable`로 오래 캐시하고, HTML은 짧게 둬요. 로그인한 사용자별 응답을 CDN이 캐시하지 않게 `private`을 확인해요.

## HTTPS와 TLS
HTTPS는 HTTP를 TLS로 감싸 암호화·서버 신원 확인·변조 방지를 해요. 서버는 인증기관(CA)이 서명한 인증서를 보여주고 브라우저가 이를 검증해요. 연결 시작(핸드셰이크)에서 키를 합의하고 이후엔 빠른 대칭키로 암호화해요. Let's Encrypt는 무료 인증서를 자동 갱신으로 발급해요. 인증서 만료, 도메인 불일치, 중간 인증서 누락이 흔한 오류예요. HSTS 헤더는 브라우저가 항상 HTTPS로만 접속하게 강제해요. 개발용 자체 서명 인증서는 브라우저가 경고해요.

## DNS 동작과 레코드 종류
DNS는 도메인 이름을 IP 주소로 바꾸는 시스템이에요. 브라우저·운영체제 캐시 → 재귀 리졸버(통신사나 1.1.1.1, 8.8.8.8) → 루트 → TLD(.com) → 권한 네임서버 순으로 물어봐요. 레코드: A(IPv4), AAAA(IPv6), CNAME(다른 이름의 별칭, 루트 도메인에는 보통 못 씀), MX(메일 서버), TXT(인증·SPF 문자열), NS(네임서버)예요. TTL은 캐시 유지 시간이라 변경이 퍼지는 데 걸리는 시간에 영향을 줘요. 확인은 `dig 도메인`, `nslookup 도메인`이에요. 변경했는데 안 보이면 TTL 캐시를 의심해요.

## OAuth 2.0 로그인 흐름
OAuth 2.0은 비밀번호를 넘기지 않고 다른 서비스 계정으로 권한을 위임받는 규약이에요. 인가 코드 방식: ① 앱이 사용자를 서비스의 인가 URL(`client_id`, `redirect_uri`, `scope`, `state`)로 보냄 ② 사용자가 로그인·동의 ③ 서비스가 `redirect_uri`로 `code`를 붙여 돌려보냄 ④ 앱 서버가 `code`와 `client_secret`으로 토큰 주소에서 액세스 토큰(과 리프레시 토큰)을 받음. `state`는 CSRF 방지용 무작위 값이라 돌아올 때 같은지 확인해야 해요. 공개 앱(브라우저·모바일)은 `client_secret` 대신 PKCE를 써요. 로그인(신원 확인)까지 하려면 OAuth 위에 만든 OpenID Connect(ID 토큰)를 써요.

## 웹소켓과 SSE, HTTP 버전
HTTP는 요청마다 응답을 받는 방식이라 서버가 먼저 보내기엔 불편해요. 웹소켓(WebSocket)은 HTTP로 시작해 연결을 업그레이드해서 양방향 실시간 통신을 하고(채팅, 게임), SSE(Server-Sent Events)는 서버에서 클라이언트로만 흘려보내는 단방향 스트림이라 간단해서 AI 답변 스트리밍에 많이 써요. HTTP/1.1은 연결당 요청을 순서대로, HTTP/2는 한 연결에서 여러 요청을 동시에(멀티플렉싱) 처리하고 헤더 압축을 하며, HTTP/3은 TCP 대신 UDP 기반 QUIC을 써서 연결 지연과 끊김에 강해요.

## 요청 보내기: curl과 fetch
`curl -X POST https://api.예.com/items -H "Content-Type: application/json" -d '{"a":1}'`에 `-i`(응답 헤더 보기), `-v`(자세히), `-L`(리다이렉트 따라가기), `-H "Authorization: Bearer 토큰"`, `-o 파일`(저장)을 써요. 브라우저·Node의 fetch는 `await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })`이고 4xx·5xx도 예외가 아니니 `res.ok`를 확인해요. 폼 데이터는 `FormData`, 쿼리 문자열은 `new URLSearchParams({ q: "한글" })`로 인코딩해요. 비밀 토큰이 들어간 명령은 셸 기록에 남지 않게 환경변수로 넘겨요.

## 자주 만나는 웹 보안 공격
XSS(교차 사이트 스크립팅)는 입력한 스크립트가 다른 사용자 화면에서 실행되는 공격이라, 출력할 때 이스케이프하고(`textContent`, 프레임워크 기본 이스케이프) `innerHTML`에 사용자 입력을 넣지 않으며 CSP 헤더를 써요. CSRF는 로그인된 사용자의 브라우저가 속아 원치 않는 요청을 보내게 하는 공격이라 SameSite 쿠키와 CSRF 토큰으로 막아요. SQL 인젝션은 파라미터 바인딩으로, 비밀번호는 bcrypt나 argon2 같은 느린 해시로 저장해서 막아요. 사용자가 올린 파일은 형식·크기를 검사하고 실행되지 않는 곳에 저장해요.
