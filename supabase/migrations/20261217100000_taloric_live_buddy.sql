-- Taloric 「게임 곁」이 켜져 있는 동안에는 「내 활동」 스위치가 꺼져 있어도 그 게임이 보내는 판 기록(숫자와 짧은 글)을 받는다.
-- 사람이 직접 「게임 곁에 두기」로 화면 공유를 시작한 동안만(45분, 화면이 10분마다 갱신) 허용하고, 끝나면 바로 닫는다. 새 설정 스위치는 없다.
-- 본인 것만(auth.uid), 읽기는 본인만, 지우는 것은 기존 taloric_live_clear. 여러 번 실행해도 안전하다. 먼저 20261208100000_taloric_live.sql 이 적용되어 있어야 한다.

create table if not exists public.taloric_live_buddy (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  until_at timestamptz not null default 'epoch'
);
alter table public.taloric_live_buddy enable row level security;
revoke all on public.taloric_live_buddy from public, anon, authenticated;
grant all on public.taloric_live_buddy to service_role;

create or replace function public.taloric__live_allowed(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_uid is not null and (
    coalesce((select enabled from taloric_activity_optin where user_id = p_uid), false)
    or coalesce((select until_at > now() from taloric_live_buddy where user_id = p_uid), false));
$$;

-- 게임 곁을 켜면 true, 끄면 false. 끄면 기간을 바로 끝낸다(지우지 않고 지난 시각으로 돌린다).
create or replace function public.taloric_live_buddy(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  insert into taloric_live_buddy (user_id, until_at) values (uid, case when coalesce(p_on, false) then now() + interval '45 minutes' else 'epoch' end)
  on conflict (user_id) do update set until_at = excluded.until_at;
  return coalesce(p_on, false);
end;
$$;

-- 게임 쪽(ff-live.js)이 "보내도 되는지" 묻는 곳: 「내 활동」이 켜져 있거나 게임 곁이 켜져 있으면 true
create or replace function public.taloric_live_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.taloric__live_allowed(auth.uid()); $$;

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
  if not public.taloric__live_allowed(uid) then return false; end if;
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
  if not public.taloric__live_allowed(uid) then return jsonb_build_object('off', true); end if;
  select coalesce(jsonb_agg(jsonb_build_object('g', game, 's', session, 'st', state, 'u', extract(epoch from now() - updated_at)::int, 'a', extract(epoch from now() - started_at)::int, 'e', ended) order by updated_at desc), '[]'::jsonb)
    into nw from taloric_live_now where user_id = uid and updated_at > now() - interval '6 hours';
  select coalesce(jsonb_agg(jsonb_build_object('g', game, 's', session, 'q', seq, 't', extract(epoch from now() - at)::int, 'k', kind, 'l', label, 'd', data) order by at, seq), '[]'::jsonb)
    into ev from (select * from taloric_live_events where user_id = uid and at > now() - interval '6 hours' order by at desc limit 60) x;
  return jsonb_build_object('v', 1, 'now', nw, 'ev', ev);
end;
$$;

revoke execute on function public.taloric__live_allowed(uuid), public.taloric_live_buddy(boolean), public.taloric_live_ok(), public.taloric_live_push(text, text, jsonb, jsonb), public.taloric_live_get() from public, anon;
grant execute on function public.taloric_live_buddy(boolean), public.taloric_live_ok(), public.taloric_live_push(text, text, jsonb, jsonb), public.taloric_live_get() to authenticated;
