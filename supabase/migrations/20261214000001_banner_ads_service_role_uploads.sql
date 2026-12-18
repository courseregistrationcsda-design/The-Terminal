drop policy if exists "banner_ads_bucket_insert" on storage.objects;

create policy "banner_ads_bucket_insert"
on storage.objects
for insert
to service_role
with check (
  bucket_id = 'banner-ads'
  and (storage.foldername(name))[1] in ('campaigns', 'campaign-grids')
);
