-- 관리자 통계의 사용자 수를 auth.users 전체가 아니라 탈로릭을 실제로 쓴 사람 수로 센다.
-- taloric_*·kb_* 표 중 user_id 가 있는 표(taloric_admins 제외)에 한 번이라도 남은 사용자를 센다.
create or replace function public.taloric_used_user_count()
returns bigint language plpgsql stable security definer set search_path to 'public' as $$
declare q text; n bigint;
begin
  select string_agg(format('select user_id from public.%I', table_name), ' union ')
    into q
    from information_schema.columns
   where table_schema = 'public' and column_name = 'user_id'
     and (table_name like 'taloric\_%' or table_name like 'kb\_%')
     and table_name <> 'taloric_admins';
  if q is null then return 0; end if;
  execute format('select count(distinct u.user_id) from (%s) u join auth.users a on a.id = u.user_id', q) into n;
  return n;
end $$;
revoke all on function public.taloric_used_user_count() from public, anon, authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.kb_admin_stats'::regproc);
  d := replace(d, '''users'', (select count(*) from auth.users)', '''users'', public.taloric_used_user_count()');
  execute d;
end $$;
