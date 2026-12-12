-- Taloric 「앱을 닫아도 오는 알림」(웹 푸시): 지켜보기·예약·감시 결과를 폰·컴퓨터 잠금화면으로 보낸다.
-- 여러 번 실행해도 안전하다. DELETE 문은 없다. 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--  · 표 둘은 서버(Worker, 서비스 키)만 쓰고 읽는다. 로그인한 사람에게는 아무 권한도 주지 않는다(정책 없음).
--  · taloric_push_subs: 알림을 허락한 기기(브라우저가 준 주소와 열쇠). 사람당 5개까지는 Worker 가 지킨다.
--  · taloric_push_keys: 푸시 서명 열쇠(VAPID). Worker 가 처음 한 번 만들어 넣는다(id 는 1 하나뿐). 환경 변수 VAPID_PUBLIC·VAPID_PRIVATE 를 넣으면 그것을 대신 쓴다.
--  · taloric_notifications.pushed_at: 푸시를 이미 보냈는지 표시. 이 열을 처음 만들 때 지금까지 쌓인 알림은 모두 "보냄"으로 적어 옛 알림이 쏟아지지 않게 한다.

create table if not exists public.taloric_push_subs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique check (char_length(endpoint) <= 700),
  p256dh      text not null check (char_length(p256dh) <= 120),
  auth        text not null check (char_length(auth) <= 40),
  fail_count  integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists taloric_push_subs_user on public.taloric_push_subs (user_id, created_at);

create table if not exists public.taloric_push_keys (
  id          integer primary key check (id = 1),
  public_key  text not null,
  private_d   text not null,
  created_at  timestamptz not null default now()
);

alter table public.taloric_push_subs enable row level security;
alter table public.taloric_push_keys enable row level security;
revoke all on public.taloric_push_subs, public.taloric_push_keys from public, anon, authenticated;
grant all on public.taloric_push_subs, public.taloric_push_keys to service_role;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'taloric_notifications' and column_name = 'pushed_at') then
    alter table public.taloric_notifications add column pushed_at timestamptz;
    update public.taloric_notifications set pushed_at = now() where pushed_at is null;
  end if;
end $$;
create index if not exists taloric_notifications_unpushed on public.taloric_notifications (created_at) where pushed_at is null and read_at is null;
