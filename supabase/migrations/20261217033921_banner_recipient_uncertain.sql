alter table public.banner_campaign_recipients
  drop constraint if exists banner_campaign_recipients_status_check;

alter table public.banner_campaign_recipients
  add constraint banner_campaign_recipients_status_check
  check (status = any (array['queued'::text, 'processing'::text, 'sent'::text, 'failed'::text, 'unsubscribed'::text, 'uncertain'::text]));

notify pgrst, 'reload schema';
