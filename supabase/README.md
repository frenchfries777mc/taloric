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
