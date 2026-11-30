# Taloric 지식 라이브러리: 허브 글 올리기

허브가 만든 `hub-content.json`(위키·게임·사이트 설명)을 조각으로 나눠 임베딩하고 Supabase에 맞춰 둔다. 검색은 다음 조각에서 붙인다.

```
허브(매일 자정)  →  frenchfries777.com/ai/hub-content.json  →  (00:30 한국 시간) GitHub Actions knowledge-sync
                                                                  ├ 비밀·모양 검사, 안전장치
                                                                  ├ 바뀐 글만 임베딩(Cloudflare bge-m3) 후 kb_upsert_doc
                                                                  └ 파일에서 사라진 글은 kb_delete_docs (조각까지)
```

## 파일

| 파일 | 하는 일 |
|---|---|
| `migrations/0001_knowledge_base.sql` | 표 `kb_docs`, `kb_chunks`, `kb_sync_runs`와 함수 `kb_upsert_doc`, `kb_delete_docs`, `kb_match`. RLS를 켜고 서비스 키만 쓰게 한다. |
| `sync.js` | 실행 파일. `node knowledge/sync.js [--source 주소|파일] [--dry-run] [--force]` |
| `lib/validate.js` | 글 모양 검사, 비공개 글 거르기, 비밀 모양 검사(키·토큰·이메일·긴 16진수·사설 IP 등), 지문 |
| `lib/chunk.js` | `##` 소제목 단위로 자르고 500자 안으로 나눈다(학습 자료 `train/chunks.js`와 같은 규칙) |
| `lib/embed.js` | Workers AI 임베딩 호출(재시도, 차원 검사) |
| `lib/supabase.js` | PostgREST 호출 |
| `lib/sync.js` | 새 글·바뀐 글·사라진 글을 가려내고 올리는 흐름과 안전장치 |
| `../test/knowledge.test.js` | 위 전부의 시험(가짜 네트워크). `HUB_CONTENT_FILE=경로`를 주면 진짜 파일도 검사 |

## 안전장치

- 파일이 비었거나 깨졌거나 글 수가 지금 DB의 80% 아래로 줄면 **아무것도 바꾸지 않고** 멈춘다(`--force`로만 통과).
- 비밀처럼 보이는 글(키, 토큰, 이메일, `service_role`, 긴 16진수, 사설 IP)은 올리지 않고 보고한다. 이미 올라가 있던 글이면 지운다. 실행은 실패로 끝나서 GitHub이 메일을 보낸다.
- `private: true` 이거나 `visibility`가 `public`이 아닌 글은 올리지 않는다.
- 주소는 `https://frenchfries777.com/`로 시작하는 글만 받고, 파일을 받는 주소도 사이트 주소만 허용한다.
- 한 번에 임베딩하는 양에 상한(기본 900만 글자)이 있고, 넘으면 남은 글은 다음 실행에서 이어서 올린다.
- 글 하나는 DB 함수 한 번(트랜잭션)으로 바꾼다. 중간에 끊겨도 반쪽 글이 남지 않는다.
- 바뀐 글 판단은 `제목+본문+주소+분류+언어` 지문으로 한다. `updated` 날짜만 바뀌면 다시 올리지 않는다.

## 사장님이 할 일 (처음 한 번)

