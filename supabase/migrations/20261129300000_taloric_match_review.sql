-- Taloric 「판 복기 코치」: 내 활동(taloric_activity_optin)을 켠 사람이 "이번 판 복기해줘"라고 물을 때만, 본인 Stickseum 최근 경기 기록을 짧은 숫자 요약으로 돌려준다.
-- 새 표는 없다. 읽는 곳은 ff_game_saves(본인만 RLS)의 'stickseumMatchStats_v2' 한 줄뿐이고 아무것도 쓰거나 저장하지 않는다. 여러 번 실행해도 안전하다.
-- 먼저 08_sql_activity.sql(taloric_activity_optin)이 적용되어 있어야 한다.
-- 돌려주는 값: 날짜, 모드·맵·캐릭터 번호(영문·숫자), 내 킬·데스·어시·피해, 참가 인원, 순위, 나를 뺀 평균. 이름·글자는 넣지 않는다.
-- 기록에 없는 것: 판 안의 시간 흐름(언제 죽었는지), 위치, 스킬 사용. 그래서 "어디서 늦었는지"는 시간이 아니라 숫자 비교로만 말한다.

create or replace function public.taloric__tr_num(x jsonb)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when jsonb_typeof(x) = 'number' then least(greatest((x #>> '{}')::numeric, 0), 1000000) end;
$$;
revoke all on function public.taloric__tr_num(jsonb) from public, anon, authenticated;

create or replace function public.taloric_match_review()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  raw text; j jsonb; ms jsonb;
begin
  if uid is null then return jsonb_build_object('v', 1, 'off', true); end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then
    return jsonb_build_object('v', 1, 'off', true);
  end if;

  select s.v into raw from ff_game_saves s where s.user_id = uid and s.game = 'stickseum' and s.k = 'stickseumMatchStats_v2';
  if raw is null or length(raw) > 400000 then return jsonb_build_object('v', 1, 'game', 'stickseum', 'matches', '[]'::jsonb); end if;
  begin j := raw::jsonb; exception when others then j := null; end;
  if j is null or jsonb_typeof(j) <> 'object' or jsonb_typeof(j -> 'recent') <> 'array' then
    return jsonb_build_object('v', 1, 'game', 'stickseum', 'matches', '[]'::jsonb);
  end if;

  with q as (
    select e.value as mm, e.ordinality as ord
      from jsonb_array_elements(j -> 'recent') with ordinality e
     where jsonb_typeof(e.value) = 'object' and e.ordinality <= 10
  ), r as (
    select q.ord, q.mm,
           case when jsonb_typeof(x.value -> 'id') = 'string' then left(x.value ->> 'id', 40) end as id,
           case when (x.value ->> 'w') ~ '^[A-Za-z0-9_-]{1,24}$' then x.value ->> 'w' end as w,
           coalesce(taloric__tr_num(x.value -> 'b'), 0) = 1 as bot,
           coalesce(taloric__tr_num(x.value -> 'win'), 0) = 1 as win,
           coalesce(taloric__tr_num(x.value -> 'k'), 0) as k,
           coalesce(taloric__tr_num(x.value -> 'd'), 0) as d,
           coalesce(taloric__tr_num(x.value -> 'a'), 0) as a,
           coalesce(taloric__tr_num(x.value -> 'dm'), 0) as dm
      from q, jsonb_array_elements(case when jsonb_typeof(q.mm -> 'rows') = 'array' then q.mm -> 'rows' else '[]'::jsonb end) with ordinality x
     where x.ordinality <= 16 and jsonb_typeof(x.value) = 'object'
  ), per as (
    select distinct on (me.ord) me.ord, me.mm, me.w, me.win, me.k, me.d, me.a, me.dm,
           (select count(*) from r t where t.ord = me.ord) as n,
           (select count(*) from r t where t.ord = me.ord and t.bot) as bots,
           1 + (select count(*) from r t where t.ord = me.ord and t.id is distinct from me.id and t.k > me.k) as rk_k,
           1 + (select count(*) from r t where t.ord = me.ord and t.id is distinct from me.id and t.dm > me.dm) as rk_dm,
           (select round(avg(t.k), 1) from r t where t.ord = me.ord and t.id is distinct from me.id) as o_k,
           (select round(avg(t.d), 1) from r t where t.ord = me.ord and t.id is distinct from me.id) as o_d,
           (select round(avg(t.dm)) from r t where t.ord = me.ord and t.id is distinct from me.id) as o_dm
      from r me
     where me.id is not null and me.id = left(me.mm ->> 'me', 40)
     order by me.ord
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'day', case when jsonb_typeof(p.mm -> 'ts') = 'number' and (p.mm ->> 'ts')::numeric between 1000000000000 and 4102444800000 then to_char(to_timestamp((p.mm ->> 'ts')::numeric / 1000.0) at time zone 'Asia/Seoul', 'YYYY-MM-DD') end,
      'mode', case when (p.mm ->> 'mode') ~ '^[A-Za-z0-9_-]{1,24}$' then p.mm ->> 'mode' end,
      'map', case when (p.mm ->> 'map') ~ '^[A-Za-z0-9_-]{1,40}$' then p.mm ->> 'map' end,
      'w', p.w, 'win', p.win, 'k', p.k, 'd', p.d, 'a', p.a, 'dm', p.dm,
      'n', p.n, 'bots', p.bots, 'rk_k', p.rk_k, 'rk_dm', p.rk_dm, 'o_k', p.o_k, 'o_d', p.o_d, 'o_dm', p.o_dm
    )) order by p.ord), '[]'::jsonb) into ms
  from per p;

  return jsonb_build_object('v', 1, 'game', 'stickseum', 'matches', ms);
end;
$$;
revoke all on function public.taloric_match_review() from public, anon;
grant execute on function public.taloric_match_review() to authenticated;
