-- Taloric 「GitHub」: 내 GitHub 저장소를 고쳐서 PR 열기, 확인 후 합치기, 저장소 만들기. 여러 번 실행해도 안전하다. DELETE 문은 없다.
-- 설계: /taloric-github/design.md (연결·권한 1, PR 흐름 3, 합치기·저장소 만들기 4, 안전 6).
--  · 모든 표는 서버(Worker, 서비스 키)만 읽고 쓴다. 로그인한 사람(anon, authenticated)에게는 아무 권한도 주지 않는다(RLS 켜고 정책 없음).
--  · 토큰은 Worker 가 AES-GCM 으로 암호화해서 넣는다. 이 표에서는 암호문(tok_enc)만 보인다. 화면, 로그, AI 입력에는 절대 가지 않는다.
--  · 파일 내용은 저장하지 않는다. 다만 「PR 열기 전 확인 카드」용 계획(taloric_github_plans)에는 바꿀 파일의 새 내용이 30분만 들어 있고, 만료되면 못 쓴다.

-- 1) GitHub 앱 설정(한 줄). 사장님(관리자)이 「GitHub 앱 만들기」를 한 번 누르면 Worker 가 채운다. 비밀 값(client_secret)은 암호문으로만 둔다.
create table if not exists public.taloric_github_app (
  id               integer primary key default 1 check (id = 1),
  app_id           bigint,
  slug             text not null,
  client_id        text not null,
  client_secret_enc text not null,
  created_at       timestamptz not null default now(),
  created_by       uuid references auth.users (id) on delete set null
);

-- 2) 연결: Taloric 계정 하나에 GitHub 계정 하나. rev 는 갱신 토큰이 쓸 때마다 바뀌어서(동시 요청 경합) 한 번에 하나만 이기게 하는 번호.
create table if not exists public.taloric_github_links (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  gh_id           bigint not null,
  gh_login        text not null,
  installation_id bigint not null,
  account_login   text not null,
  account_type    text not null default 'User',
  tok_enc         text not null,
  rev             integer not null default 0,
  linked_at       timestamptz not null default now()
);
create index if not exists taloric_github_links_gh on public.taloric_github_links (gh_id);

-- 3) 연결 도중(GitHub 승인은 끝났고, 브라우저가 자기 것임을 증명하기 전). 10분 뒤 쓸 수 없다.
create table if not exists public.taloric_github_pending (
  ticket          text primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  st_hash         text not null,
  gh_id           bigint not null,
  gh_login        text not null,
  installation_id bigint not null,
  account_login   text not null,
  account_type    text not null default 'User',
  tok_enc         text not null,
  expires_at      timestamptz not null
);
create index if not exists taloric_github_pending_exp on public.taloric_github_pending (expires_at);

-- 4) 확인 카드의 계획: 카드가 보여 준 내용과 실행하는 내용이 같도록 서버가 들고 있다가, 사용자가 누르면 이 내용 그대로만 실행한다.
create table if not exists public.taloric_github_plans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('pr', 'repo')),
  repo       text not null,
  payload    jsonb not null,
  status     text not null default 'new' check (status in ('new', 'running', 'done', 'failed')),
  result     jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes')
);
create index if not exists taloric_github_plans_user on public.taloric_github_plans (user_id, created_at desc);

-- 5) 한 일의 기록(하루 한도 세기와 설정의 「한 일」 줄). 저장소 이름과 번호만, 파일 내용은 없다.
create table if not exists public.taloric_github_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z_]{2,20}$'),
  repo       text not null default '',
  ref        text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists taloric_github_log_user on public.taloric_github_log (user_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['taloric_github_app', 'taloric_github_links', 'taloric_github_pending', 'taloric_github_plans', 'taloric_github_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
