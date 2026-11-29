# Taloric 감시(watcher) 서버 쪽

사용자가 "이 페이지, 이런 일이 생기면 알려줘"라고 적어 두면 5분마다 확인 대상을 꺼내 보고, 조건에 맞는 변화만 알림함에 넣어요. **결제 없이** Supabase 무료 플랜(pg_cron + Edge Function)으로 돌아가요.

```
pg_cron (5분마다) → Edge Function taloric-watch
   ├ taloric_claim_due()      확인할 때가 된 감시를 꺼냄 (겹치지 않게 20분 예약)
   ├ 같은 주소는 한 번만 가져옴 (robots.txt, 내부 주소 차단, 1MB·10초 제한)
   ├ 본문 줄 뽑기 → 해시 비교 → 줄 비교(시계·조회수 무시)   ← 여기서 대부분 끝나서 AI 비용 0
   └ 남은 것만 Haiku 5.5가 "내 조건에 해당하나" 판단 → taloric_notifications
화면: js/watch.js (알림함, 내 감시, 먼저 말 걸기 설정)
```

## 올리는 순서 (Frenchfries777가 직접 하는 부분)

이 DB는 다른 사이트와 게임이 같이 써요. 마이그레이션은 `taloric_` 로 시작하는 표와 함수만 만들고 다른 것은 건드리지 않아요. 여러 번 실행해도 안전해요.

**1. 표와 함수 만들기**: Supabase 대시보드 > SQL Editor에 `supabase/migrations/20261129000000_taloric_watcher.sql` 내용을 붙여 넣고 Run. (CLI를 쓴다면 `supabase db push`)

**2. 비밀값 넣고 함수 올리기** (Supabase CLI):

```bash
supabase login
supabase secrets set --project-ref kebsbuvuutilitwlvxzv \
  TALORIC_CRON_SECRET="아무거나_긴_글자_32자_이상" \
  ANTHROPIC_API_KEY="sk-ant-..."
supabase functions deploy taloric-watch --no-verify-jwt --project-ref kebsbuvuutilitwlvxzv
```

`--no-verify-jwt` 는 크론이 부르는 함수라서 필요해요. 대신 함수가 `x-taloric-cron` 비밀 헤더를 직접 확인해요(틀리면 401).

**3. 한 번 손으로 불러 보기** (아무 일도 없으면 `claimed: 0`):

```bash
curl -s -X POST https://kebsbuvuutilitwlvxzv.supabase.co/functions/v1/taloric-watch \
  -H "x-taloric-cron: 위에서_정한_TALORIC_CRON_SECRET"
# {"ok":true,"resolver":"on","stats":{"claimed":0,...}}
```

`"resolver":"off"` 라고 나오면 이 환경에서 이름→주소 확인(DNS)을 못 쓰는 거예요. 동작은 하지만 "이름은 평범한데 내부 주소를 가리키는 사이트"를 미리 거르지 못해요. 알려 주세요.

**4. 크론 켜기**: `supabase/taloric-watcher-cron.sql` 의 `<...>` 한 곳을 위 TALORIC_CRON_SECRET 과 같은 값으로 바꿔서 SQL Editor에서 실행.

**5. ff-ai 한도 줄이기 (중요)**: 감시는 `ff-ai` 를 거치지 않고 같은 Anthropic 키를 직접 써요. 감시가 쓸 수 있는 돈은 하루 $0.5(월 최대 약 $15)로 막혀 있으니, Cloudflare의 `ff-ai` Worker 변수에서 `MONTH_USD` 를 **90 → 75** 로 낮춰서 합쳐도 크레딧 $100을 넘지 않게 해 주세요. (ff-ai README의 "같은 API 키를 다른 데서도 쓰면 MONTH_USD를 그만큼 낮추세요"와 같은 방식)

화면은 서버 준비가 안 됐으면 **감시 단추가 아예 보이지 않아요**(로그인한 사람에게 표 확인 요청이 실패하면 숨김). 그래서 이 PR을 먼저 합쳐도 사이트는 지금과 똑같이 보여요.

