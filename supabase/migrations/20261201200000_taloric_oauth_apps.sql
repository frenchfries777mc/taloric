-- Taloric 「로그인+허용」 연결: Notion, Dropbox, Discord 같은 서비스에 만든 Taloric 앱의 클라이언트 ID 와 시크릿(암호문)을 둔다. 여러 번 실행해도 안전하다. DELETE 문은 없다.
--  · 서비스마다 한 줄. 시크릿은 Worker 가 AES-GCM 으로 암호화해 넣는다(secret_enc). 관리자만 Worker 길(/connections/oauthapp)로 넣을 수 있다.
--  · 서버(Worker, 서비스 키)만 읽고 쓴다. 로그인한 사람(anon, authenticated)에게는 아무 권한도 주지 않는다(RLS 켜고 정책 없음).
create table if not exists public.taloric_oauth_apps (
  service    text primary key check (service ~ '^[a-z][a-z0-9_]{1,19}$'),
  client_id  text not null,
  secret_enc text not null,
  set_by     uuid references auth.users (id) on delete set null,
  set_at     timestamptz not null default now()
);
alter table public.taloric_oauth_apps enable row level security;
revoke all on public.taloric_oauth_apps from public, anon, authenticated;
grant all on public.taloric_oauth_apps to service_role;
