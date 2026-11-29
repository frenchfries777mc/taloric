-- Taloric 평가 대시보드 + 서고 후보 (0009 답변 평가 위에 얹는다. 여러 번 실행해도 안전, 지우는 문장은 없다. kb_admin_stats 는 건드리지 않는다).
-- 1) 약한 주제: 👎 가 많은 자료 분류·주제와 가장 많은 이유
-- 2) 서고 후보: 👎 를 받았거나 "자료 없이 답함"(검색 점수가 기준 아래)인 질문을 같은 질문끼리 묶은 목록. 사장님이 승인해야만 넣을 목록(kb_gap_review)에 오른다. 자동으로 글을 넣지 않는다.
-- 새로 저장하는 것은 사장님의 결정(질문 한 줄·고른 글 제목·상태)뿐이다. 대화 전체나 답 내용, 사용자 번호는 어디에도 새로 저장하지 않고, 목록에는 사용자 번호를 돌려주지 않는다(몇 명이 물었는지 숫자만).
-- 읽기·쓰기는 서비스 키(taloric-knowledge Worker 의 /admin/feedback, 관리자 번호 확인 뒤)만 한다.

-- 같은 질문 묶기: 공백 정리, 소문자, 끝의 물음표·마침표 제거, 300자
create or replace function public.kb_gap_key(q text)
returns text
language sql
immutable
as $$
  select left(btrim(regexp_replace(regexp_replace(lower(btrim(coalesce(q, ''))), '\s+', ' ', 'g'), '[?？!！.。\s]+$', '')), 300);
$$;

create table if not exists public.kb_gap_review (
  key        text primary key check (char_length(key) between 1 and 300),
  question   text check (question is null or char_length(question) <= 300),   -- 어떤 질문 때문에 정했는지 기록용(평가 표에서 복사)
  status     text not null check (status in ('wikipedia', 'hub', 'dismissed', 'added')),   -- wikipedia: 위키백과 글을 넣기로 승인 / hub: 내 사이트에 글을 쓸 것 / dismissed: 필요 없음 / added: 서고에 넣음
  topic      text check (topic is null or char_length(topic) between 1 and 100),   -- wikipedia: 위키백과 글 제목, hub: 쓸 글 메모
  decided_at timestamptz not null default now(),
  added_at   timestamptz,
  constraint kb_gap_review_wiki_topic check (status <> 'wikipedia' or topic is not null)
);
create index if not exists kb_gap_review_status_idx on public.kb_gap_review (status, decided_at);
alter table public.kb_gap_review enable row level security;
revoke all on public.kb_gap_review from public, anon, authenticated;
grant all on public.kb_gap_review to service_role;

