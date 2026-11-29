-- Taloric 답변 평가(👍/👎): 사용자별 한 답에 한 표. 관리자 대시보드용 숫자 함수도 같이 넓힌다(0006 을 대체, 여러 번 실행해도 안전, 지우는 문장 없음).
-- 쓰기는 taloric-knowledge Worker(서비스 키)만 한다: 본문을 다시 거르고(질문 글 300자, 연락처·긴 숫자·비밀 값이 있으면 질문은 저장하지 않음) 하루 200표까지만 받는다.
-- 로그인한 사용자는 자기 평가를 읽고 지울 수만 있다(own-rows RLS). 대화 전체나 답 내용은 이 표에 없다: 질문 한 줄, 읽은 자료 번호와 점수, 평가, 이유만.
-- 공유 스위치(kb_feedback_settings.share)는 기본 켜짐이고 사용자가 끄면 Worker 가 받지 않는다. 계정을 지우면 평가도 같이 지워진다.

create table if not exists public.kb_feedback_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  share      boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.kb_feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  answer_id  text not null check (answer_id ~ '^[A-Za-z0-9_-]{4,40}$'),   -- 브라우저가 답마다 붙인 번호(대화 안에서만 의미가 있다)
  vote       smallint not null check (vote in (1, -1)),
  reason     text check (reason in ('wrong', 'source', 'long', 'declined', 'other')),   -- 👎 일 때만 고른다(고르지 않아도 된다)
  question   text check (question is null or char_length(question) <= 300),
  state      text check (state in ('ok', 'none', 'declined', 'failed')),   -- 자료를 읽고 답했는지(ok), 자료 없이(none, failed), AI가 모른다고 했는지(declined)
  top_score  real check (top_score between 0 and 1),
  min_score  real check (min_score between 0 and 1),
  cited      jsonb not null default '[]'::jsonb check (jsonb_typeof(cited) = 'array' and jsonb_array_length(cited) <= 5),   -- [{"id":"wiki/…","score":0.83}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kb_feedback_reason_down check (reason is null or vote = -1),
  unique (user_id, answer_id)
);
create index if not exists kb_feedback_created_idx on public.kb_feedback (created_at desc);
create index if not exists kb_feedback_user_idx on public.kb_feedback (user_id, created_at desc);

alter table public.kb_feedback_settings enable row level security;
alter table public.kb_feedback enable row level security;
revoke all on public.kb_feedback_settings, public.kb_feedback from public, anon, authenticated;
grant all on public.kb_feedback_settings, public.kb_feedback to service_role;
grant select on public.kb_feedback_settings to authenticated;
grant select, delete on public.kb_feedback to authenticated;   -- 만들기·고치기는 Worker 를 거친다
drop policy if exists kb_feedback_own_select on public.kb_feedback;
drop policy if exists kb_feedback_own_delete on public.kb_feedback;
drop policy if exists kb_feedback_settings_own_select on public.kb_feedback_settings;
create policy kb_feedback_own_select on public.kb_feedback for select to authenticated using (user_id = (select auth.uid()));
create policy kb_feedback_own_delete on public.kb_feedback for delete to authenticated using (user_id = (select auth.uid()));
create policy kb_feedback_settings_own_select on public.kb_feedback_settings for select to authenticated using (user_id = (select auth.uid()));

-- 관리자용 숫자(질문 글과 사용자 번호는 돌려주지 않는다): 전체·최근 7일, 이유별, 자료 상태별, 👎 이 많은 자료 5개
create or replace function public.kb_feedback_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'users', (select count(distinct user_id) from kb_feedback),
    'total', count(*),
    'up', count(*) filter (where vote = 1),
    'down', count(*) filter (where vote = -1),
    'week_up', count(*) filter (where vote = 1 and updated_at >= now() - interval '7 days'),
    'week_down', count(*) filter (where vote = -1 and updated_at >= now() - interval '7 days'),
    'share_off', (select count(*) from kb_feedback_settings where not share),
    'reasons', coalesce((select jsonb_object_agg(reason, n) from (select reason, count(*) as n from kb_feedback where reason is not null group by reason) x), '{}'::jsonb),
    'states', coalesce((select jsonb_object_agg(state, jsonb_build_object('up', up, 'down', down))
                          from (select state, count(*) filter (where vote = 1) as up, count(*) filter (where vote = -1) as down from kb_feedback where state is not null group by state) x), '{}'::jsonb),
    'weak', coalesce((select jsonb_agg(jsonb_build_object('id', doc, 'down', down, 'up', up) order by down desc, doc)
                        from (select c->>'id' as doc, count(*) filter (where f.vote = -1) as down, count(*) filter (where f.vote = 1) as up
                                from kb_feedback f cross join lateral jsonb_array_elements(f.cited) c
                               where c->>'id' is not null
                               group by 1 having count(*) filter (where f.vote = -1) > 0
                               order by 2 desc, 1 limit 5) w), '[]'::jsonb)
  ) from kb_feedback;
$$;
revoke execute on function public.kb_feedback_stats() from public, anon, authenticated;
grant execute on function public.kb_feedback_stats() to service_role;

-- 관리자 대시보드 숫자 함수: 0006 에 답변 평가와 기억 정리(0008)를 더한 것. 이 파일이 kb_admin_stats 의 가장 새 정의다(나중에 숫자를 더 넣을 때는 이 정의에서 시작한다). 표가 없는 DB 에서도 오류 없이 돈다(to_regclass).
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
    -- 기억 자동 정리(0008)가 있으면 횟수와 보관 중인 원본 수도(숫자만)
    if to_regclass('public.kb_mem_compactions') is not null and to_regclass('public.kb_memories_archive') is not null then
      r := jsonb_set(r, '{memory}', (r->'memory') || jsonb_build_object(
        'compactions', (select count(*) from kb_mem_compactions),
        'compactions_7d', (select count(*) from kb_mem_compactions where created_at >= now() - interval '7 days'),
        'undone', (select count(*) from kb_mem_compactions where undone_at is not null),
        'archived', (select count(*) from kb_memories_archive),
        'compact_micro', (select coalesce(sum(est_micro), 0) from kb_mem_compactions)));
    end if;
  end if;
  if to_regclass('public.kb_feedback') is not null then
    r := r || jsonb_build_object('feedback', public.kb_feedback_stats());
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
