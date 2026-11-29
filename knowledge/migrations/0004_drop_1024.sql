-- 0004: 쓰지 않는 bge-m3 1024 벡터를 비워 DB 공간을 돌려받는다(열 자체는 남겨 두어 롤백 코드가 깨지지 않게 함).
-- 검색은 embedding256(gemma) 만 쓴다. 이 파일을 실행한 뒤에는 Worker 의 ENGINE=bge 로 되돌릴 수 없다.
-- 1단계: 아래 세 줄을 한 번에 실행
drop index if exists public.kb_chunks_embedding_idx;
update public.kb_chunks set embedding = null where embedding is not null;
select pg_size_pretty(pg_database_size(current_database())) as db_size_before_vacuum;
-- 2단계: 아래 한 줄만 따로 실행(디스크에서 실제로 줄어든다)
-- vacuum full public.kb_chunks;
