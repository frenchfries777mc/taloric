-- 알림 종류별 끄기(설정 「알림」). 끈 묶음(watch, sched, follow, site)의 알림은 잠금화면 알림과 화면 안 「띵!」에서 빠진다. 알림함에는 그대로 쌓인다.
alter table public.taloric_settings add column if not exists notify_off text[] not null default '{}';

create or replace function public.taloric_set_notify_off(p_off text[])
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v text[];
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct g order by g), '{}') into v from unnest(coalesce(p_off, '{}')) as g where g in ('watch', 'sched', 'follow', 'site');
  insert into public.taloric_settings (user_id, notify_off, updated_at) values (auth.uid(), v, now())
  on conflict (user_id) do update set notify_off = excluded.notify_off, updated_at = now();
end $$;

revoke all on function public.taloric_set_notify_off(text[]) from public, anon;
grant execute on function public.taloric_set_notify_off(text[]) to authenticated;
