-- 2026-12-25 사장님: 「6개 제한은 없애 줘」. 질문마다 붙이던 기억이 고정 3개 + 비슷한 것 3개(이 함수는 각각 10개로 잘랐다)라서,
-- 관련 있는 기억은 저장 상한(60개)까지 다 붙을 수 있게 자르는 수를 60 으로 올린다. 관련 정도(점수 기준)는 Worker 가 그대로 본다.
create or replace function public.kb_mem_recall(p_user uuid, query_embedding halfvec, p_match integer default 3, p_pinned integer default 3)
returns table(id uuid, text text, kind text, pinned boolean, user_edited boolean, score double precision)
language sql stable
set search_path to 'public', 'extensions'
as $function$
  select x.* from (
    (select m.id, m.text, m.kind, m.pinned, m.user_edited, 1::float as score
       from kb_memories m where m.user_id = p_user and m.pinned
       order by m.updated_at desc limit least(greatest(p_pinned, 0), 60))
    union all
    (select m.id, m.text, m.kind, m.pinned, m.user_edited, (1 - (m.embedding256 <=> query_embedding))::float
       from kb_memories m where m.user_id = p_user and m.embedding256 is not null
       order by m.embedding256 <=> query_embedding limit least(greatest(p_match, 0), 60))
  ) x
  where exists (select 1 from kb_memory_settings s where s.user_id = p_user and s.enabled);
$function$;
