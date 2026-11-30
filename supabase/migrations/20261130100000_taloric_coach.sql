-- Taloric 「내 기록 코치」: Taloric 계정을 Frenchfries777 계정에 한 번 연동해 두면, 내 활동을 켠 사람이 "실버까지 몇 판 남았어?" 같은 질문을 할 때
-- 본인 Stickseum 기록(랭크전, 판별 통계, 계정 저장)을 숫자로 돌려준다. 여러 번 실행해도 안전하다.
-- 먼저 08_sql_activity.sql(taloric_activity_optin)과 판 복기 SQL(ff_game_saves 읽기)이 적용되어 있어야 한다.
-- 설계: /taloric-coach/design.md 2-1(연동), 6(개인정보).
--  · 연결표는 서버(Worker, 서비스 키)만 쓴다. 로그인한 사람은 이 표를 직접 읽지도 쓰지도 못하고 아래 함수로만 본다.
--  · 함수는 auth.uid()만 쓴다(화면이나 요청이 알려 주는 번호는 받지 않는다). 읽는 기록은 그 사람 것 또는 연결된 Frenchfries777 계정 것뿐이다.
--  · 돌려주는 값은 숫자와 정해진 글자(캐릭터·모드 번호)이고, 계정 저장은 압축된 글자 그대로 돌려줘서 브라우저가 푼다. 닉네임은 연동 줄에만 쓴다.

create table if not exists public.taloric_coach_links (
  taloric_uid uuid primary key references auth.users (id) on delete cascade,
  ff_uid      uuid not null references auth.users (id) on delete cascade,
  linked_at   timestamptz not null default now(),
  constraint taloric_coach_links_diff check (taloric_uid <> ff_uid)
);
create index if not exists taloric_coach_links_ff on public.taloric_coach_links (ff_uid);
alter table public.taloric_coach_links enable row level security;
revoke all on public.taloric_coach_links from public, anon, authenticated;
grant all on public.taloric_coach_links to service_role;

-- 누구의 기록을 읽는가: 사이트 프로필이 있는 계정이면 자기 자신, 아니면 연결된 계정. 없으면 null.
create or replace function public.taloric__coach_target()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.id from profiles p where p.id = auth.uid()),
    (select l.ff_uid from taloric_coach_links l where l.taloric_uid = auth.uid())
  );
$$;
revoke all on function public.taloric__coach_target() from public, anon, authenticated;

-- 연동 상태(내 활동 스위치와 무관). 닉네임은 연동 줄에 보이는 용도로만 쓴다.
create or replace function public.taloric_coach_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid(); tg uuid; nick text; slf boolean;
begin
  if uid is null then return jsonb_build_object('v', 1, 'login', false); end if;
  tg := taloric__coach_target();
  if tg is null then return jsonb_build_object('v', 1, 'login', true, 'linked', false); end if;
  slf := (tg = uid);
  select left(coalesce(p.display_name, ''), 15) into nick from profiles p where p.id = tg;
  return jsonb_build_object('v', 1, 'login', true, 'linked', true, 'self', slf, 'nick', coalesce(nick, ''));
end;
$$;
revoke all on function public.taloric_coach_status() from public, anon;
grant execute on function public.taloric_coach_status() to authenticated;