-- 결정 한 건 기록. status = wikipedia | hub | dismissed | reset(결정 취소). 이미 넣은(added) 줄은 건드리지 않는다.
create or replace function public.kb_gap_decide(p_key text, p_status text, p_topic text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k text := left(btrim(coalesce(p_key, '')), 300);
  t text := nullif(left(btrim(regexp_replace(coalesce(p_topic, ''), '[\x01-\x1f\x7f<>]+', ' ', 'g')), 100), '');
  cur text;
begin
  if k = '' then raise exception 'gap_bad_key'; end if;
  select status into cur from kb_gap_review where key = k;
  if cur = 'added' then return jsonb_build_object('status', 'added', 'changed', false); end if;
  if p_status = 'reset' then
    delete from kb_gap_review where key = k;
    return jsonb_build_object('status', null, 'changed', cur is not null);
  end if;
  if p_status not in ('wikipedia', 'hub', 'dismissed') then raise exception 'gap_bad_status'; end if;
  if p_status = 'wikipedia' and t is null then raise exception 'gap_need_topic'; end if;
  insert into kb_gap_review (key, question, status, topic, decided_at)
  values (k, (select left(question, 300) from kb_feedback where question is not null and kb_gap_key(question) = k order by updated_at desc limit 1), p_status, t, now())
  on conflict (key) do update set status = excluded.status, topic = excluded.topic, decided_at = now();
  return jsonb_build_object('status', p_status, 'changed', true);
end;
$$;
revoke execute on function public.kb_gap_decide(text, text, text) from public, anon, authenticated;
grant execute on function public.kb_gap_decide(text, text, text) to service_role;

-- 넣기 작업이 끝난 줄 표시(wikipedia 로 승인된 줄만)
create or replace function public.kb_gap_mark_added(p_keys text[])
returns integer
language sql
security definer
set search_path = public
as $$
  with u as (
    update kb_gap_review set status = 'added', added_at = now()
     where status = 'wikipedia' and key = any (coalesce(p_keys, '{}'::text[]))
    returning 1)
  select count(*)::int from u;
$$;
revoke execute on function public.kb_gap_mark_added(text[]) from public, anon, authenticated;
grant execute on function public.kb_gap_mark_added(text[]) to service_role;

-- 관리자 화면용 묶음: 이유별 개수, 약한 주제, 서고 후보.
-- 후보 기준: 질문이 있고 (자료 없이 답함) 이거나 (👎 이면서 이유가 "너무 김"이 아니고 검색 실패가 아님). 결정이 dismissed/added 인 질문은 뺀다.
create or replace function public.kb_feedback_insights(p_limit integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with per as (   -- 평가 한 줄이 읽은 자료의 분류·주제마다 한 번씩(같은 주제를 여러 번 인용해도 한 번)
    select distinct f.id, f.vote, f.reason,
           d.category || coalesce(' · ' || nullif(d.topic, ''), '') as topic
      from kb_feedback f
      join lateral jsonb_array_elements(f.cited) c on true
      join kb_docs d on d.id = c ->> 'id'
    union all
    select f.id, f.vote, f.reason, '자료 없음' from kb_feedback f where jsonb_array_length(f.cited) = 0
  ), tp as (
    select topic, count(*) filter (where vote = -1) as down, count(*) filter (where vote = 1) as up
      from per group by topic having count(*) filter (where vote = -1) > 0
  ), g as (
    select kb_gap_key(question) as key,
           (array_agg(question order by updated_at desc))[1] as question,
           count(*) as asks, count(distinct user_id) as users,
           count(*) filter (where vote = -1) as down,
           count(*) filter (where state = 'none') as nodata,
           max(top_score) as top_score, max(updated_at) as last_at,
           count(*) filter (where reason = 'wrong') as r_wrong, count(*) filter (where reason = 'source') as r_source,
           count(*) filter (where reason = 'declined') as r_declined, count(*) filter (where reason = 'other') as r_other
      from kb_feedback
     where question is not null and char_length(btrim(question)) >= 2 and kb_gap_key(question) <> ''
       and (state = 'none' or (vote = -1 and reason is distinct from 'long' and state is distinct from 'failed'))
     group by 1
  )
  select jsonb_build_object(
    'ready', true,
    'reasons', coalesce((select jsonb_object_agg(reason, n) from (select reason, count(*) as n from kb_feedback where vote = -1 and reason is not null group by reason) x), '{}'::jsonb),
    'topics', coalesce((select jsonb_agg(jsonb_build_object('topic', topic, 'down', down, 'up', up,
                          'top_reason', (select p.reason from per p where p.topic = tp8.topic and p.vote = -1 and p.reason is not null group by p.reason order by count(*) desc, p.reason limit 1)) order by down desc, up, topic)
                        from (select * from tp order by down desc, up, topic limit 8) tp8), '[]'::jsonb),
    'gaps', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'question', question, 'asks', asks, 'users', users, 'down', down, 'nodata', nodata,
                          'top_score', top_score, 'last_at', last_at, 'status', status, 'topic', topic,
                          'reasons', jsonb_build_object('wrong', r_wrong, 'source', r_source, 'declined', r_declined, 'other', r_other)) order by (status is null) desc, users desc, down desc, asks desc, last_at desc)
                        from (select g.*, r.status, r.topic from g left join kb_gap_review r on r.key = g.key
                               where r.status is null or r.status in ('wikipedia', 'hub')
                               order by (r.status is null) desc, g.users desc, g.down desc, g.asks desc, g.last_at desc
                               limit greatest(1, least(coalesce(p_limit, 30), 100))) gg), '[]'::jsonb),
    'decided', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) as n from kb_gap_review group by status) x), '{}'::jsonb)
  );
$$;
revoke execute on function public.kb_feedback_insights(integer) from public, anon, authenticated;
grant execute on function public.kb_feedback_insights(integer) to service_role;
