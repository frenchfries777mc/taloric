-- 게임이 알고 있는 것을 더 많이 보내도록 한도를 넓힌다: 상태는 40개까지(이름 16자, 글 24자), 장면 값은 16개까지.
-- 크기 한도도 같이 올린다(상태 1200 -> 4000바이트, 장면 값 600 -> 1500바이트). 여러 번 실행해도 안전하다. 먼저 20261217100000_taloric_live_buddy.sql 이 적용되어 있어야 한다.

alter table public.taloric_live_now drop constraint if exists taloric_live_now_state_check;
alter table public.taloric_live_now add constraint taloric_live_now_state_check check (jsonb_typeof(state) = 'object' and pg_column_size(state) <= 4000);
alter table public.taloric_live_events drop constraint if exists taloric_live_events_data_check;
alter table public.taloric_live_events add constraint taloric_live_events_data_check check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 1500);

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
                else to_jsonb(left(btrim(regexp_replace(e.value #>> '{}', '[^가-힣A-Za-z0-9 _.:/%+-]', '', 'g')), 24)) end as v
      from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
     where e.key ~ '^[가-힣A-Za-z0-9 _.-]{1,16}$' and jsonb_typeof(e.value) in ('number', 'string')
       and (jsonb_typeof(e.value) = 'number' or length(btrim(regexp_replace(e.value #>> '{}', '[^가-힣A-Za-z0-9 _.:/%+-]', '', 'g'))) > 0)
     limit greatest(p_max, 0)
  ) s;
$$;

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
    update taloric_live_now set state = taloric__live_clean(p_state, 40), updated_at = now() where user_id = uid and game = p_game;
  end if;

  if p_event is not null and jsonb_typeof(p_event) = 'object' then
    kind := p_event ->> 'kind';
    if kind in ('start', 'kill', 'death', 'round', 'wave', 'level', 'win', 'lose', 'end', 'note') and (fresh or r.event_at < now() - interval '1 second' or kind in ('end', 'win', 'lose')) then
      lab := left(btrim(regexp_replace(coalesce(p_event ->> 'label', ''), '[^가-힣A-Za-z0-9 _.:/%+-]', '', 'g')), 24);
      sq := r.seq;
      insert into taloric_live_events (user_id, game, slot, seq, session, at, kind, label, data)
      values (uid, p_game, sq % 60, sq, p_session, now(), kind, lab, taloric__live_clean(p_event -> 'data', 16))
      on conflict (user_id, game, slot) do update set seq = excluded.seq, session = excluded.session, at = excluded.at, kind = excluded.kind, label = excluded.label, data = excluded.data;
      update taloric_live_now set seq = sq + 1, event_at = now(), updated_at = now(), ended = (kind = 'end') where user_id = uid and game = p_game;
    end if;
  end if;
  return true;
end;
$$;

revoke execute on function public.taloric__live_clean(jsonb, integer), public.taloric_live_push(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.taloric_live_push(text, text, jsonb, jsonb) to authenticated;
