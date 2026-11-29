-- Taloric 대화 계정 저장: 로그인한 사람의 대화(일반, 프로젝트 안, AI 회의)를 계정에 저장해서 다른 기기에서도 이어 본다.
-- 로그인하지 않은 사람 것은 서버에 올리지 않는다(이 브라우저에만 있다). 여러 번 실행해도 안전하다(기존 데이터를 지우는 문장 없음).
-- 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다. 관리자 통계(kb_admin_stats)와 평가·활동 기록에는 대화 글을 넣지 않는다.
--
-- 저장하는 것: 대화 번호, 종류, 제목, 마지막 수정 시각, 그리고 메시지의 역할·글·시각·출처 목록·목표 번호만.
-- 저장하지 않는 것: 사진, 붙인 파일 이름과 내용, AI가 만든 파일 카드와 소리 카드, 답의 근거 조각, 👍/👎 표(이건 따로 평가 표에 있다), 기억·프로젝트 자료 글.
--
-- 보안: 행 단위 보안(RLS)으로 내 행만 읽고 지운다. 쓰기는 아래 함수 taloric_chat_put 하나로만 되고(표에 직접 쓰기 권한 없음) 한도를 거기서 지킨다.
-- 로그인하지 않은 사람(anon)에게는 아무 권한이 없다.
-- 한도(바꾸려면 아래 숫자와 js/chatsync.js 의 LIMITS 를 같이 고친다):
--   대화 100개(화면이 원래 100개까지만 보여 준다), 대화 하나 256KB(메시지 200개, 글 4,000자), 한 사람 합쳐서 5MB, 표 전체 60MB(무료 DB 용량 보호).
--   넘으면 가장 오래 고친 대화부터 지운다.

create table if not exists public.taloric_chats (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (id ~ '^[A-Za-z0-9_-]{6,64}$'),
  kind       text not null default 'chat' check (kind in ('chat', 'project', 'meeting')),
  project_id uuid,
  title      text not null default '' check (char_length(title) <= 120),
  updated_ms bigint not null check (updated_ms between 1 and 4102444800000),
  n_msgs     integer not null default 0,
  bytes      integer not null default 0,
  messages   jsonb not null default '[]'::jsonb check (jsonb_typeof(messages) = 'array'),
  synced_at  timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists taloric_chats_user_updated on public.taloric_chats (user_id, updated_ms desc);

-- 값 검사와 크기 계산(쓰기는 모두 이 안전장치를 지난다)
create or replace function public.taloric_chat_guard()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.id is distinct from old.id) then
    raise exception 'taloric_chat_immutable' using errcode = 'P0001';
  end if;
  if jsonb_typeof(new.messages) is distinct from 'array' then
    raise exception 'taloric_chat_shape' using errcode = 'P0001';
  end if;
  if jsonb_path_exists(new.messages, '$[*] ? (@.type() != "object")')
     or jsonb_path_exists(new.messages, '$[*] ? (!(exists(@.role) && (@.role == "user" || @.role == "bot")))')
     or jsonb_path_exists(new.messages, '$[*] ? (!(exists(@.text) && @.text.type() == "string"))') then
    raise exception 'taloric_chat_shape' using errcode = 'P0001';
  end if;
  new.n_msgs := jsonb_array_length(new.messages);
  if new.n_msgs > 200 then raise exception 'taloric_chat_msgs' using errcode = 'P0001'; end if;
  new.bytes := octet_length(new.messages::text) + octet_length(new.title);
  if new.bytes > 262144 then raise exception 'taloric_chat_size' using errcode = 'P0001'; end if;
  new.synced_at := now();
  if tg_op = 'INSERT' and pg_total_relation_size('public.taloric_chats') > 60 * 1024 * 1024
     and not exists (select 1 from public.taloric_chats c where c.user_id = new.user_id and c.id = new.id) then
    raise exception 'taloric_chat_space' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists taloric_chats_guard on public.taloric_chats;
create trigger taloric_chats_guard before insert or update on public.taloric_chats
  for each row execute function public.taloric_chat_guard();

alter table public.taloric_chats enable row level security;
revoke all on public.taloric_chats from public, anon, authenticated;
grant select, delete on public.taloric_chats to authenticated;

drop policy if exists taloric_chats_select on public.taloric_chats;
create policy taloric_chats_select on public.taloric_chats for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists taloric_chats_delete on public.taloric_chats;
create policy taloric_chats_delete on public.taloric_chats for delete to authenticated using (user_id = (select auth.uid()));

-- 대화 하나 올리기: 마지막 수정 시각이 더 새로운(같거나 새로운) 쪽이 이긴다. 서버 것이 더 새로우면 'stale', 한도 때문에 이 대화 자신이 지워졌으면 'pruned', 아니면 'ok'.
-- 올린 뒤에 대화가 100개나 5MB 를 넘으면 가장 오래 고친 것부터 지운다.
create or replace function public.taloric_chat_put(p_id text, p_kind text, p_project uuid, p_title text, p_updated bigint, p_messages jsonb)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_chat:' || uid::text, 0));
  insert into public.taloric_chats as c (user_id, id, kind, project_id, title, updated_ms, messages)
  values (uid, p_id, coalesce(p_kind, 'chat'), p_project, coalesce(p_title, ''), p_updated, coalesce(p_messages, '[]'::jsonb))
  on conflict (user_id, id) do update
    set kind = excluded.kind, project_id = excluded.project_id, title = excluded.title, updated_ms = excluded.updated_ms, messages = excluded.messages
    where c.updated_ms <= excluded.updated_ms;
  get diagnostics n = row_count;
  if n = 0 then return 'stale'; end if;

  delete from public.taloric_chats c using (
    select id,
           row_number() over (order by updated_ms desc, id) as rn,
           sum(bytes) over (order by updated_ms desc, id rows between unbounded preceding and current row) as run
    from public.taloric_chats where user_id = uid
  ) s
  where c.user_id = uid and c.id = s.id and (s.rn > 100 or s.run > 5 * 1024 * 1024);

  if not exists (select 1 from public.taloric_chats where user_id = uid and id = p_id) then return 'pruned'; end if;
  return 'ok';
end $$;

revoke execute on function public.taloric_chat_put(text, text, uuid, text, bigint, jsonb) from public, anon;
grant execute on function public.taloric_chat_put(text, text, uuid, text, bigint, jsonb) to authenticated;
