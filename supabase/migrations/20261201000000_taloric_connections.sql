-- Taloric 「연결」: Cloudflare, Supabase 같은 서비스에 사용자가 붙여넣은 토큰을 암호문으로 두는 표와, 확인 카드의 계획·한 일 기록 표. 여러 번 실행해도 안전하다. DELETE 문은 없다.
-- 설계: /taloric-connectors/design.md (0.2 저장, 0.3 확인 카드).
--  · 모든 표는 서버(Worker, 서비스 키)만 읽고 쓴다. 로그인한 사람(anon, authenticated)에게는 아무 권한도 주지 않는다(RLS 켜고 정책 없음).
--  · 토큰은 Worker 가 AES-GCM 으로 암호화해서 넣는다. 이 표에서는 암호문(tok_enc)만 보인다. 화면, 로그, AI 입력에는 절대 가지 않는다.
--  · AI 서비스 키(Claude 등)는 브라우저에만 있고 이 표에 오지 않는다. FF777 은 사용자 로그인 토큰을 그대로 쓰니 이 표가 필요 없다.

-- 1) 연결: 한 사람, 한 서비스에 하나. rev 는 토큰을 바꿀 때마다 올라가서 동시에 바꾸면 한쪽만 이기게 한다.
create table if not exists public.taloric_connections (
  user_id   uuid not null references auth.users (id) on delete cascade,
  service   text not null check (service ~ '^[a-z][a-z0-9_]{1,19}$'),
  tok_enc   text not null,
  label     text not null default '',
  meta      jsonb not null default '{}'::jsonb,
  rev       integer not null default 0,
  linked_at timestamptz not null default now(),
  primary key (user_id, service)
);

-- 2) 확인 카드의 계획: 카드가 보여 준 내용과 실행하는 내용이 같도록 서버가 들고 있다가, 사용자가 누르면 이 내용 그대로만 실행한다. 30분 뒤 쓸 수 없다.
create table if not exists public.taloric_plans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  service    text not null check (service ~ '^[a-z][a-z0-9_]{1,19}$'),
  kind       text not null check (kind ~ '^[a-z][a-z0-9_.]{1,39}$'),
  hash       text not null default '',
  payload    jsonb not null,
  status     text not null default 'new' check (status in ('new', 'running', 'done', 'failed')),
  result     jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes')
);
create index if not exists taloric_plans_user on public.taloric_plans (user_id, created_at desc);

-- 3) 한 일의 기록(하루 한도 세기). 서비스, 일의 종류, 대상 이름만 있고 내용(SQL 글, 코드)은 없다.
create table if not exists public.taloric_conn_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  service    text not null check (service ~ '^[a-z][a-z0-9_]{1,19}$'),
  kind       text not null check (kind ~ '^[a-z][a-z0-9_.]{1,39}$'),
  ref        text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists taloric_conn_log_user on public.taloric_conn_log (user_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['taloric_connections', 'taloric_plans', 'taloric_conn_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
