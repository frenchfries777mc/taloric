-- Taloric 출석 보상. Taloric 에 들어와 로그인해 있으면 하루에 한 번 허브 코인을 준다: 매일 10코인, 연속 7일째마다(7, 14, 21…) 25코인.
-- 허브 사이트 출석(ff_coin_daily)과는 별개다. 그 함수와 표는 읽지도 바꾸지도 않으므로 같은 날 허브에서도 따로 받을 수 있다.
-- 여러 번 실행해도 안전하다(기존 데이터를 지우는 문장 없음). 새 이름은 모두 taloric_ 으로 시작한다.
-- 쓰는 허브 표: ff_coins(코인 잔액에 더함), ff_coin_log(기록 한 줄). 로그 이유(reason)는 허브가 허락하는 값만 쓸 수 있어 'quest' + game 'taloric' 으로 남긴다.
--
-- 안전장치:
--  - 날짜는 서버가 한국 시간으로 정한다. 브라우저가 보낸 값은 아무것도 믿지 않는다(인자 없음, 로그인한 사람 것만).
--  - 사람마다 한 줄(taloric_attendance)을 잠그고 시작하므로 같은 날 동시에 여러 번 불러도 한 번만 준다.
--  - 연속은 어제 받았을 때만 이어진다. 하루라도 건너뛰면 1일째부터 다시 시작한다.
--  - 새 표는 직접 쓰기를 막고(읽기는 내 줄만), 함수로만 바꾼다. 비로그인(anon)은 함수를 못 부른다.

create table if not exists public.taloric_attendance (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  last_day   date not null,
  streak     integer not null check (streak >= 1),
  days       integer not null default 1 check (days >= 0),
  updated_at timestamptz not null default now()
);
alter table public.taloric_attendance enable row level security;
drop policy if exists taloric_attendance_read on public.taloric_attendance;
create policy taloric_attendance_read on public.taloric_attendance for select to authenticated using (auth.uid() = user_id);
revoke all on public.taloric_attendance from anon, authenticated;
grant select on public.taloric_attendance to authenticated;

-- 오늘 출석을 받는다. 돌려주는 값: coins(지금 허브 코인), got(오늘 새로 받은 코인, 이미 받았으면 0), streak(연속 일수)
create or replace function public.taloric_attend()
returns table (coins integer, got integer, streak integer)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Seoul')::date;
  a public.taloric_attendance;
  w public.ff_coins;
  n integer; s integer;
begin
  if uid is null then raise exception 'login required'; end if;
  insert into public.ff_coins (user_id) values (uid) on conflict (user_id) do nothing;
  insert into public.taloric_attendance (user_id, last_day, streak, days) values (uid, today - 2, 1, 0) on conflict (user_id) do nothing;
  select * into a from public.taloric_attendance t where t.user_id = uid for update;
  if a.last_day = today then
    select * into w from public.ff_coins c where c.user_id = uid;
    return query select w.coins, 0, a.streak; return;
  end if;
  s := case when a.last_day = today - 1 then a.streak + 1 else 1 end;
  n := case when s % 7 = 0 then 25 else 10 end;
  update public.taloric_attendance t set last_day = today, streak = s, days = t.days + 1, updated_at = now() where t.user_id = uid;
  update public.ff_coins c set coins = c.coins + n, earned = c.earned + n where c.user_id = uid returning * into w;
  insert into public.ff_coin_log (user_id, delta, reason, game) values (uid, n, 'quest', 'taloric');
  return query select w.coins, n, s;
end $$;
revoke all on function public.taloric_attend() from public, anon;
grant execute on function public.taloric_attend() to authenticated;
