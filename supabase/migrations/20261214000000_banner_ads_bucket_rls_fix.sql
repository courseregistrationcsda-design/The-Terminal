insert into storage.buckets (id, name, public)
values ('banner-ads', 'banner-ads', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "Banner ads campaign uploads" on storage.objects;
drop policy if exists "banner_ads_public_read" on storage.objects;
drop policy if exists "banner_ads_bucket_insert" on storage.objects;
drop policy if exists "banner_ads_bucket_select" on storage.objects;

create policy "banner_ads_bucket_insert"
on storage.objects
for insert
to anon, authenticated, service_role
with check (
  bucket_id = 'banner-ads'
  and (storage.foldername(name))[1] in ('campaigns', 'campaign-grids')
);

create policy "banner_ads_bucket_select"
on storage.objects
for select
to anon, authenticated, service_role
using (bucket_id = 'banner-ads');
