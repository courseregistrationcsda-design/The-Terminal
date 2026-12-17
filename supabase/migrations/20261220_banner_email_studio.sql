-- Isolated data model for The Banner marketing studio. No registrar tables are referenced.
create table if not exists public.banner_audiences (
  id uuid primary key default gen_random_uuid(), name text not null, description text,
  contact_count integer not null default 0, created_at timestamptz not null default now()
);
create table if not exists public.banner_contacts (
  id uuid primary key default gen_random_uuid(), audience_id uuid not null references public.banner_audiences(id) on delete cascade,
  name text not null default 'Friend', email text not null, unsubscribed boolean not null default false,
  created_at timestamptz not null default now(), constraint banner_contacts_audience_email_key unique (audience_id,email)
);
create table if not exists public.banner_campaigns (
  id uuid primary key default gen_random_uuid(), title text not null, subject text not null, headline text not null,
  body_text text not null, cta_label text not null default 'Learn More', destination_url text not null, image_url text,
  sender_email text not null default 'courseregistration.csda@gmail.com', audience_ids uuid[] not null default '{}',
  daily_cap integer not null default 420, daily_percent integer not null default 70, daily_target integer not null default 0,
  total_recipients integer not null default 0, sent_count integer not null default 0,
  status text not null default 'draft' check (status in ('draft','sending','completed','paused')),
  last_batch_date text, created_at timestamptz not null default now(), completed_at timestamptz
);
create table if not exists public.banner_campaign_recipients (
  id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.banner_campaigns(id) on delete cascade,
  contact_id uuid references public.banner_contacts(id) on delete set null, name text not null default 'Friend', email text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed','unsubscribed')),
  sent_at timestamptz, error_message text, constraint banner_campaign_recipients_campaign_email_key unique (campaign_id,email)
);

grant all on table public.banner_audiences, public.banner_contacts, public.banner_campaigns, public.banner_campaign_recipients to anon, authenticated, service_role;
alter table public.banner_audiences enable row level security;
alter table public.banner_contacts enable row level security;
alter table public.banner_campaigns enable row level security;
alter table public.banner_campaign_recipients enable row level security;
drop policy if exists banner_audiences_all on public.banner_audiences;
create policy banner_audiences_all on public.banner_audiences for all to anon, authenticated, service_role using (true) with check (true);
drop policy if exists banner_contacts_all on public.banner_contacts;
create policy banner_contacts_all on public.banner_contacts for all to anon, authenticated, service_role using (true) with check (true);
drop policy if exists banner_campaigns_all on public.banner_campaigns;
create policy banner_campaigns_all on public.banner_campaigns for all to anon, authenticated, service_role using (true) with check (true);
drop policy if exists banner_campaign_recipients_all on public.banner_campaign_recipients;
create policy banner_campaign_recipients_all on public.banner_campaign_recipients for all to anon, authenticated, service_role using (true) with check (true);
insert into storage.buckets (id, name, public) values ('banner-ads','banner-ads',true)
on conflict (id) do update set public = excluded.public;