## 조절하는 값 (함수 비밀값/환경 변수, 전부 선택)

| 이름 | 기본 | 뜻 |
|---|---|---|
| `TALORIC_OFF` | 없음 | `1` 이면 아무것도 안 함 (긴급 끄기) |
| `TALORIC_BATCH` | 20 | 한 번(5분)에 처리할 감시 수. Edge Function CPU 2초 제한 때문에 작게 |
| `TALORIC_DAILY_USD` | 0.5 | 하루 전체 AI 판단 비용 상한. 넘으면 AI 판단만 내일로 미룸 |
| `TALORIC_USER_JUDGE_PER_DAY` | 20 | 한 사람의 하루 AI 판단 횟수 |
| `TALORIC_USER_NOTIF_PER_DAY` | 10 | 한 사람의 하루 알림 수 |

사람당 감시 개수(5)는 DB 함수 `taloric_watch_limit()` 에 있어요. 확인 간격은 기본 6시간이고, 중요한 변화 없이 3번 지나가면 12시간, 6번이면 24시간으로 자동으로 늘어나요.

끄기: `select cron.unschedule('taloric-watch-tick');` 또는 `TALORIC_OFF=1`.

## 비용 (Haiku 5.5: 입력 $0.10, 출력 $0.50 per 1M 토큰, 공식 가격표 2026-11-28 확인)

판단 한 번은 입력 약 2~3천 토큰이라 약 $0.0003~0.0004예요(추론 토큰이 붙으면 최대 $0.0007). 감시 하나가 6시간마다 확인되고 그중 10%만 AI까지 가면 월 약 $0.005, 매번 가도 약 $0.05예요. 어떤 경우에도 하루 $0.5 상한에서 멈춰요.

## 알려진 한계

- **자바스크립트로만 그려지는 페이지와 로그인이 필요한 페이지는 못 읽어요.** 읽을 수 없으면 알림함에 이유를 적어 주고 감시를 멈춰요(영구 사유는 바로, 일시 오류는 3번 뒤).
- 이름→주소 확인과 실제 접속 사이의 짧은 틈(DNS rebinding)은 완전히 막지 못해요. 이동(redirect)마다 다시 검사하고 http/https 80·443 포트만 허용해서 위험을 줄였어요.
- 사이트 이용약관은 앱이 판단할 수 없어요. robots.txt는 지켜요(막혀 있거나 못 읽으면 감시를 거절).
- 모듈 단위 시험(아래)과 DB 권한 시험은 했지만, 실제 Supabase 위에서의 Edge Function 실행은 이 PR에서 해 보지 못했어요. 위 3번에서 확인해 주세요.

## 시험

```bash
node --test supabase/functions/_shared/tests/*.test.mjs
```

주소 검사, 가져오기(이동·크기·형식), robots.txt, 본문 추출(쇼핑·RSS·자바스크립트 전용), 판단 프롬프트와 주입 방어, 확인 흐름(첫 확인, 변화 없음, 가격 변화, 한도, 실패, 읽을 수 없음)을 DB 없이 시험해요.

---

# 사이트 소식 (허브 글 변화 알림)

"이 게임에 업데이트가 있거나 새 글이 올라오면 알려줘". 같은 Edge Function(`taloric-watch`)의 5분 tick 에 얹혀 돌아서 **새 크론도 새 함수도 없어요.**

```
tick (5분마다)
 ├ 사이트 소식 (먼저)
 │   ├ 1시간에 한 번 frenchfries777.com/ai/hub-content.json 확인 (ETag 로 안 바뀌었으면 304, 거의 공짜)
 │   ├ 한국어 글만 지난 모습(taloric_site_docs)과 비교 → 새 글·바뀐 줄·없어진 글
 │   ├ 구독자가 있는 주제만 taloric_site_changes 에 쌓음 (없으면 기준만 갱신, AI 0)
 │   └ 주제마다 Haiku 한 번으로 요약 → taloric_site_publish() 가 그 주제 구독자 모두의 알림함에 넣음
 └ 감시 (기존)
화면: 설정 > 사이트 소식 (js/sitewatch.js). 알림은 감시와 같은 알림함. 먼저 말 걸기를 켠 사람만 대화로도 하루 한 번.
```

