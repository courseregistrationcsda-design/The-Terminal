create table if not exists public.social_posts (
  id uuid primary key,
  app_id text not null check (length(app_id) between 1 and 120),
  app_name text not null check (length(app_name) <= 160),
  ratio text not null check (ratio in ('4x5', '3x2')),
  total_slides integer not null check (total_slides between 2 and 4),
  cta_slide integer not null check (cta_slide between 1 and total_slides),
  headline text not null default '' check (length(headline) <= 200),
  subtitle text not null default '' check (length(subtitle) <= 300),
  caption text not null default '' check (length(caption) <= 10000),
  tracking_url text not null default '' check (length(tracking_url) <= 1000),
  status text not null default 'Draft' check (status in ('Draft', 'Scheduled', 'Posted', 'Archived')),
  scheduled_date text not null default '' check (scheduled_date = '' or (scheduled_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and to_char(to_date(scheduled_date, 'YYYY-MM-DD'), 'YYYY-MM-DD') = scheduled_date)),
  scheduled_time text not null default '' check (scheduled_time = '' or scheduled_time ~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9]$'),
  cover_webp_data_url text not null check (cover_webp_data_url like 'data:image/webp;base64,%' and octet_length(cover_webp_data_url) <= 122880),
  created_at timestamptz not null default now(),
  constraint social_posts_landscape_slide_count check (ratio <> '3x2' or total_slides = 3),
  constraint social_posts_scheduled_slot check (status <> 'Scheduled' or (scheduled_date <> '' and scheduled_time <> ''))
);

alter table public.social_posts enable row level security;

drop policy if exists social_posts_public_access on public.social_posts;
drop policy if exists social_posts_service_role_access on public.social_posts;
create policy social_posts_service_role_access on public.social_posts
  for all to service_role
  using (true)
  with check (true);

revoke all on table public.social_posts from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.social_posts to service_role;

notify pgrst, 'reload schema';
