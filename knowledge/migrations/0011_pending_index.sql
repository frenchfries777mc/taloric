-- 관리자 대시보드가 "불러오지 못했어요"로 실패하던 원인 고치기.
-- kb_admin_stats() 가 "벡터가 아직 없는 조각"을 세려고 kb_chunks 전체(17만 줄)를 훑어서 약 29초가 걸렸고, 서버(PostgREST)는 8초에서 끊었다.
-- 벡터가 없는 조각만 담는 작은 색인을 두면 이 숫자가 거의 바로 나온다. 벡터가 다 채워지면 색인은 비어 있어서 크기도 거의 없다.
-- 여러 번 실행해도 안전하다. 지우는 문장 없음. (운영 DB 에는 CONCURRENTLY 로 이미 적용했다. 새 DB 에서는 아래 한 줄이면 된다.)
create index if not exists kb_chunks_pending256_idx on public.kb_chunks (doc_id) where embedding256 is null;
