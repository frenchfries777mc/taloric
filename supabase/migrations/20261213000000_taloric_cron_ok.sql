-- 크론 비밀값을 Vault 의 taloric_cron_secret 과 맞춰 본다. 함수 비밀값(TALORIC_CRON_SECRET)이 Vault 와 어긋나도 크론이 멈추지 않게 한다.
-- service_role 만 부를 수 있고, 값을 돌려주지 않고 맞는지만 알려 준다.
create or replace function public.taloric_cron_ok(p_candidate text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_candidate) >= 32 and exists (select 1 from vault.decrypted_secrets s where s.name = 'taloric_cron_secret' and s.decrypted_secret = p_candidate), false);
$$;
revoke all on function public.taloric_cron_ok(text) from public, anon, authenticated;
grant execute on function public.taloric_cron_ok(text) to service_role;