- **주제**: 게임마다 하나(위키 글 + 게임 카드), 그 밖에 도구·교육·사이트 안내·허브, 그리고 "새 게임 공개". 주제 목록은 허브 파일에서 서버가 만들어요(`taloric_site_topics`).
- **구독은 사람당 8곳까지**(`taloric_site_sub_limit()`), 같은 주제 알림은 6시간에 한 번까지, 그 사이 바뀐 것은 모아서 한 번에.
- **비용**: 같은 주제를 구독한 사람들이 AI 호출 한 번을 같이 써요. 구독자 수와 상관없이 주제당 하루 한두 번, 호출당 약 $0.0004. 사이트 소식은 하루 $0.05(월 약 $1.5)에서 멈추고, 감시와 합친 하루 $0.5 상한에도 같이 세요. 상한에 닿거나 AI가 안 되면 12시간 뒤에 AI 없이 "바뀐 글 제목 목록"으로 알려요.
- **안전장치**: 허브 파일이 이전보다 20% 넘게 줄면 잘못된 파일로 보고 아무것도 바꾸지 않아요(`TALORIC_SITE_FORCE=1` 이면 받아들임). 한꺼번에 40%(60개 이상) 넘게 바뀌면 전체 개편으로 보고 알림 없이 기준만 갱신해요. 처음 실행도 알림 없이 기준만 만들어요. 3일 넘게 묵은 변화는 알리지 않아요. 파일 주소는 우리 사이트 https 주소만 허용해요.
- **올리는 순서**: 위 감시 1~5가 끝난 뒤, (1) `supabase/migrations/20261129010000_taloric_site_alerts.sql` 을 SQL Editor에서 실행 (2) `supabase functions deploy taloric-watch --no-verify-jwt --project-ref kebsbuvuutilitwlvxzv` 로 함수를 다시 올리기. 화면은 이 표가 없으면 탭이 아예 안 보여요.
- **확인**: 함수를 올리고 5분 안에 `select * from taloric_site_state;`(`doc_count` 가 채워짐), `select topic, label, doc_count from taloric_site_topics order by 1;` 로 주제 목록이 보여요.

| 이름 | 기본 | 뜻 |
|---|---|---|
| `TALORIC_SITE_OFF` | 없음 | `1` 이면 사이트 소식만 끔 |
| `TALORIC_SITE_DAILY_USD` | 0.05 | 사이트 소식 하루 AI 비용 상한 |
| `TALORIC_HUB_URL` | `https://frenchfries777.com/ai/hub-content.json` | 허브 파일 주소 (우리 사이트 https 주소만) |
| `TALORIC_SITE_FORCE` | 없음 | `1` 이면 파일 속 글이 20% 넘게 줄어도 받아들임 |

시험: `node --test supabase/functions/_shared/tests/*.test.mjs` (사이트 소식은 `site.test.mjs`), 화면은 `node test/sitewatch.test.js` (Playwright).

## 활동 기록 (되돌리기)

`migrations/20261129020000_taloric_actions.sql` 은 사람별 "활동 기록" 표(`taloric_actions`)와 함수 3개(`taloric_action_log`, `taloric_action_undone`, `taloric_action_clear`)만 만들어요. 다른 표를 참조하지 않고, 여러 번 실행해도 안전해요. 자세한 규칙은 `docs/actions.md`.

## 목표 (설정 > 목표)

감시와 별개라서 먼저 적용할 것이 없어요(감시 연결을 쓰려면 감시 표가 있어야 해요). 함수 배포도 필요 없어요: 화면이 Supabase에 직접 읽고 써요(행 단위 보안: 내 행만).