create or replace function public.taloric__co_num(x jsonb)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when jsonb_typeof(x) = 'number' then least(greatest((x #>> '{}')::numeric, 0), 100000000) end;
$$;
revoke all on function public.taloric__co_num(jsonb) from public, anon, authenticated;

-- 코치 계산에 쓰는 본인 기록. 내 활동이 꺼져 있으면 아무것도 돌려주지 않는다.
create or replace function public.taloric_coach_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid(); tg uuid; season text; rk jsonb; raw text; j jsonb; rows_ jsonb := '[]'::jsonb; rec jsonb := '[]'::jsonb; sv jsonb; modes_ jsonb;
begin
  if uid is null then return jsonb_build_object('v', 1, 'login', false); end if;
  tg := taloric__coach_target();
  if tg is null then return jsonb_build_object('v', 1, 'login', true, 'linked', false); end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then
    return jsonb_build_object('v', 1, 'login', true, 'linked', true, 'off', true);
  end if;

  season := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
  select jsonb_build_object('season', r.season, 'rating', r.rating, 'wins', r.wins, 'losses', r.losses) into rk
    from ranked_ratings r where r.user_id = tg and r.season = season;

  select s.v into raw from ff_game_saves s where s.user_id = tg and s.game = 'stickseum' and s.k = 'stickseumMatchStats_v2';
  if raw is not null and length(raw) <= 400000 then
    begin j := raw::jsonb; exception when others then j := null; end;
    if j is not null and jsonb_typeof(j) = 'object' then
      modes_ := case when jsonb_typeof(j -> 'modes') = 'object' then j -> 'modes' else '{}'::jsonb end;
      select coalesce(jsonb_agg(jsonb_build_object('mode', md.key, 'w', ch.key,
               'm', taloric__co_num(ch.value -> 'me' -> 'm'), 'wn', taloric__co_num(ch.value -> 'me' -> 'w'),
               'k', taloric__co_num(ch.value -> 'me' -> 'k'), 'd', taloric__co_num(ch.value -> 'me' -> 'd'),
               'a', taloric__co_num(ch.value -> 'me' -> 'a'), 'dm', taloric__co_num(ch.value -> 'me' -> 'dm'))), '[]'::jsonb) into rows_
        from jsonb_each(modes_) md,
             jsonb_each(case when jsonb_typeof(md.value -> 'chars') = 'object' then md.value -> 'chars' else '{}'::jsonb end) ch
       where md.key ~ '^[A-Za-z0-9_-]{1,24}$' and ch.key ~ '^[A-Za-z0-9_-]{1,24}$'
         and jsonb_typeof(ch.value -> 'me') = 'object' and coalesce(taloric__co_num(ch.value -> 'me' -> 'm'), 0) > 0;
      if jsonb_typeof(j -> 'recent') = 'array' then
        select coalesce(jsonb_agg(jsonb_build_object('mode', t.mode, 'w', t.w, 'win', t.win, 'k', t.k, 'd', t.d, 'a', t.a, 'dm', t.dm, 'ts', t.ts) order by t.ord), '[]'::jsonb) into rec
          from (
            select e.ordinality as ord, x.value as r,
                   case when (e.value ->> 'mode') ~ '^[A-Za-z0-9_-]{1,24}$' then e.value ->> 'mode' end as mode,
                   case when (x.value ->> 'w') ~ '^[A-Za-z0-9_-]{1,24}$' then x.value ->> 'w' end as w,
                   coalesce(taloric__co_num(x.value -> 'win'), 0) as win, coalesce(taloric__co_num(x.value -> 'k'), 0) as k,
                   coalesce(taloric__co_num(x.value -> 'd'), 0) as d, coalesce(taloric__co_num(x.value -> 'a'), 0) as a,
                   coalesce(taloric__co_num(x.value -> 'dm'), 0) as dm,
                   case when jsonb_typeof(e.value -> 'ts') = 'number' then (e.value ->> 'ts')::numeric end as ts
              from jsonb_array_elements(j -> 'recent') with ordinality e,
                   lateral (select y.value from jsonb_array_elements(case when jsonb_typeof(e.value -> 'rows') = 'array' then e.value -> 'rows' else '[]'::jsonb end) y
                             where jsonb_typeof(y.value) = 'object' and jsonb_typeof(y.value -> 'id') = 'string' and (y.value ->> 'id') = left(coalesce(e.value ->> 'me', ''), 40) limit 1) x
             where jsonb_typeof(e.value) = 'object' and e.ordinality <= 20
          ) t
         where t.mode is not null and t.w is not null;
      end if;
    end if;
  end if;

  -- 계정 저장(마스터리, 퀘스트, 시즌)은 gzip+base64 한 덩어리라 그대로 돌려주고 브라우저가 푼다.
  select u.raw_user_meta_data -> 'stickseumSave' into sv from auth.users u where u.id = tg;
  if sv is null or jsonb_typeof(sv) <> 'object' or length(sv::text) > 12000 then sv := null;
  else sv := jsonb_build_object('z', case when jsonb_typeof(sv -> 'z') = 'number' then (sv ->> 'z')::int end, 'd', case when jsonb_typeof(sv -> 'd') = 'string' then sv ->> 'd' end); end if;

  return jsonb_build_object('v', 1, 'login', true, 'linked', true, 'ranked', rk, 'stats', jsonb_build_object('rows', rows_, 'recent', rec), 'save', sv);
end;
$$;
revoke all on function public.taloric_coach_data() from public, anon;
grant execute on function public.taloric_coach_data() to authenticated;
