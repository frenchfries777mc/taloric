-- Taloric 관리자 대시보드: 숫자만 모아 주는 읽기 전용 함수 하나. 표를 새로 만들거나 바꾸지 않는다(지우는 문장 없음, 여러 번 실행해도 안전).
-- 서비스 키(taloric-knowledge Worker)만 부를 수 있고, 부르기 전에 Worker 가 로그인 토큰으로 "관리자 계정인지" 확인한다.
-- 돌려주는 것은 개수와 크기뿐이다. 다른 사람의 기억 내용, 감시 주소, 알림 내용은 읽지 않는다.
-- 감시·기억 표가 아직 없는 DB 에서도 오류 없이 돌아가도록 to_regclass 로 먼저 있는지 본다.

create or replace function public.kb_admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  r jsonb;
  zero constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  r := jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'users', (select count(*) from auth.users),
    'docs', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'docs', docs, 'chunks', chunks, 'last_sync', last_sync) order by category)
      from (select category, count(*) as docs, coalesce(sum(chunk_count), 0) as chunks, max(synced_at) as last_sync from kb_docs group by category) d
    ), '[]'::jsonb),
    'pending', coalesce((
      select jsonb_object_agg(category, n)
      from (select d.category, count(*) as n from kb_chunks c join kb_docs d on d.id = c.doc_id where c.embedding256 is null group by d.category) p
    ), '{}'::jsonb),
    'runs', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'at', started_at, 'source', source, 'summary', summary) order by id desc)
      from (select * from kb_sync_runs where source is distinct from 'eval' order by id desc limit 8) x
    ), '[]'::jsonb),
    'eval', (select jsonb_build_object('at', started_at, 'summary', summary) from kb_sync_runs where source = 'eval' order by id desc limit 1)
  );
  if to_regclass('public.kb_memories') is not null and to_regclass('public.kb_memory_settings') is not null then
    r := r || jsonb_build_object('memory', jsonb_build_object(
      'users_on', (select count(*) from kb_memory_settings where enabled),
      'users_with_items', (select count(distinct user_id) from kb_memories),
      'items', (select count(*) from kb_memories),
      'auto_items', (select count(*) from kb_memories where source = 'auto')));
  end if;
  if to_regclass('public.taloric_watches') is not null then
    r := r || jsonb_build_object('watcher', jsonb_build_object(
      'users', (select count(distinct user_id) from taloric_watches),
      'watches', (select count(*) from taloric_watches),
      'active', (select count(*) from taloric_watches where status = 'active'),
      'paused', (select count(*) from taloric_watches where status = 'paused'),
      'unreadable', (select count(*) from taloric_watches where status = 'unreadable'),
      'notifications', (select count(*) from taloric_notifications),
      'unread', (select count(*) from taloric_notifications where read_at is null)));
  end if;
  if to_regclass('public.taloric_usage') is not null then
    r := r || jsonb_build_object('usage', jsonb_build_object(
      'today_calls', coalesce((select calls from taloric_usage where day = current_date and user_id = zero), 0),
      'today_micro', coalesce((select micro from taloric_usage where day = current_date and user_id = zero), 0),
      'month_calls', coalesce((select sum(calls) from taloric_usage where user_id = zero and day >= date_trunc('month', current_date)::date), 0),
      'month_micro', coalesce((select sum(micro) from taloric_usage where user_id = zero and day >= date_trunc('month', current_date)::date), 0)));
  end if;
  return r;
end;
$$;

revoke execute on function public.kb_admin_stats() from public, anon, authenticated;
grant execute on function public.kb_admin_stats() to service_role;
