-- Taloric 「판 다시보기」: 게임이 내 Taloric 에게 지금 상태와 장면을 직접 알려 준다(사진 없이 숫자와 짧은 글만).
-- 켜는 곳은 기존 「내 활동」 스위치(taloric_activity_optin) 하나뿐이다. 꺼져 있으면 아래 함수들이 아무것도 저장하지 않고 돌려주지도 않는다(서버가 거부).
-- 본인 것만: 함수는 auth.uid() 만 쓰고, 표는 본인 행만 읽을 수 있고 쓰기는 함수로만 된다. 스위치를 끄면 올라간 판 기록이 바로 지워진다.
-- 저장하는 것은 게임별 지금 상태 한 줄과 최근 장면 60개(돌려 쓴다)뿐이다. 여러 번 실행해도 안전하다. 먼저 08(내 활동) SQL 이 적용되어 있어야 한다.

create table if not exists public.taloric_live_now (
  user_id    uuid not null references auth.users (id) on delete cascade,
  game       text not null check (game ~ '^[a-z0-9]{2,24}$'),
  session    text not null check (session ~ '^[A-Za-z0-9]{4,12}$'),
  state      jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and pg_column_size(state) <= 1200),
  seq        integer not null default 0,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  event_at   timestamptz not null default 'epoch',
  ended      boolean not null default false,
  primary key (user_id, game)
);

create table if not exists public.taloric_live_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  game    text not null check (game ~ '^[a-z0-9]{2,24}$'),
  slot    integer not null check (slot between 0 and 59),
  seq     integer not null,
  session text not null,
  at      timestamptz not null default now(),
  kind    text not null,
  label   text not null default '',
  data    jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 600),
  primary key (user_id, game, slot)
);

alter table public.taloric_live_now enable row level security;
alter table public.taloric_live_events enable row level security;
revoke all on public.taloric_live_now, public.taloric_live_events from public, anon, authenticated;
grant all on public.taloric_live_now, public.taloric_live_events to service_role;
grant select on public.taloric_live_now, public.taloric_live_events to authenticated;
drop policy if exists taloric_live_now_own on public.taloric_live_now;
drop policy if exists taloric_live_events_own on public.taloric_live_events;
create policy taloric_live_now_own on public.taloric_live_now for select to authenticated using (user_id = (select auth.uid()));
create policy taloric_live_events_own on public.taloric_live_events for select to authenticated using (user_id = (select auth.uid()));

