-- Taloric 관리자 표: 여기에 번호가 있는 사용자만 설정의 "관리자" 탭이 열린다(Worker 의 /admin/* 가 이 표를 읽는다).
-- Worker 변수 ADMIN_USER_IDS 도 계속 된다(둘 중 하나에 있으면 관리자). 여러 번 실행해도 안전하다(지우는 문장 없음).
--
-- 보안: 행 단위 보안(RLS)을 켜고 정책을 만들지 않았고 권한도 모두 걷었다. 그래서 사이트(anon, 로그인한 사용자)는 읽지도 쓰지도 못하고,
-- 서비스 키를 쓰는 Worker 와 이 SQL 편집기만 다룬다. 닉네임은 번호를 찾는 데만 한 번 쓴다. 요청 때마다 닉네임으로 확인하지 않는다(닉네임은 흉내 낼 수 있다).

create table if not exists public.taloric_admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.taloric_admins enable row level security;
revoke all on public.taloric_admins from anon, authenticated;

-- 닉네임(profiles.display_name 또는 username)이 Frenchfries777 인 사람을 한 번 찾아 번호로 넣는다.
-- 딱 한 명이 아니면 아무것도 넣지 않고 오류를 낸다(추측하지 않는다). 다른 사람을 넣으려면 아래 'Frenchfries777' 만 바꾼다.
do $$
declare
  nick constant text := 'Frenchfries777';
  n integer;
  uid uuid;
begin
  select count(*), min(id::text)::uuid into n, uid
  from public.profiles
  where lower(display_name) = lower(nick) or lower(username) = lower(nick);
  if n <> 1 then
    raise exception '닉네임 % 에 맞는 사용자가 % 명이에요(딱 1명이어야 해요). 아무것도 넣지 않았어요.', nick, n;
  end if;
  insert into public.taloric_admins (user_id) values (uid) on conflict (user_id) do nothing;
end $$;

select a.user_id, p.username, p.display_name from public.taloric_admins a left join public.profiles p on p.id = a.user_id;
