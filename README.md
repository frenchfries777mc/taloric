source code is secret, but sauce code is tomato ketchup

## 폴더 편집 (AI가 내 폴더 안의 글자 파일을 읽고, 만들고, 고친다)

채팅 입력창의 폴더 버튼으로 폴더를 고르면, AI가 그 안의 글자 파일(txt, md, csv, json, html, 코드 등)을 읽고 새로 만들고 고친다.

- **승인**: 쓰기 전에 바뀌는 줄(새 파일은 내용 전체)을 보여 주고, 저장 버튼을 눌러야 쓴다. 삭제 기능은 없다.
- **되돌리기**: 덮어쓰기 직전의 옛 파일을 로그인했으면 서버(R2)에 30일 동안, 아니면 고른 폴더 안 `.taloric-backup/`에 둔다(최근 20개). 백업이 안 되면 덮어쓰지 않는다. 승인 카드와 폴더 패널의 "되돌리기"로 되살린다.
- **범위**: 고른 폴더 안의 상대 경로만 쓴다. `..`, 절대경로, 점으로 시작하는 이름(`.git`, `.env`), `node_modules`는 거절한다. 글자(UTF-8) 파일만 다루고, 1MB가 넘거나 UTF-8이 아니면 열지 않는다. 요청 한 번에 도구 6단계, 쓰기 10개까지.
- **파일 속 글은 데이터**: AI에게 파일 내용을 "읽을 데이터"로 표시해서 보내고, 그 안의 지시를 따라 쓰려 해도 경로 검사와 승인 화면에서 막힌다.
- **브라우저**: 폴더에 직접 쓰는 건 PC 크롬·엣지(File System Access API)만. 그 밖의 브라우저는 폴더를 읽기만 하고, 만든 파일은 다운로드로 내려 준다.

### 파일

| 파일 | 하는 일 |
|---|---|
| `js/folder-core.js` | 경로 검사, 줄 비교, UTF-8·BOM·줄바꿈 처리, 해시, 한도 (브라우저와 Node 공용) |
| `js/folder.js` | 폴더 읽기·쓰기·백업·되돌리기. 진짜 폴더와 읽기 전용 폴더(다운로드) 두 어댑터 |
| `js/backup.js` | 서버 백업 Worker 부르기 |
| `js/agent.js` | ff-ai Worker의 `agent.step`에 대화를 보내고 도구 호출(`folder_list`, `folder_read`, `folder_write`)을 실행하는 반복 |
| `js/folder-ui.js` | 폴더 버튼, 승인 카드, 되돌리기 패널, 채팅과 연결 |
| `worker/backup/` | 백업을 맡는 Cloudflare Worker (R2). `wrangler.toml`, `worker.test.mjs` |

### 올리기 (사장님 단계)

1. R2 버킷 만들기: `wrangler r2 bucket create taloric-backup`
2. `worker/backup`에서 `wrangler deploy`. Taloric 주소가 `frenchfries777.com`이나 `frenchfries777mc.github.io`가 아니면 `wrangler.toml`의 `ALLOW_ORIGINS`에 넣는다.
3. 주소가 `taloric-backup.frenchfries777mc.workers.dev`가 아니면 `js/config.js`와 `index.html`의 CSP(`connect-src`)를 고친다.
4. tools 저장소의 ff-ai Worker에 `agent.step` 작업이 들어가고 배포되어야 AI가 도구를 부른다(요청서: 프로젝트 파일 `taloric-agent/request-to-tools.md`). 그 전에는 폴더를 연결하고 말을 걸면 "서버가 아직 준비가 안 됐다"고 알려 준다.
5. (선택) R2 버킷에 30일 지나면 지우는 수명 규칙을 걸어 두면 이중으로 안전하다. Worker도 올릴 때마다 만료분을 지운다.

### 시험

```
node test/folder-core.test.js          # 경로 검사, 줄 비교, 인코딩
node worker/backup/worker.test.mjs     # 백업 Worker (R2와 로그인은 가짜)
node test/browser.test.js              # 크롬에서 채팅 전체 흐름 (폴더는 브라우저 OPFS, AI 응답은 가짜)
```