-- 평평한 {이름: 숫자 또는 짧은 글} 만 남긴다. 이름은 한글·영문·숫자·공백·_.- 12자 이하, 글은 16자 이하(특수문자 뺌), 숫자는 ±1e9, 최대 p_max 개.
create or replace function public.taloric__live_clean(p jsonb, p_max integer)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select e.key as k,
           case when jsonb_typeof(e.value) = 'number'
                then to_jsonb(least(greatest((e.value #>> '{}')::numeric, -1000000000), 1000000000))
                else to_jsonb(left(btrim(regexp_replace(e.value #>> '{}', '[^가-힣A-Za-z0-9 _.:/%+-]', '', 'g')), 16)) end as v
      from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
     where e.key ~ '^[가-힣A-Za-z0-9 _.-]{1,12}$' and jsonb_typeof(e.value) in ('number', 'string')
       and (jsonb_typeof(e.value) = 'number' or length(btrim(regexp_replace(e.value #>> '{}', '[^가-힣A-Za-z0-9 _.:/%+-]', '', 'g'))) > 0)
     limit greatest(p_max, 0)
  ) s;
$$;

-- 게임이 올린다. 켜 둔 사람만 저장하고 아니면 false. p_state: 지금 상태(2초에 한 번만 반영), p_event: {kind, label, data} 장면 하나(1초에 하나).
-- kind: start kill death round wave level win lose end note. end 를 올리면 그 판은 끝난 것으로 본다(같은 판 번호로 더 올려도 무시).
create or replace function public.taloric_live_push(p_game text, p_session text, p_state jsonb default null, p_event jsonb default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  r public.taloric_live_now%rowtype;
  fresh boolean := false;
  kind text; lab text; sq integer;
begin
  if uid is null or p_game is null or p_game !~ '^[a-z0-9]{2,24}$' or p_session is null or p_session !~ '^[A-Za-z0-9]{4,12}$' then return false; end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then return false; end if;
  select * into r from taloric_live_now where user_id = uid and game = p_game for update;
  if not found then
    insert into taloric_live_now (user_id, game, session) values (uid, p_game, p_session) returning * into r;
    fresh := true;
  elsif r.session <> p_session then
    update taloric_live_now set session = p_session, state = '{}'::jsonb, started_at = now(), updated_at = now(), ended = false where user_id = uid and game = p_game returning * into r;
    fresh := true;
  elsif r.ended then
    return false;
  end if;

  if p_state is not null and (fresh or r.updated_at < now() - interval '2 seconds') then
    update taloric_live_now set state = taloric__live_clean(p_state, 10), updated_at = now() where user_id = uid and game = p_game;
  end if;

  if p_event is not null and jsonb_typeof(p_event) = 'object' then
    kind := p_event ->> 'kind';
    if kind in ('start', 'kill', 'death', 'round', 'wave', 'level', 'win', 'lose', 'end', 'note') and (fresh or r.event_at < now() - interval '1 second' or kind in ('end', 'win', 'lose')) then
      lab := left(btrim(regexp_replace(coalesce(p_event ->> 'label', ''), '[^가-힣A-Za-z0-9 _.:/%+-]', '', 'g')), 24);
      sq := r.seq;
      insert into taloric_live_events (user_id, game, slot, seq, session, at, kind, label, data)
      values (uid, p_game, sq % 60, sq, p_session, now(), kind, lab, taloric__live_clean(p_event -> 'data', 8))
      on conflict (user_id, game, slot) do update set seq = excluded.seq, session = excluded.session, at = excluded.at, kind = excluded.kind, label = excluded.label, data = excluded.data;
      update taloric_live_now set seq = sq + 1, event_at = now(), updated_at = now(), ended = (kind = 'end') where user_id = uid and game = p_game;
    end if;
  end if;
  return true;
end;
$$;

-- 내 Taloric 이 읽는다. 꺼져 있으면 {off:true}. 시각은 서버가 계산한 "몇 초 전"으로 준다(기기 시계가 달라도 맞게).
-- now: 게임별 지금 상태(최근 6시간). ev: 최근 장면(최근 6시간, 최대 60개, 오래된 것부터).
create or replace function public.taloric_live_get()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); nw jsonb; ev jsonb;
begin
  if uid is null then return jsonb_build_object('off', true); end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then return jsonb_build_object('off', true); end if;
  select coalesce(jsonb_agg(jsonb_build_object('g', game, 's', session, 'st', state, 'u', extract(epoch from now() - updated_at)::int, 'a', extract(epoch from now() - started_at)::int, 'e', ended) order by updated_at desc), '[]'::jsonb)
    into nw from taloric_live_now where user_id = uid and updated_at > now() - interval '6 hours';
  select coalesce(jsonb_agg(jsonb_build_object('g', game, 's', session, 'q', seq, 't', extract(epoch from now() - at)::int, 'k', kind, 'l', label, 'd', data) order by at, seq), '[]'::jsonb)
    into ev from (select * from taloric_live_events where user_id = uid and at > now() - interval '6 hours' order by at desc limit 60) x;
  return jsonb_build_object('v', 1, 'now', nw, 'ev', ev);
end;
$$;

-- 내 판 기록 지우기(스위치를 끌 때도 부른다)
create or replace function public.taloric_live_clear()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  delete from taloric_live_events where user_id = uid;
  delete from taloric_live_now where user_id = uid;
  return true;
end;
$$;

-- 스위치를 끄면 교육 진도(기존)와 판 기록(새로)을 같이 지운다. 나머지는 08 의 함수와 같다.
create or replace function public.taloric_activity_set(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  insert into taloric_activity_optin (user_id, enabled, updated_at) values (uid, coalesce(p_on, false), now())
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
  if not coalesce(p_on, false) then
    delete from ff_edu_progress where user_id = uid;
    delete from taloric_live_events where user_id = uid;
    delete from taloric_live_now where user_id = uid;
  end if;
  return coalesce(p_on, false);
end;
$$;

revoke execute on function public.taloric__live_clean(jsonb, integer), public.taloric_live_push(text, text, jsonb, jsonb), public.taloric_live_get(), public.taloric_live_clear(), public.taloric_activity_set(boolean) from public, anon;
grant execute on function public.taloric_live_push(text, text, jsonb, jsonb), public.taloric_live_get(), public.taloric_live_clear(), public.taloric_activity_set(boolean) to authenticated;
