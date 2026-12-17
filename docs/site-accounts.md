# 전용 계정 (Taloric 이 연결 없이 바로 로그인해서 읽는 사이트)

오너가 사이트마다 Taloric 전용 계정(아이디·비밀번호)을 한 번 만들어 넣어 두면, 사용자는 연결 단계 없이 "FF777 ~ 알려 줘"처럼 물을 때 Taloric 서버 브라우저가 그 계정으로 로그인한 화면을 읽어 준다.

## 흐름

1. 사용자가 사이트 이름이나 주소를 말한다. 화면(`js/browse.js`)이 전용 계정이 있는 사이트 목록(Worker `/web/sites`)을 알고 있어서 말에 그 이름이 나오면 서버 브라우저 후보로 올리고, 하려는 일이 맞는지는 하이쿠(`js/router.js`)가 정한다.
2. 계획 단계에서 하이쿠가 `site` id 를 고르면(시작 주소가 그 사이트 안일 때만 인정) `/web/begin` 에 `site` 가 실린다.
3. Worker(`worker/knowledge/webrun.js`)는 계정이 있는 사이트인지, 시작 주소가 사이트 안인지 보고 한도를 센 뒤 Oracle 에 `POST /v1/devtools/browser?site=<id>` 로 브라우저를 청한다. **Cloudflare 브라우저로는 돌리지 않는다**(비밀번호가 Oracle 밖으로 안 나가게).
4. Oracle(`oracle/tools/tools/browser.js`)이 새 크롬을 띄운 직후 금고에서 아이디·비밀번호를 읽어 `oracle/tools/acct-login.js` 가 로그인 칸에 넣고 로그인됐는지 확인한 뒤 세션을 돌려준다. 로그인이 안 되면(캡차·2단계 인증·틀린 비밀번호) 세션을 만들지 않고 `acct_login` + 이유(`captcha`, `otp`, `failed`, `nav`)만 알린다.
5. 이후는 일반 서버 브라우저와 같다(한 단계씩 읽고 누르고 입력). 단 아래 가둠이 걸린다.

## 비밀번호는 어디에 있나

- Oracle 서버의 금고 파일(`/var/lib/taloric-tools/accounts.json`, 서비스 계정만 읽음 0600, 안의 값은 `ORACLE_TOKEN` 에서 만든 열쇠로 AES-256-GCM 암호화)에만 있다. DB·저장소·Worker 비밀값·로그·AI 답·사용자 화면에는 없다.
- 관리자가 연결 화면(`connect.html`)의 「전용 계정」 줄(관리자에게만 보임)에서 아이디·비밀번호 두 칸 창으로 넣으면 Worker 가 관리자 확인만 하고 그대로 Oracle `acct` 도구로 넘긴다(Worker 는 어디에도 남기지 않고 로그에도 안 적는다). 채팅으로 받지 않는다.
- 비밀번호를 읽는 곳은 `browser` 도구가 로그인 칸에 넣을 때 하나뿐이다. `acct` 의 목록은 "계정이 있는지"만 안다.
- 코드 실행 도구(`run`)의 샌드박스는 서버 프로세스의 환경변수(열쇠)와 금고·크롬 세션 폴더를 못 본다(새 프로세스 번호 공간 + 그 폴더를 빈 tmpfs 로 덮음. 못 덮으면 코드는 돌지 않는다).

## 공용 계정이라 가두는 것 (모든 사용자가 같은 계정을 쓴다)

- 사이트 밖 문서 이동 금지(사이트의 `hosts` 밖), 사이트 밖에 닿으면 `left_site`.
- 바꾸는 요청(POST·PUT·PATCH·DELETE)은 사이트 규칙의 `readPost` 에 적은 주소 말고는 브라우저 요청 단계에서 막는다. 관리자 세션만 예외.
- 돈·삭제·전송·가입으로 보이는 동작은 허용 카드도 없이 `acct_readonly` 로 거절(관리자는 그대로 허용 카드를 거친다).
- 사이트 규칙의 `deny` 주소(로그아웃 등)는 어떤 요청이든 막는다.
- 세션마다 새 임시 프로필로 로그인한다(쿠키가 세션끼리 섞이지 않고, 끝나면 폴더째 지움).
- 한도는 서버 브라우저 한도를 그대로 쓴다(사람당 하루 5번, 전체 하루 30번, `WEB_USER_DAY`, `WEB_DAY_MAX`). Oracle 쪽에도 동시 2개·사람당 하루 40번이 있다.
- **이 계정의 화면은 질문한 모든 사람에게 보인다.** 개인 메시지·친구 목록 같은 사적인 것이 든 계정으로 만들지 말 것(AI 에게는 질문에 필요한 것만 알리라고 지시하지만 지시일 뿐이다).

## 안 되는 것

- 캡차(로봇 확인)나 2단계 인증이 있는 로그인은 못 한다(이유를 사용자에게 알린다).
- 여러 단계 로그인(이메일 확인 코드 등)과 소셜 로그인 전용 사이트는 레시피로 못 쓴다.
- Oracle 이 꺼져 있으면 전용 계정 일도 멈춘다.

## 사이트 더하는 법

1. `oracle/tools/sites/<이름>.js` 를 만든다(`ff777.js` 가 틀: 호스트, 로그인 주소, 칸·단추 선택자, 로그인됐는지 확인식, `readPost`, `deny`).
2. `oracle/tools/sites/index.js` 의 `SITES` 에 한 줄 더한다. `node oracle/tools/acct.test.mjs` 가 레시피 모양을 검사한다.
3. 머지하면 Oracle 자동 배포(`oracle/tools/deploy.sh`)가 올린다. 오너는 연결 화면 「전용 계정」 줄에서 그 사이트의 아이디·비밀번호만 넣는다.

## 시험

`node oracle/tools/acct.test.mjs`(금고, 레시피, acct 도구, 진짜 크롬 로그인과 ?site= 세션, 샌드박스), `node worker/knowledge/webrun.test.mjs`(가짜 Oracle 로 전용 계정 세션의 가둠), `node test/browse.test.js`, `node test/connections-page.test.js`, `bash oracle/tools/deploy.test.sh`.

## 한계

- FF777 레시피(로그인 칸 선택자)는 `games/ff-auth.js` 의 로그인 창 코드를 읽고 만들었고, 실제 frenchfries777.com 에서 실제 계정으로 돌려 보지는 못했다(이 환경에서 사이트에 닿지 못함). 첫 실제 사용에서 `acct_login` 이 나오면 선택자나 확인식을 고친다.
- `readPost` 에는 토큰 갱신 주소만 넣었다. 사이트가 읽기에 POST 를 쓰면(예: Supabase rpc) 그 주소를 더해야 그 화면이 채워진다.
