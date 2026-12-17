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
