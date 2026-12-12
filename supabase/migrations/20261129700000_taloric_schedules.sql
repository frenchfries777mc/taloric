-- Taloric 프롬프트 예약: "정한 시간에 내가 적어 둔 프롬프트를 Taloric이 대신 물어보고 결과를 알려줘".
-- 감시(20261129000000)와 사이트 소식(20261129010000)을 먼저 적용한 곳에 이어서 적용한다(알림함, 사용량, 정리 함수를 같이 쓴다).
-- 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음). 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--
-- 돌아가는 방식: 5분마다 도는 감시 Edge Function(taloric-watch)이 taloric_sched_claim() 으로 때가 된 예약을 꺼내 한 번 실행하고
--   taloric_sched_finish() 로 결과·다음 시각·알림을 한꺼번에 저장한다. 새 크론은 없다.
-- 보안: 모든 표에 행 단위 보안(RLS)을 켜서 내 것만 읽는다. 쓰기는 아래 함수로만 하고(표에 직접 쓰기 권한 없음) 한도를 거기서 지킨다.
--   로그인하지 않은 사람(anon)에게는 아무 권한이 없다. 서버용 함수는 service_role 만 부를 수 있다.
-- 예약은 글만 읽고 글만 돌려주는 실행이다. 도구, 동작, 파일, 메일을 켜는 칸이 없다.
-- 한도(바꾸려면 아래 숫자와 js/schedule.js 의 LIMITS 를 같이 고친다): 한 사람 예약 3개, 프롬프트 1,000자, 주소 2개, 결과 3,000자,
--   예약마다 기록 30개·30일, 안 읽은 예약 결과가 14개 쌓이면 그 사람의 예약은 쉰다.

