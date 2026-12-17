insert into storage.buckets (id, name, public)
values ('banner-ads', 'banner-ads', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "Banner ads bucket access" on storage.objects;
create policy "Banner ads bucket access"
on storage.objects
for all
to anon, authenticated, service_role
using (bucket_id = 'banner-ads')
with check (bucket_id = 'banner-ads');
