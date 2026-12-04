-- 주제로 좁힌 검색: kb_match256 과 같은 열을 돌려주되 분류(p_categories)로 좁힌다. 새 함수 하나만 더하고, 지우거나 바꾸는 것은 없다.
-- 좁힐 때 HNSW 가 "가까운 N개를 뽑은 뒤 분류를 거르는" 바람에 결과가 모자라지 않도록, 호출 안에서만(트랜잭션 로컬) 반복 탐색(iterative scan)을 켠다.
-- 함수 정의의 SET 절은 권한 때문에 막혀서(42501) 본문에서 set_config 로 켠다. 켜지지 않아도(예외 무시) 결과는 맞고 좁힌 결과가 적을 수만 있다.
-- Worker 는 SEARCH_SCOPE=on 일 때만 이 함수를 부르고, 함수가 없거나 오류면 kb_match256 으로 이어진다. 여러 번 실행해도 안전하다.
create or replace function public.kb_match256s(
  query_embedding extensions.halfvec(256),
  match_count int default 8,
  p_categories text[] default null
)
returns table (chunk_id bigint, doc_id text, idx int, heading text, text text, title text, url text, category text, lang text, score float, license text)
language plpgsql
set search_path = public, extensions
as $$
#variable_conflict use_column
begin
  begin
    perform (query_embedding <=> query_embedding);   -- vector 확장을 먼저 불러온다(그래야 hnsw.* 설정이 인식된다)
    perform set_config('hnsw.iterative_scan', 'strict_order', true);
  exception when others then null;
  end;
  return query
  select c.id, c.doc_id, c.idx, c.heading, c.text, d.title, d.url, d.category, d.lang,
         (1 - (c.embedding256 <=> query_embedding))::float, d.license
  from kb_chunks c
  join kb_docs d on d.id = c.doc_id
  where c.embedding256 is not null
    and d.visibility = 'public'
    and (p_categories is null or d.category = any (p_categories))
  order by c.embedding256 <=> query_embedding
  limit least(greatest(match_count, 1), 50);
end;
$$;

revoke execute on function public.kb_match256s(extensions.halfvec, int, text[]) from public, anon, authenticated;
grant execute on function public.kb_match256s(extensions.halfvec, int, text[]) to service_role;