-- ---------------------------------------------------------------------------------------------
-- 표
-- ---------------------------------------------------------------------------------------------
create table if not exists public.taloric_schedules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 30),
  prompt      text not null check (char_length(btrim(prompt)) between 1 and 1000),
  kind        text not null check (kind in ('daily', 'weekdays', 'weekly', 'once')),
  at_hour     smallint check (at_hour between 0 and 23),
  dow         smallint check (dow between 0 and 6),                 -- 0=일 ... 6=토 (매주일 때)
  once_at     timestamptz,                                          -- 한 번만일 때
  tz          text not null default 'Asia/Seoul' check (char_length(tz) between 1 and 64),
  urls        text[] not null default '{}' check (coalesce(array_length(urls, 1), 0) <= 2),
  use_wiki    boolean not null default false,
  skill_ref   text check (skill_ref is null or skill_ref ~ '^(b:[a-z0-9_-]{1,20}|[0-9a-fA-F-]{36})$'),   -- 기본 스킬 b:sum ... 또는 내 스킬 번호
  avatar      text check (avatar is null or (char_length(avatar) <= 14000 and avatar ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  color       text not null default '#b5e61d' check (color ~ '^#[0-9a-fA-F]{6}$'),
  enabled     boolean not null default true,
  paused_reason text check (paused_reason is null or paused_reason in ('user', 'failed', 'unread', 'done')),
  next_run_at timestamptz,
  last_run_at timestamptz,
  fail_streak integer not null default 0,
  retries     smallint not null default 0,                           -- 이번 실행을 다시 시도한 횟수(최대 2)
  claimed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((kind = 'once') = (once_at is not null)),
  check (kind = 'once' or at_hour is not null),
  check (kind <> 'weekly' or dow is not null)
);
create index if not exists taloric_schedules_due on public.taloric_schedules (next_run_at) where enabled;
create index if not exists taloric_schedules_user on public.taloric_schedules (user_id);

create table if not exists public.taloric_sched_runs (
  id          uuid primary key default gen_random_uuid(),
  schedule_id uuid references public.taloric_schedules (id) on delete cascade,   -- 비어 있으면 「지금 한 번 해 보기」(저장 안 된 미리보기)
  user_id     uuid not null references auth.users (id) on delete cascade,
  slot        timestamptz not null,
  status      text not null check (status in ('running', 'retry', 'ok', 'same', 'failed', 'skipped', 'preview')),
  attempt     integer not null default 1,
  result      text check (result is null or char_length(result) <= 3000),
  sources     jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  result_hash text,
  cost_micro  integer not null default 0,
  error       text check (error is null or char_length(error) <= 300),
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  unique (schedule_id, slot)
);
create index if not exists taloric_sched_runs_sched on public.taloric_sched_runs (schedule_id, slot desc);
create index if not exists taloric_sched_runs_user_day on public.taloric_sched_runs (user_id, created_at);

-- 알림함에 예약 결과를 담는다: 어느 실행의 결과인지(run_id)와 종류 schedule, schedule_fail 을 더한다.
alter table public.taloric_notifications add column if not exists run_id uuid references public.taloric_sched_runs (id) on delete cascade;
alter table public.taloric_notifications drop constraint if exists taloric_notifications_kind_check;
alter table public.taloric_notifications add constraint taloric_notifications_kind_check check (kind in ('created', 'change', 'unreadable', 'site', 'schedule', 'schedule_fail'));
create index if not exists taloric_notifications_run on public.taloric_notifications (run_id) where run_id is not null;

-- ---------------------------------------------------------------------------------------------
-- 권한: 내 것만 읽기. 쓰기는 함수로만.
-- ---------------------------------------------------------------------------------------------
alter table public.taloric_schedules enable row level security;
alter table public.taloric_sched_runs enable row level security;
revoke all on public.taloric_schedules, public.taloric_sched_runs from public, anon, authenticated;
grant select (id, user_id, name, prompt, kind, at_hour, dow, once_at, tz, urls, use_wiki, skill_ref, avatar, color, enabled, paused_reason, next_run_at, last_run_at, fail_streak, created_at, updated_at) on public.taloric_schedules to authenticated;
grant select (id, schedule_id, user_id, slot, status, attempt, result, sources, cost_micro, error, created_at, finished_at) on public.taloric_sched_runs to authenticated;
drop policy if exists taloric_schedules_own on public.taloric_schedules;
create policy taloric_schedules_own on public.taloric_schedules for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists taloric_sched_runs_own on public.taloric_sched_runs;
create policy taloric_sched_runs_own on public.taloric_sched_runs for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- 다음 실행 시각: 시간대(tz)의 정각. 지난 시각을 따라잡지 않고 항상 p_after 이후의 가장 가까운 때를 돌려준다. 한 번만(once)은 지나면 null.
-- ---------------------------------------------------------------------------------------------
create or replace function public.taloric_sched_next(p_kind text, p_hour integer, p_dow integer, p_once timestamptz, p_tz text, p_after timestamptz)
returns timestamptz
language plpgsql stable set search_path = public, pg_temp
as $$
declare
  loc timestamp;
  cand timestamp;
  i integer := 0;
begin
  if p_kind = 'once' then return case when p_once > p_after then p_once else null end; end if;
  loc := p_after at time zone p_tz;
  cand := date_trunc('day', loc) + make_interval(hours => p_hour);
  if cand <= loc then cand := cand + interval '1 day'; end if;
  while i < 8 loop
    exit when p_kind = 'daily'
      or (p_kind = 'weekdays' and extract(dow from cand) between 1 and 5)
      or (p_kind = 'weekly' and extract(dow from cand) = p_dow);
    cand := cand + interval '1 day';
    i := i + 1;
  end loop;
  return cand at time zone p_tz;
end $$;

-- 한 사람이 가질 수 있는 예약 수. 나중에 등급별로 바꾸려면 이 함수만 고치면 된다.
create or replace function public.taloric_sched_limit()
returns integer language sql immutable as $$ select 3 $$;

-- ---------------------------------------------------------------------------------------------
-- 사용자용 함수 (로그인 필요)
-- ---------------------------------------------------------------------------------------------
-- 만들기(p_id 가 null) 또는 고치기. 돌려주는 값은 예약 번호.
create or replace function public.taloric_sched_save(
  p_id uuid, p_name text, p_prompt text, p_kind text, p_hour integer, p_dow integer, p_once timestamptz, p_tz text,
  p_urls text[], p_wiki boolean, p_skill text, p_avatar text, p_color text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  nm text := btrim(coalesce(p_name, ''));
  pr text := btrim(coalesce(p_prompt, ''));
  v_tz text := coalesce(nullif(btrim(p_tz), ''), 'Asia/Seoul');
  v_urls text[] := '{}';
  u text;
  nxt timestamptz;
  sk text := nullif(btrim(coalesce(p_skill, '')), '');
  new_id uuid;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if char_length(nm) < 1 or char_length(nm) > 30 then raise exception 'taloric_bad_name' using errcode = 'P0001'; end if;
  if char_length(pr) < 1 or char_length(pr) > 1000 then raise exception 'taloric_bad_prompt' using errcode = 'P0001'; end if;
  if p_kind not in ('daily', 'weekdays', 'weekly', 'once') then raise exception 'taloric_bad_when' using errcode = 'P0001'; end if;
  if p_kind <> 'once' and (p_hour is null or p_hour < 0 or p_hour > 23) then raise exception 'taloric_bad_when' using errcode = 'P0001'; end if;
  if p_kind = 'weekly' and (p_dow is null or p_dow < 0 or p_dow > 6) then raise exception 'taloric_bad_when' using errcode = 'P0001'; end if;
  begin perform now() at time zone v_tz; exception when others then raise exception 'taloric_bad_tz' using errcode = 'P0001'; end;
  if p_kind = 'once' and (p_once is null or p_once < now() + interval '2 minutes' or p_once > now() + interval '366 days') then
    raise exception 'taloric_bad_when' using errcode = 'P0001';
  end if;
  foreach u in array coalesce(p_urls, '{}') loop
    u := btrim(u);
    if u = '' then continue; end if;
    if char_length(u) < 10 or char_length(u) > 2048 or u !~* '^https?://[^[:space:]]+$' then raise exception 'taloric_bad_url' using errcode = 'P0001'; end if;
    v_urls := v_urls || u;
  end loop;
  if coalesce(array_length(v_urls, 1), 0) > 2 then raise exception 'taloric_bad_url' using errcode = 'P0001'; end if;
  if sk is not null and sk !~ '^(b:[a-z0-9_-]{1,20}|[0-9a-fA-F-]{36})$' then raise exception 'taloric_bad_skill' using errcode = 'P0001'; end if;
  nxt := public.taloric_sched_next(p_kind, p_hour, p_dow, case when p_kind = 'once' then p_once end, v_tz, now());

  perform pg_advisory_xact_lock(hashtextextended('taloric_sched:' || uid::text, 0));
  if p_id is null then
    if (select count(*) from public.taloric_schedules where user_id = uid) >= public.taloric_sched_limit() then
      raise exception 'taloric_sched_limit' using errcode = 'P0001';
    end if;
    insert into public.taloric_schedules (user_id, name, prompt, kind, at_hour, dow, once_at, tz, urls, use_wiki, skill_ref, avatar, color, next_run_at)
    values (uid, nm, pr, p_kind, case when p_kind = 'once' then null else p_hour end, case when p_kind = 'weekly' then p_dow end,
            case when p_kind = 'once' then p_once end, v_tz, v_urls, coalesce(p_wiki, false), sk, p_avatar, coalesce(p_color, '#b5e61d'), nxt)
    returning id into new_id;
    return new_id;
  end if;
  update public.taloric_schedules
     set name = nm, prompt = pr, kind = p_kind, at_hour = case when p_kind = 'once' then null else p_hour end, dow = case when p_kind = 'weekly' then p_dow end,
         once_at = case when p_kind = 'once' then p_once end, tz = v_tz, urls = v_urls, use_wiki = coalesce(p_wiki, false), skill_ref = sk, avatar = p_avatar,
         color = coalesce(p_color, '#b5e61d'), next_run_at = nxt, claimed_at = null, updated_at = now(),
         -- 한 번만 예약을 고쳐서 새 시각을 주면 다시 살아난다
         enabled = case when paused_reason = 'done' then true else enabled end,
         paused_reason = case when paused_reason = 'done' then null else paused_reason end
   where id = p_id and user_id = uid
   returning id into new_id;
  if new_id is null then raise exception 'taloric_not_found' using errcode = 'P0001'; end if;
  return new_id;
end $$;

create or replace function public.taloric_sched_delete(p_id uuid)
returns void
language sql security definer set search_path = public, pg_temp
as $$ delete from public.taloric_schedules where id = p_id and user_id = auth.uid() $$;

-- 'pause' 쉬기, 'resume' 다시 켜기(실패·안 읽음으로 쉬던 것도), 'run_now' 다음 5분 안에 한 번 실행
create or replace function public.taloric_sched_set_state(p_id uuid, p_action text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  s public.taloric_schedules;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  select * into s from public.taloric_schedules where id = p_id and user_id = uid for update;
  if not found then raise exception 'taloric_not_found' using errcode = 'P0001'; end if;
  if p_action = 'pause' then
    update public.taloric_schedules set enabled = false, paused_reason = 'user', claimed_at = null where id = p_id;
  elsif p_action = 'resume' then
    if s.kind = 'once' and s.once_at <= now() then raise exception 'taloric_once_past' using errcode = 'P0001'; end if;
    -- 안 읽은 결과가 아직 14개 이상이면 다시 켜도 곧 또 쉬므로, 읽음 표시부터 하게 한다
    if (select count(*) from public.taloric_notifications where user_id = uid and kind = 'schedule' and read_at is null) >= 14 then
      raise exception 'taloric_unread' using errcode = 'P0001';
    end if;
    update public.taloric_schedules
       set enabled = true, paused_reason = null, fail_streak = 0, claimed_at = null,
           next_run_at = public.taloric_sched_next(kind, at_hour, dow, once_at, tz, now())
     where id = p_id;
  elsif p_action = 'run_now' then
    if not s.enabled then raise exception 'taloric_paused' using errcode = 'P0001'; end if;
    if s.claimed_at is not null and s.claimed_at > now() - interval '10 minutes' then return; end if;
    update public.taloric_schedules set next_run_at = now() where id = p_id;
  else
    raise exception 'taloric_bad_action' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 서버용 함수 (service_role 만)
-- ---------------------------------------------------------------------------------------------
-- 때가 된 예약을 꺼낸다. 안 읽은 결과가 14개 쌓인 사람의 예약은 쉬게 하고, 6시간 넘게 밀린 실행은 건너뛴다(몰아서 따라잡지 않는다).
-- (예약, 슬롯) 이 유일 키라서 같은 시각에 두 번 돌지 않는다. 처리 중에 죽어도 10분 뒤 다시 꺼낸다.
create or replace function public.taloric_sched_claim(p_limit integer default 10)
returns table (run_id uuid, schedule_id uuid, user_id uuid, name text, prompt text, urls text[], use_wiki boolean, skill_ref text, slot timestamptz, attempt integer)
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  r public.taloric_schedules;
  rid uuid;
  n integer;
  nxt timestamptz;
begin
  for r in
    select s.* from public.taloric_schedules s
     where s.enabled and s.next_run_at is not null and s.next_run_at <= now()
       and (s.claimed_at is null or s.claimed_at < now() - interval '10 minutes')
     order by s.next_run_at
     limit greatest(1, least(coalesce(p_limit, 10), 50))
     for update skip locked
  loop
    rid := null;
    if (select count(*) from public.taloric_notifications x where x.user_id = r.user_id and x.kind = 'schedule' and x.read_at is null) >= 14 then
      update public.taloric_schedules set enabled = false, paused_reason = 'unread', claimed_at = null where id = r.id;
      continue;
    end if;
    if r.next_run_at < now() - interval '6 hours' then
      insert into public.taloric_sched_runs (schedule_id, user_id, slot, status, error, finished_at)
      values (r.id, r.user_id, r.next_run_at, 'skipped', 'late', now()) on conflict (schedule_id, slot) do nothing;
      nxt := public.taloric_sched_next(r.kind, r.at_hour, r.dow, r.once_at, r.tz, now());
      update public.taloric_schedules
         set next_run_at = nxt, claimed_at = null,
             enabled = case when nxt is null then false else enabled end,
             paused_reason = case when nxt is null then 'done' else paused_reason end
       where id = r.id;
      continue;
    end if;
    insert into public.taloric_sched_runs as x (schedule_id, user_id, slot, status, attempt)
    values (r.id, r.user_id, r.next_run_at, 'running', r.retries + 1)
    on conflict (schedule_id, slot) do update set attempt = x.attempt + 1, status = 'running' where x.status in ('running', 'retry')
    returning x.id, x.attempt into rid, n;
    if rid is null then   -- 이미 끝난 같은 시각의 실행이면 다시 하지 않고 다음 시각으로 넘긴다
      update public.taloric_schedules set claimed_at = null,
             next_run_at = public.taloric_sched_next(r.kind, r.at_hour, r.dow, r.once_at, r.tz, greatest(now(), r.next_run_at)) where id = r.id;
      continue;
    end if;
    update public.taloric_schedules set claimed_at = now() where id = r.id;
    run_id := rid; schedule_id := r.id; user_id := r.user_id; name := r.name; prompt := r.prompt; urls := r.urls;
    use_wiki := r.use_wiki; skill_ref := r.skill_ref; slot := r.next_run_at; attempt := n;
    return next;
  end loop;
end $$;

-- 한 번의 실행 결과를 저장한다. p_status: ok | failed | skipped. 결과가 직전 성공 결과와 같으면(해시) 알림 없이 'same' 으로 남긴다(첫 결과는 항상 알린다).
-- p_retry_min 이 있으면 실패해도 그만큼 뒤에 다시 시도하게 하고 알림도 연속 실패 횟수도 건드리지 않는다.
-- 알림: 성공은 schedule, 첫 실패와 3번 연속 실패로 쉬게 될 때는 schedule_fail 한 개씩.
create or replace function public.taloric_sched_finish(
  p_run uuid, p_status text, p_result text, p_sources jsonb, p_hash text, p_cost integer, p_error text, p_retry_min integer default null)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  r public.taloric_sched_runs;
  s public.taloric_schedules;
  st text := p_status;
  prev text;
  nxt timestamptz;
  streak integer;
  stop boolean := false;
  body text;
begin
  if p_status not in ('ok', 'failed', 'skipped') then raise exception 'taloric_bad_status' using errcode = 'P0001'; end if;
  select * into r from public.taloric_sched_runs where id = p_run for update;
  if not found or r.schedule_id is null then return 'gone'; end if;
  select * into s from public.taloric_schedules where id = r.schedule_id for update;
  if not found then return 'gone'; end if;
  if r.status not in ('running', 'retry') then return 'done'; end if;

  if st = 'failed' and p_retry_min is not null and s.retries < 2 then
    update public.taloric_sched_runs set status = 'retry', error = left(p_error, 300), cost_micro = cost_micro + coalesce(p_cost, 0) where id = p_run;
    update public.taloric_schedules set next_run_at = now() + make_interval(mins => greatest(1, least(p_retry_min, 240))), claimed_at = null, retries = s.retries + 1 where id = s.id;
    return 'retry';
  end if;

  if st = 'ok' then
    select x.result_hash into prev from public.taloric_sched_runs x
     where x.schedule_id = r.schedule_id and x.status in ('ok', 'same') and x.id <> p_run order by x.slot desc limit 1;
    if prev is not null and prev = p_hash then st := 'same'; end if;
  end if;

  update public.taloric_sched_runs
     set status = st, result = case when st in ('ok', 'same') then left(p_result, 3000) end, sources = coalesce(p_sources, '[]'::jsonb),
         result_hash = case when st in ('ok', 'same') then p_hash end, cost_micro = cost_micro + coalesce(p_cost, 0),
         error = left(p_error, 300), finished_at = now()
   where id = p_run;

  streak := case when st in ('ok', 'same') then 0 when st = 'failed' then s.fail_streak + 1 else s.fail_streak end;
  nxt := public.taloric_sched_next(s.kind, s.at_hour, s.dow, s.once_at, s.tz, greatest(now(), r.slot));
  if streak >= 3 then stop := true; end if;
  update public.taloric_schedules
     set fail_streak = streak, retries = 0, last_run_at = now(), claimed_at = null, next_run_at = nxt,
         enabled = case when stop or nxt is null then false else enabled end,
         paused_reason = case when stop then 'failed' when nxt is null then 'done' else paused_reason end
   where id = s.id;

  if st = 'ok' then
    body := left(regexp_replace(coalesce(p_result, ''), '\s+', ' ', 'g'), 160);
    insert into public.taloric_notifications (user_id, watch_id, kind, title, body, run_id)
    values (r.user_id, null, 'schedule', left(s.name, 60), body, p_run);
  elsif st = 'failed' and (stop or s.fail_streak = 0) then
    insert into public.taloric_notifications (user_id, watch_id, kind, title, body, run_id)
    values (r.user_id, null, 'schedule_fail',
            case when stop then '예약을 쉬게 했어요: ' || left(s.name, 40) else '예약을 실행하지 못했어요: ' || left(s.name, 40) end,
            left(coalesce(p_error, ''), 200), p_run);
  end if;
  return st;
end $$;

-- 오래된 것 정리 (하루 한 번 크론으로). 감시와 사이트 소식 정리에 예약 정리를 더했다.
create or replace function public.taloric_cleanup()
returns void
language sql security definer set search_path = public, pg_temp
as $$
  delete from public.taloric_notifications where read_at is not null and created_at < now() - interval '60 days';
  delete from public.taloric_notifications where created_at < now() - interval '180 days';
  delete from public.taloric_usage where day < current_date - 35;
  delete from public.taloric_pages p where p.fetched_at < now() - interval '30 days';
  delete from public.taloric_site_changes where published_at is not null and published_at < now() - interval '30 days';
  delete from public.taloric_site_changes where published_at is null and detected_at < now() - interval '5 days';
  delete from public.taloric_sched_runs where created_at < now() - interval '30 days';
  delete from public.taloric_sched_runs r using (
    select id, row_number() over (partition by schedule_id order by slot desc) as rn from public.taloric_sched_runs where schedule_id is not null
  ) x where r.id = x.id and x.rn > 30;
$$;

revoke execute on function public.taloric_sched_save(uuid, text, text, text, integer, integer, timestamptz, text, text[], boolean, text, text, text),
  public.taloric_sched_delete(uuid), public.taloric_sched_set_state(uuid, text), public.taloric_sched_limit(), public.taloric_sched_next(text, integer, integer, timestamptz, text, timestamptz) from public, anon;
grant execute on function public.taloric_sched_save(uuid, text, text, text, integer, integer, timestamptz, text, text[], boolean, text, text, text),
  public.taloric_sched_delete(uuid), public.taloric_sched_set_state(uuid, text) to authenticated;

revoke execute on function public.taloric_sched_claim(integer), public.taloric_sched_finish(uuid, text, text, jsonb, text, integer, text, integer), public.taloric_cleanup() from public, anon, authenticated;
grant execute on function public.taloric_sched_claim(integer), public.taloric_sched_finish(uuid, text, text, jsonb, text, integer, text, integer), public.taloric_cleanup() to service_role;
grant select, insert, update, delete on public.taloric_schedules, public.taloric_sched_runs to service_role;
