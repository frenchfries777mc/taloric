-- Taloric 「내 순위 비교」: "내 판당 킬 상위 몇 %야?" 같은 질문에 모든 사이트 게임의 기록을 같은 사람들끼리 비교해 순위를 돌려준다. 여러 번 실행해도 안전하다(DELETE 없음).
-- 먼저 28_sql_coach.sql(taloric__coach_target, taloric__co_num)과 08_sql_activity.sql(내 활동 스위치)이 적용되어 있어야 한다.
-- 설계: /taloric-rank/design.md.
--  · 함수는 auth.uid()만 쓴다. 내 값은 서버가 내 기록에서 직접 읽는다(요청이 알려 주는 값은 받지 않는다).
--  · 돌려주는 값은 인원수, 나보다 높은 사람 수, 같은 사람 수, 내 값뿐이다. 이름·계정 번호·다른 사람의 값은 나가지 않는다.
--  · 내 활동이 꺼져 있으면 아무것도 돌려주지 않는다. 비교 대상에는 그 지표 기록이 있는 모든 사람이 들어간다(사장님 결정).
--  · 지표 목록은 아래 taloric__rank_vals 한 곳에 있다(게임 · 지표 · 값을 구하는 식). 새 지표는 여기에 한 줄 더하고 js/rank-calc.js 의 표에 같이 적는다.

-- 글자로 된 저장 값을 안전하게 JSON 으로(실패하거나 너무 크면 null)
create or replace function public.taloric__rk_json(x text)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare j jsonb;
begin
  if x is null or length(x) > 400000 then return null; end if;
  begin j := x::jsonb; exception when others then return null; end;
  return j;
end;
$$;
revoke all on function public.taloric__rk_json(text) from public, anon, authenticated;

-- 객체(맵)의 값 중 숫자만 더한다(Crown Envoy 별 합계)
create or replace function public.taloric__rk_mapsum(x jsonb)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when jsonb_typeof(x) = 'object'
    then (select coalesce(sum(taloric__co_num(e.value)), 0) from jsonb_each(x) e) end;
$$;
revoke all on function public.taloric__rk_mapsum(jsonb) from public, anon, authenticated;

-- 객체의 칸 수(클리어한 장 수 등)
create or replace function public.taloric__rk_keys(x jsonb)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when jsonb_typeof(x) = 'object' then (select count(*) from jsonb_object_keys(x))::numeric end;
$$;
revoke all on function public.taloric__rk_keys(jsonb) from public, anon, authenticated;

-- Stickseum 판 기록: 모드 하나의 사람별 합계(판 수 m, 승 w, 킬 k, 데스 d, 피해 dm). 모드가 비어 있으면 빈 결과.
create or replace function public.taloric__rk_ss(p_mode text)
returns table (uid uuid, m numeric, w numeric, k numeric, d numeric, dm numeric)
language sql
stable
security definer
set search_path = public
as $$
  select s.user_id,
         sum(coalesce(taloric__co_num(ch.value -> 'me' -> 'm'), 0)),
         sum(coalesce(taloric__co_num(ch.value -> 'me' -> 'w'), 0)),
         sum(coalesce(taloric__co_num(ch.value -> 'me' -> 'k'), 0)),
         sum(coalesce(taloric__co_num(ch.value -> 'me' -> 'd'), 0)),
         sum(coalesce(taloric__co_num(ch.value -> 'me' -> 'dm'), 0))
    from ff_game_saves s
    cross join lateral (select taloric__rk_json(s.v) as j) p
    cross join lateral jsonb_each(case when jsonb_typeof(p.j -> 'modes' -> p_mode -> 'chars') = 'object' then p.j -> 'modes' -> p_mode -> 'chars' else '{}'::jsonb end) ch
   where s.game = 'stickseum' and s.k = 'stickseumMatchStats_v2' and p_mode ~ '^[A-Za-z0-9_-]{1,24}$'
     and jsonb_typeof(ch.value -> 'me') = 'object'
   group by s.user_id;
