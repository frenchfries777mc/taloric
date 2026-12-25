-- Taloric: SeumArena 캐릭터 숙련 점수 순위 읽기. 「세움아레나에서 마스터리가 제일 높은 사람」 같은 질문에 답한다.
-- 숙련 점수는 seumarena_saves.data->'cos'->'mp'(영웅 id → 점수)에만 있고, 그 표는 본인 줄만 읽을 수 있다(행 단위 보안).
-- 그래서 점수와 이름만 뽑아 주는 함수 하나를 둔다: 로그인한 사용자만 부를 수 있고(anon 불가), 저장 파일 전체가 아니라 영웅 id·점수·이름만 돌려준다.
-- 영웅 id 는 [a-z0-9_] 30자, 점수는 숫자 9자리 이하만 받는다. 위 50명까지. 읽기만 하며 데이터를 바꾸거나 지우는 문장은 없다. 여러 번 실행해도 안전하다.
-- 돌려주는 값: [{ uid, name, best(가장 높은 영웅 점수), total(영웅 점수 합), mp:{영웅 id: 점수} }] best 큰 순.

create or replace function public.taloric_seumarena_mastery()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with kv as (
    select s.user_id, e.key as hero, case when jsonb_typeof(e.value) = 'number' and (e.value #>> '{}') ~ '^[0-9]{1,9}$' then (e.value #>> '{}')::bigint end as mp
    from public.seumarena_saves s,
         lateral jsonb_each(case when jsonb_typeof(s.data #> '{cos,mp}') = 'object' then s.data #> '{cos,mp}' else '{}'::jsonb end) e
    where auth.uid() is not null
      and e.key ~ '^[a-z0-9_]{1,30}$'
  ),
  per as (
    select user_id, sum(mp) as total, max(mp) as best from kv where mp > 0 group by user_id
  ),
  top50 as (
    select p.user_id, p.total, p.best, coalesce(nullif(pr.display_name, ''), pr.username) as name
    from per p left join public.profiles pr on pr.id = p.user_id
    order by p.best desc, p.total desc
    limit 50
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'uid', t.user_id, 'name', t.name, 'best', t.best, 'total', t.total,
      'mp', (select jsonb_object_agg(kv.hero, kv.mp) from kv where kv.user_id = t.user_id and kv.mp > 0)
    ) order by t.best desc, t.total desc
  ), '[]'::jsonb)
  from top50 t;
$$;

revoke all on function public.taloric_seumarena_mastery() from public, anon;
grant execute on function public.taloric_seumarena_mastery() to authenticated;