1. **Cloudflare API 토큰**: Cloudflare 대시보드 → My Profile → API Tokens → Create Token → `Workers AI`의 **Read** 권한만. 계정 ID도 복사한다.
2. **GitHub 저장소 Secrets**(Settings → Secrets and variables → Actions)에 3개를 넣는다. 채팅에는 붙이지 않는다.
   - `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
   - `SUPABASE_SERVICE_KEY`: Supabase → Project Settings → API → `service_role` (또는 secret key)
3. Supabase SQL Editor에 `migrations/0001_knowledge_base.sql`을 실행한다(또는 Claude에게 승인한다).
4. 이 PR을 병합한 뒤 Actions → knowledge-sync → Run workflow. **먼저 시험 실행(기본값)**으로 결과 표를 보고, 괜찮으면 `dry_run`을 끄고 한 번 더 돌린다.

그 뒤로는 허브가 바뀌면 다음 00:30(한국 시간)에 알아서 맞춰진다.

## 알아 둘 것

- GitHub는 **공개 저장소에 60일 동안 아무 활동이 없으면 스케줄 실행을 자동으로 끈다.** 그때는 Actions 탭에서 다시 켜거나 버튼으로 한 번 돌린다.
- 스케줄 실행은 몇 분에서 길게는 한 시간쯤 늦게 시작할 수 있다.
- 첫 실행 예상: 글 1,243개, 조각 약 15,600개, 임베딩 약 550만 글자(Workers AI 무료 하루 1만 뉴런 안, 약 $0.03 수준). DB는 약 85MB(Supabase 무료 500MB 중, 지금 45MB 사용).
- 임베딩 모델은 한국어에서 `embeddinggemma-2`(256차원)와 비교해 평가 질문 200개로 확정한다. 바꾸면 `kb_chunks.embedding` 열을 새로 만들어 다시 임베딩한다(몇 센트).

## 검색 평가 (knowledge/eval)

`questions.jsonl` 의 질문 200개(한국어 80, 다른 언어 40, 학습용 50, 숨은 명령 30; 그중 35개는 자료가 없어야 하는 질문)로 검색 품질을 잰다. `make-questions.js` 가 `eval.jsonl` 에서 만든다.
Actions → knowledge-eval → Run workflow 를 누르면 지금 검색(bge-m3 1024차원)과 embeddinggemma-2(768/512/256/128차원)를 같은 질문으로 비교한 표가 Summary 에 나온다. DB는 읽기만 한다. gemma 쪽은 조각 약 1만 5천 개를 새로 임베딩하므로 몇 분 걸리고 비용은 몇 센트 이하다.
표에서 볼 것: 정답 글이 5등 안에 드는 비율, 그리고 "자료가 없어야 하는 질문"의 1등 점수 분포로 정하는 기준 점수(MIN_SCORE).

## 256차원으로 옮기기 (embeddinggemma-2)

평가 결과에 따라 검색을 bge-m3 1024차원에서 embeddinggemma-2 256차원으로 옮긴다. 검색이 멈추지 않게 **새 열을 옆에 만들고** 나중에 전환한다.

1. (이 PR) `migrations/0002_embedding_256.sql` 을 Supabase SQL Editor 에서 실행한다. 지우는 문장이 없다. 새 열 `embedding256`, 함수 `kb_match256`, `kb_set_embeddings256` 이 생긴다. 기존 검색은 그대로다.
2. Actions → **knowledge-backfill** → Run workflow. 먼저 시험 실행(기본)으로 빈 조각 수를 보고, `dry_run` 을 끄고 한 번 더. 이어서 돌려도 안전하다(빈 것만 채운다).
3. 이 단계부터 매일 동기화(knowledge-sync)가 새 글을 두 벡터로 같이 저장한다.
   채우는 중에 저장이 시간 제한에 걸리면: 새 열의 검색 색인이 커지며 느려진 것이다. SQL Editor 에서 `drop index if exists public.kb_chunks_embedding256_idx;` 로 색인을 잠깐 지우고 채우기를 이어 돌린 뒤, `create index if not exists kb_chunks_embedding256_idx on public.kb_chunks using hnsw (embedding256 extensions.halfvec_cosine_ops);` 로 다시 만든다. 이 색인은 전환 전에는 아무도 안 쓴다.
4. Worker 전환(`ENGINE`): 새 코드는 기본이 기존 bge 라서 병합·배포해도 동작이 안 바뀐다. 채우기와 색인이 끝나면 먼저 Actions → knowledge-eval → `only` 에 `db256` 으로 실제 열을 평가해 기준 점수를 정하고, Cloudflare 대시보드의 Worker 변수에서 `ENGINE=gemma256`, `MIN_SCORE_256=<정한 값>` 으로 바꾼다. 문제가 생기면 `ENGINE` 을 `bge` 로 되돌리면 바로 원래대로 돌아온다.
5. (그 다음) 확인 뒤 1024 열을 지운다(0003). 그때 DB 용량이 크게 줄어든다.

## 위키백과 (knowledge/wikipedia)

1. **계획 만들기**: Actions → wikipedia-collect. 영어 위키백과의 중요 글 목록(Vital articles Level 4, 5) 중 한국어판이 있는 글을 고르고, 표본으로 크기를 잰다. 결과 표(지문, 예상 크기)는 Summary 에, 계획 파일은 `wikipedia-plan` 브랜치에 올라간다. DB는 안 바꾼다.
2. **승인**: 사장님이 Summary 의 지문과 예상 크기를 보고 승인한다. 지문이 바뀌면(글 목록이나 조각 크기가 달라지면) 다시 승인해야 한다.
3. **0003 SQL 실행**: `migrations/0003_wikipedia.sql` (license·revision 칸, 1024 벡터 없는 조각 허용, DB 크기 함수). 지우는 문장 없음.
4. **넣기**: Actions → wikipedia-ingest. `plan_hash` 에 승인한 지문을 넣는다. 먼저 시험 실행(기본)으로 크기 검사만 본다. 새 글은 256차원으로만 임베딩한다.
   - DB 가 500MB 의 85% 에 닿으면 멈춘다. 넣은 뒤 70% 를 넘을 것 같으면 `over_cap` 을 켜야 시작한다.
   - 이어 돌려도 된다(이미 넣은 글은 건너뜀). 허브 동기화(knowledge-sync)는 허브 분류(wiki, site, game)만 보므로 위키백과 글을 지우지 않는다.
- 위키백과 글은 CC BY-SA 4.0 이다. 각 글에 license 와 판 번호(revision)를 저장하고, 원문 주소를 출처로 보여 준다.

## 게임 도우미 (worker/knowledge)

게임 질문(게임 이름이나 공략·조작·규칙·직업·보스 같은 낱말이 든 질문)이면 검색 결과의 **순서만** 보정한다. 어느 글이 들어오는지(`MIN_SCORE_256`)와 돌려주는 `score` 는 그대로다.

- 게임 위키 글(`wiki/<게임>/…`): +0.02, 질문에 나온 게임의 글이면 +0.02 더
- 그 게임들의 `getting-started`(시작하기): −0.05. 패치 기록·출시일·버전 글은 그대로
- 질문에 시작·처음·설치·가입·로그인이 있으면 아무것도 안 건드린다(시작하기를 묻는 질문이니까)
- 게임 이름은 `worker.js` 의 `GAME_NAMES` 에 있다. 새 게임이 생기면 여기에 한 줄 추가한다.
- 끄기: Worker 변수 `GAME_MODE=off`. 값은 평가 표로 맞춘다: Actions → knowledge-eval → `only` = `db256` 이면 "DB gemma 256 + 게임 도우미" 줄이 따로 나오고, 1등이 바뀐 질문 목록이 표 아래에 붙는다. 게임 질문 12개는 `eval/questions-game.jsonl`(종류 G).


## 평가 대시보드와 서고 후보 (0010)

설정 > 관리자(관리자 계정만)에 두 칸이 더 생긴다. 일반 사용자 화면은 그대로다.

- **약한 주제**: 👎 이유 칩(틀림·출처 이상·너무 김·모른다고만 함·기타)과, 👎 가 많은 자료 분류·주제(`wikipedia · tech` 처럼)별 👎/👍 와 가장 많은 이유. 답이 읽은 자료 번호로만 센다.
- **서고 후보 (모르는 질문)**: 질문이 남아 있고 "자료 없이 답함"이거나 👎(이유가 "너무 김"이 아니고 검색 실패가 아닌 것)인 질문을 같은 질문끼리 묶어 보여 준다(몇 명이 몇 번 물었는지 숫자만, 사용자 번호는 안 줌). 사장님이 하나씩 고른다:
  - **위키백과에 추가 승인** (글 제목을 적어야 한다), **내 사이트에 쓸 글**(할 일 표시만), **필요 없음**, **결정 취소**.
  - 승인해도 **자동으로 서고에 들어가지 않는다.** 들어가는 것은 아래 한 가지 길뿐이다.
- **넣기**: Actions → `wikipedia-requests`. `plan_hash` 를 비우고 실행하면 표(어떤 글이 들어가는지, 이미 있는지, 못 찾은 제목)와 지문이 나온다. 그 지문을 `plan_hash` 에 넣고 다시 실행하면 같은 계획일 때만 넣는다(기존 `ingest.js` 를 그대로 쓰므로 CC BY-SA 표기, 256차원만, 85% 멈춤·70% 상한이 같다). 넣은 후보는 목록에서 사라지고 "넣음" 으로 센다. 위키백과에 보내는 것은 사장님이 적은 글 제목뿐이고 질문 글은 보내지 않는다.
- 새로 저장하는 것: `kb_gap_review`(질문 묶음 번호, 질문 한 줄, 상태, 고른 제목). 대화 전체나 답 내용은 여전히 어디에도 없다.
- `/admin/feedback`(읽기), `/admin/gaps`(결정 쓰기)는 `/admin/overview` 와 같은 관리자 확인(ADMIN_USER_IDS)을 거친다. 0010 SQL 을 아직 안 돌렸으면 화면에 안내 한 줄만 나온다.

## 계산 답변 (숫자 질문)

확률, 비용 합계, 평균 몇 번 같은 숫자 질문은 AI 가 기억으로 쓰지 않고, 서고의 표에서 값을 꺼내 코드로 계산한다. 화면에는 결과 문장 밑에 계산 카드(단계, 근거 표, 출처)가 붙는다. 설정 스위치는 없다.

```
질문 → (화면) 숫자 질문이면 knowledge Worker /calc → 표 저장소 kb_tables 에서 후보 표(게임 이름 또는 검색으로 찾은 글) → 질문과 겹치는 표 4개
     → AI 는 "어느 표, 어느 행, 어떤 계산"만 JSON 으로 고름(숫자는 안 씀) → calc.js 가 이름·열·값을 검사하고 분수로 계산 → { lead, card }
     → 못 하면 status: none 이고 화면은 평소 답으로 간다
