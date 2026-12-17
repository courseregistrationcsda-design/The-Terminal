drop policy if exists "Banner ads bucket access" on storage.objects;
drop policy if exists "Banner ads campaign uploads" on storage.objects;
create policy "Banner ads campaign uploads"
on storage.objects
for insert
to anon, authenticated
with check (
  bucket_id = 'banner-ads'
  and (name like 'campaigns/%' or name like 'campaign-grids/%')
);