$$;
revoke all on function public.taloric__rk_ss(text) from public, anon, authenticated;

-- 내가 가장 많이 한 Stickseum 모드(판 수 기준). 없으면 null.
create or replace function public.taloric__rk_ss_mode(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select t.mode from (
    select md.key as mode, sum(coalesce(taloric__co_num(ch.value -> 'me' -> 'm'), 0)) as m
      from ff_game_saves s
      cross join lateral (select taloric__rk_json(s.v) as j) p
      cross join lateral jsonb_each(case when jsonb_typeof(p.j -> 'modes') = 'object' then p.j -> 'modes' else '{}'::jsonb end) md
      cross join lateral jsonb_each(case when jsonb_typeof(md.value -> 'chars') = 'object' then md.value -> 'chars' else '{}'::jsonb end) ch
     where s.user_id = p_uid and s.game = 'stickseum' and s.k = 'stickseumMatchStats_v2' and md.key ~ '^[A-Za-z0-9_-]{1,24}$'
       and jsonb_typeof(ch.value -> 'me') = 'object'
     group by md.key
  ) t order by t.m desc, t.mode limit 1;
$$;
revoke all on function public.taloric__rk_ss_mode(uuid) from public, anon, authenticated;

-- ===== 지표 목록: (게임, 지표) -> 사람별 값. cnt 는 카드에 같이 보여 주는 판 수(없으면 null) =====
-- 공통(모든 게임, 서버 기록 ff_played): plays 플레이 횟수, ach 도전과제 달성 수
-- seumarena: rp 점수, peak 최고 점수, games 판 수, wins 승리 수, winrate 승률(10판 이상)
-- stickseum: ranked_rating 랭크전 점수(이번 달), kills_per_match / kd / damage_per_match / winrate (모드별, 10판 이상)
-- dummyparty: matches, wins, winrate(10판 이상) · tumblecrown: honor, clears · vowkeep: honor, clears, deep
-- kitchendefense: best, kills · crownenvoy: stars · isleport: earned
create or replace function public.taloric__rank_vals(p_game text, p_metric text, p_mode text)
returns table (uid uuid, val numeric, cnt numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_game !~ '^[a-z0-9_]{2,24}$' or p_metric !~ '^[a-z_]{2,24}$' then return; end if;

  if p_metric = 'plays' then
    return query select pl.user_id, pl.plays::numeric, null::numeric from ff_played pl where pl.game = p_game;
    return;
  elsif p_metric = 'ach' then
    return query select pl.user_id, pl.ach_done::numeric, null::numeric from ff_played pl where pl.game = p_game;
    return;
  end if;

  if p_game = 'seumarena' then
    return query
      with cur as (select r.season from seumarena_rank r order by r.updated desc limit 1)
      select r.user_id,
             case p_metric when 'rp' then r.rp when 'peak' then r.peak when 'games' then r.games when 'wins' then r.wins
                           when 'winrate' then r.wins * 100.0 / nullif(r.games, 0) end::numeric,
             case when p_metric = 'winrate' then r.games::numeric end
        from seumarena_rank r, cur
       where r.season = cur.season and p_metric in ('rp', 'peak', 'games', 'wins', 'winrate')
         and (p_metric <> 'winrate' or r.games >= 10);

  elsif p_game = 'stickseum' and p_metric = 'ranked_rating' then
    return query
      select r.user_id, r.rating::numeric, (r.wins + r.losses)::numeric
        from ranked_ratings r
       where r.season = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');

  elsif p_game = 'stickseum' and p_metric in ('kills_per_match', 'kd', 'damage_per_match', 'winrate') then
    return query
      select s.uid,
             (case p_metric when 'kills_per_match' then s.k / s.m when 'kd' then s.k / greatest(s.d, 1)
                            when 'damage_per_match' then s.dm / s.m when 'winrate' then s.w * 100.0 / s.m end)::numeric,
             s.m
        from taloric__rk_ss(p_mode) s
       where s.m >= 10
         and (case p_metric when 'kills_per_match' then s.k / s.m <= 60 when 'kd' then s.k / greatest(s.d, 1) <= 100
                            when 'damage_per_match' then s.dm / s.m <= 100000 else s.w <= s.m end);

  elsif p_game = 'dummyparty' and p_metric in ('matches', 'wins', 'winrate') then
    return query
      select s.user_id,
             (case p_metric when 'matches' then taloric__co_num(p.j -> 'matches') when 'wins' then taloric__co_num(p.j -> 'wins')
                            when 'winrate' then taloric__co_num(p.j -> 'wins') * 100.0 / nullif(taloric__co_num(p.j -> 'matches'), 0) end)::numeric,
             case when p_metric = 'winrate' then taloric__co_num(p.j -> 'matches') end
        from ff_game_saves s cross join lateral (select taloric__rk_json(s.v) as j) p
       where s.game = 'dummyparty' and s.k = 'dummyparty.stats' and jsonb_typeof(p.j) = 'object'
         and taloric__co_num(p.j -> 'matches') is not null
         and (p_metric <> 'winrate' or taloric__co_num(p.j -> 'matches') >= 10)
         and coalesce(taloric__co_num(p.j -> 'wins'), 0) <= taloric__co_num(p.j -> 'matches');

  elsif p_game = 'tumblecrown' and p_metric in ('honor', 'clears') then
    return query
      select s.user_id, (case p_metric when 'honor' then taloric__co_num(p.j -> 'honor') else taloric__rk_keys(p.j -> 'clears') end)::numeric, null::numeric
        from ff_game_saves s cross join lateral (select taloric__rk_json(s.v) as j) p
       where s.game = 'tumblecrown' and s.k = 'tumblecrown.save' and jsonb_typeof(p.j) = 'object'
         and (case p_metric when 'honor' then taloric__co_num(p.j -> 'honor') else taloric__rk_keys(p.j -> 'clears') end) is not null;

  elsif p_game = 'vowkeep' and p_metric in ('honor', 'clears', 'deep') then
    return query
      select s.user_id, (case p_metric when 'honor' then taloric__co_num(p.j -> 'honor') when 'clears' then taloric__rk_keys(p.j -> 'clears')
                                      else taloric__co_num(p.j -> 'deepBest') end)::numeric, null::numeric
        from ff_game_saves s cross join lateral (select taloric__rk_json(s.v) as j) p
       where s.game = 'vowkeep' and s.k = 'vowkeep.save' and jsonb_typeof(p.j) = 'object'
         and (case p_metric when 'honor' then taloric__co_num(p.j -> 'honor') when 'clears' then taloric__rk_keys(p.j -> 'clears')
                            else taloric__co_num(p.j -> 'deepBest') end) is not null;

  elsif p_game = 'kitchendefense' and p_metric in ('best', 'kills') then
    return query
      select s.user_id, (case p_metric when 'best' then taloric__co_num(p.j -> 'best') else taloric__co_num(p.j -> 'kills') end)::numeric, null::numeric
        from ff_game_saves s cross join lateral (select taloric__rk_json(s.v) as j) p
       where s.game = 'kitchendefense' and s.k = 'kitchenDefense_v1' and jsonb_typeof(p.j) = 'object'
         and (case p_metric when 'best' then taloric__co_num(p.j -> 'best') else taloric__co_num(p.j -> 'kills') end) is not null;

  elsif p_game = 'crownenvoy' and p_metric = 'stars' then
    return query
      select s.user_id, taloric__rk_mapsum(p.j), null::numeric
        from ff_game_saves s cross join lateral (select taloric__rk_json(s.v) as j) p
       where s.game = 'crownenvoy' and s.k = 'ce_stars' and jsonb_typeof(p.j) = 'object';

  elsif p_game = 'isleport' and p_metric = 'earned' then
    return query
      select s.user_id, taloric__co_num(p.j -> 'S' -> 'stats' -> 'earned')::numeric, null::numeric
        from ff_game_saves s cross join lateral (select taloric__rk_json(s.v) as j) p
       where s.game = 'isleport' and s.k = 'islandtrade.save.v2@acct' and jsonb_typeof(p.j) = 'object'
         and taloric__co_num(p.j -> 'S' -> 'stats' -> 'earned') is not null;
  end if;
  return;
end;
$$;
revoke all on function public.taloric__rank_vals(text, text, text) from public, anon, authenticated;

-- 항목 하나의 순위: 인원수 n, 나보다 높은 사람 수 above, 나와 같은 사람 수 ties(나 포함), 내 값 mine, 판 수 cnt
create or replace function public.taloric__rank_one(p_uid uuid, p_game text, p_metric text, p_mode text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare md text := nullif(p_mode, ''); mine numeric; mc numeric; n int; ab int; ti int;
begin
  if p_game = 'stickseum' and p_metric in ('kills_per_match', 'kd', 'damage_per_match', 'winrate') and md is null then
    md := taloric__rk_ss_mode(p_uid);
    if md is null then return jsonb_build_object('g', p_game, 'm', p_metric, 'n', 0); end if;
  end if;
  select v.val, v.cnt into mine, mc from taloric__rank_vals(p_game, p_metric, md) v where v.uid = p_uid and v.val is not null limit 1;
  select count(*)::int into n from taloric__rank_vals(p_game, p_metric, md) v where v.val is not null;
  if mine is null then return jsonb_build_object('g', p_game, 'm', p_metric, 'o', md, 'n', n, 'mine', null); end if;
  select count(*) filter (where v.val > mine)::int, count(*) filter (where v.val = mine)::int into ab, ti
    from taloric__rank_vals(p_game, p_metric, md) v where v.val is not null;
  return jsonb_build_object('g', p_game, 'm', p_metric, 'o', md, 'n', n, 'above', ab, 'ties', ti, 'mine', round(mine, 4), 'cnt', mc);
end;
$$;
revoke all on function public.taloric__rank_one(uuid, text, text, text) from public, anon, authenticated;

-- 화면이 부르는 함수: p = [{"g":"stickseum","m":"kills_per_match","o":"team"}, ...] (최대 14개)
create or replace function public.taloric_rank_many(p jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid(); tg uuid; items jsonb := '[]'::jsonb; e jsonb; g text; m text; o text; i int := 0;
begin
  if uid is null then return jsonb_build_object('v', 1, 'login', false); end if;
  tg := taloric__coach_target();
  if tg is null then return jsonb_build_object('v', 1, 'login', true, 'linked', false); end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then
    return jsonb_build_object('v', 1, 'login', true, 'linked', true, 'off', true);
  end if;
  if jsonb_typeof(p) <> 'array' then return jsonb_build_object('v', 1, 'login', true, 'linked', true, 'items', items); end if;
  for e in select x from jsonb_array_elements(p) x loop
    i := i + 1; exit when i > 14;
    if jsonb_typeof(e) <> 'object' then continue; end if;
    g := e ->> 'g'; m := e ->> 'm'; o := e ->> 'o';
    if g is null or m is null then continue; end if;
    if o is not null and o !~ '^[A-Za-z0-9_-]{1,24}$' then o := null; end if;
    items := items || jsonb_build_array(taloric__rank_one(tg, g, m, o));
  end loop;
  return jsonb_build_object('v', 1, 'login', true, 'linked', true, 'items', items);
end;
$$;
revoke all on function public.taloric_rank_many(jsonb) from public, anon;
grant execute on function public.taloric_rank_many(jsonb) to authenticated;