```

| 파일 | 하는 일 |
|---|---|
| `migrations/0012_kb_tables.sql` | 표 `kb_tables` 와 함수 `kb_tables_set`. 새 표 하나뿐이고 기존 것은 건드리지 않는다. |
| `tables/parse.js` | 글의 마크다운 표를 열·행·소제목·각주·"합 100" 표시로 바꾼다(규칙만, AI 없음). |
| `tables/build.js` | 계획 파일(plan.json)의 글에서 표를 뽑아 SQL 파일로 만들거나(`--out`) 바로 넣는다(`--apply`). 이미 서고에 들어간 게임 자료용으로 한 번 쓴다. |
| `tables/golden.js` | 실제 게임 자료(계획 파일)로 정해 둔 질문의 숫자가 맞는지 확인한다. 자료는 저장소에 없다. |
| `../worker/knowledge/calc.js` | 분수 계산, 칸 읽기(`5/8/12`, `38%`, 식), 안전한 식 계산기(+ − × ÷ ^ max min), AI 계획 검사, 카드 만들기 |
| `../js/calc.js`, `../css/calc.css` | 화면: 숫자 질문 판별, /calc 호출, 카드 그리기(글은 textContent 로만) |

- 새 게임 자료를 넣을 때(`gamedocs-ingest`) 표도 같이 뽑아 넣는다. 표 저장소(0012)가 아직 없어도 글 넣기는 멈추지 않는다.
- 지원하는 계산: 확률/평균 횟수/n번 안에 나올 확률(`chance`), 열 합계(`sum`, 레벨 목록 `5/8/12` 포함), 값×확률 기대값(`expected`), 표에 적힌 식에 값 대입(`formula`). 그 밖의 질문은 평소 답으로 간다.
- 값이 없으면 지어내지 않는다: 표에 없는 행·열이거나, 칸이 `추정 불가`이거나, 표의 합이 표기된 합과 다르면 계산하지 않고 "알 수 없어요"와 계산된 부분만 보여 준다.
- 변수(Worker, 선택): `CALC_MODEL`(계획을 고르는 Workers AI 모델, 기본 `@cf/google/gemma-4-26b-a4b-it`), `CALC_PER_MIN`(IP 당 분당 10), `CALC_MODE=off`(끄기).
- 시험: `node test/tables.test.js`, `node worker/knowledge/calc.test.mjs`, `node test/calc-browser.test.js`.