- **올리기**: SQL Editor에 `supabase/migrations/20261129020000_taloric_goals.sql` 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하고 데이터를 지우는 문장이 없어요. 표 4개(`taloric_goal_settings`, `taloric_goals`, `taloric_goal_steps`, `taloric_goal_links`)와 함수 2개만 만들어요.
- **확인**: `select tablename, rowsecurity from pg_tables where tablename like 'taloric_goal%' order by 1;` 이 4줄 모두 `rowsecurity = true` 면 돼요. 사이트를 새로고침하고 로그인하면 설정에 **목표** 탭이 생겨요(기본은 꺼짐).
- **한도**: 목표 12개, 목표당 단계 12개와 연결 8개(트리거 `taloric_goal_guard`). 바꾸려면 그 함수의 숫자와 `js/goals.js`의 `LIMITS`를 같이 고쳐요.
- **끄기**: 이 기능에 서버 크론이나 비용은 없어요(AI는 사용자가 누를 때만 ff-ai로 한 번). 사람마다 설정에서 끄거나, 전체를 멈추려면 SQL `update taloric_goal_settings set enabled = false;`.

## 프롬프트 예약 (taloric-watch 안에서 같이 돌아요)

사용자가 정한 프롬프트를 정한 시간(매일·평일·매주·한 번만)에 Haiku로 한 번 실행하고 결과를 알림함(`schedule`)과 대화로 알려 줘요. **새 크론도 새 함수도 없어요**: 기존 5분 tick에서 감시보다 먼저(30초 안) 돌아요.

```
pg_cron (5분마다) → Edge Function taloric-watch
   ├ taloric_sched_claim(n)     때가 된 예약을 꺼냄 (for update skip locked + 10분 예약, (예약, 시각) 유일 키로 겹침 방지)
   ├ 페이지 읽기(urlguard/safefetch/robots/extract, 같은 주소는 1시간 안에 한 번만) · 스킬 · 위키 키워드 찾기
   ├ Haiku 한 번 → taloric_sched_finish()  결과 저장, 알림 1개, 다음 시각 계산, 실패 재시도·자동 쉬기
   └ (기존) 감시 확인
화면: js/schedule.js (예약 탭), 프로필 사진 고르기는 js/skills-ui.js 의 avatarPicker 를 스킬과 같이 써요
```

- **올리기**: `supabase/migrations/20261129700000_taloric_schedules.sql` 을 SQL Editor에서 실행하고, `supabase functions deploy taloric-watch --no-verify-jwt --project-ref kebsbuvuutilitwlvxzv` 로 함수를 다시 올려요. 크론·비밀 값은 그대로예요.
- **「지금 한 번 해 보기」**: 화면이 로그인 표(Bearer)로 같은 함수에 `{preview}` 를 보내요(크론 비밀 헤더 없음, 표는 `auth.getUser` 로 확인, CORS는 taloric·tlrc·frenchfries777.com 만). 하루 5번 한도에 포함돼요.
- **한도·예산**: 예약 3개, 프롬프트 1,000자, 주소 2개, 결과 3,000자, 사람당 하루 5번. 예약 예산 하루 $0.20 은 감시·사이트 소식과 합친 $0.5 안에 들어가요. 환경 변수: `TALORIC_SCHED_OFF`, `TALORIC_SCHED_DAILY_USD`, `TALORIC_USER_SCHED_PER_DAY`, `TALORIC_SCHED_BATCH`.
- **실패**: 페이지 오류는 60분 뒤, AI 오류는 15분 뒤 다시 (최대 2번). 3번 연속 실패하면 쉬고 알림 1개. 안 읽은 예약 알림 14개가 쌓이면 쉬어요. 6시간 넘게 밀린 건 건너뛰어요(따라잡기 없음).
- **설계에서 뺀 것**: 새 예약 하루 10번 제한과 30일 접속 없음 쉬기는 v1에 넣지 않았어요(예약 3개 + 하루 5번 + 안 읽은 14개 쉬기로 비용이 이미 막혀요). 위키는 키워드 찾기만이에요.
- **시험**: `node --test supabase/functions/_shared/tests/sched.test.mjs`, SQL은 `supabase/tests/schedules.test.sql`(auth_stub → 감시 → 사이트 소식 → 예약 마이그레이션 순서로 넣은 뒤), 화면은 `node test/schedule.test.js` (Playwright).

