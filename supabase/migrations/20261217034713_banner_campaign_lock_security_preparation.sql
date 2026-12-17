-- Banner-only hardening: lock functions and campaign/recipient storage are server-role only.
alter table public.banner_campaigns
  add column if not exists preparation_error text;

revoke all on table public.banner_campaigns from public, anon, authenticated;
revoke all on table public.banner_campaign_recipients from public, anon, authenticated;
grant all privileges on table public.banner_campaigns to service_role;
grant all privileges on table public.banner_campaign_recipients to service_role;

revoke all on function public.try_lock_banner_campaign(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_banner_campaign_lock(uuid, uuid) from public, anon, authenticated;
grant execute on function public.try_lock_banner_campaign(uuid, uuid) to service_role;
grant execute on function public.release_banner_campaign_lock(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
