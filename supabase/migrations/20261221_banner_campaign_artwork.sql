-- The Banner-only schema extensions for reusable CSV inspection and email-safe artwork links.
alter table public.banner_audiences add column if not exists skipped_count integer not null default 0;
alter table public.banner_audiences add column if not exists detected_columns text[] not null default '{}';
alter table public.banner_campaigns add column if not exists sender_name text not null default 'Cordillera School of Digital Arts';
alter table public.banner_campaigns add column if not exists image_link_mode text not null default 'none';
alter table public.banner_campaigns add column if not exists whole_image_url text not null default '';
alter table public.banner_campaigns add column if not exists fallback_image_url text not null default '';
alter table public.banner_campaigns add column if not exists hotspots jsonb not null default '[]'::jsonb;
alter table public.banner_campaigns add column if not exists image_grid jsonb not null default '[]'::jsonb;

alter table public.banner_campaigns drop constraint if exists banner_campaigns_status_check;
alter table public.banner_campaigns add constraint banner_campaigns_status_check check (status = any (array['draft'::text, 'published'::text, 'sending'::text, 'completed'::text, 'paused'::text, 'failed'::text, 'abandoned'::text]));
alter table public.banner_campaign_recipients drop constraint if exists banner_campaign_recipients_status_check;
alter table public.banner_campaign_recipients add constraint banner_campaign_recipients_status_check check (status = any (array['queued'::text, 'processing'::text, 'sent'::text, 'failed'::text, 'unsubscribed'::text]));
notify pgrst, 'reload schema';

alter table public.banner_campaigns add column if not exists campaign_request_key text unique;
alter table public.banner_campaigns add column if not exists worker_lock_token uuid;
alter table public.banner_campaigns add column if not exists worker_lock_expires_at timestamptz;
alter table public.banner_campaign_recipients add column if not exists processing_started_at timestamptz;
alter table public.banner_campaigns drop constraint if exists banner_campaigns_status_check;
alter table public.banner_campaigns add constraint banner_campaigns_status_check check (status = any (array['draft'::text, 'preparing'::text, 'published'::text, 'sending'::text, 'completed'::text, 'paused'::text, 'failed'::text, 'abandoned'::text]));

create or replace function public.try_lock_banner_campaign(p_campaign_id uuid, p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.banner_campaigns
  set worker_lock_token = p_token, worker_lock_expires_at = now() + interval '90 seconds'
  where id = p_campaign_id and status = 'sending'
    and (worker_lock_expires_at is null or worker_lock_expires_at < now());
  return found;
end;
$$;
create or replace function public.release_banner_campaign_lock(p_campaign_id uuid, p_token uuid)
returns void language sql security definer set search_path = public as $$
  update public.banner_campaigns set worker_lock_token = null, worker_lock_expires_at = null
  where id = p_campaign_id and worker_lock_token = p_token;
$$;
revoke all on function public.try_lock_banner_campaign(uuid,uuid) from public, anon, authenticated;
revoke all on function public.release_banner_campaign_lock(uuid,uuid) from public, anon, authenticated;
grant execute on function public.try_lock_banner_campaign(uuid,uuid) to service_role;
grant execute on function public.release_banner_campaign_lock(uuid,uuid) to service_role;
notify pgrst, 'reload schema';
