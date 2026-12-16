-- Server-authoritative, append-only payment records and public receipt storage.
create table if not exists public.submission_payments (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete restrict,
  reference_id text not null,
  app_id text not null default 'unknown',
  payment_date date not null,
  method text not null,
  or_reference text not null,
  amount numeric(12, 2) not null check (amount > 0),
  receipt_path text,
  receipt_url text,
  confirmed_by text not null,
  confirmed_at timestamptz not null default now(),
  notes text not null default ''
);

create unique index if not exists submission_payments_unique_or_reference
  on public.submission_payments (lower(trim(or_reference)))
  where or_reference is not null and lower(trim(or_reference)) not in ('', 'cash');

create or replace function public.prevent_payment_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Confirmed payment records are permanent and cannot be modified or deleted.'
    using errcode = '55000';
end;
$$;

drop trigger if exists submission_payments_prevent_mutation on public.submission_payments;
create trigger submission_payments_prevent_mutation
before update or delete on public.submission_payments
for each row execute function public.prevent_payment_mutation();

alter table public.submission_payments enable row level security;

drop policy if exists "submission_payments_select_authenticated" on public.submission_payments;
create policy "submission_payments_select_authenticated"
  on public.submission_payments for select to authenticated using (true);

drop policy if exists "submission_payments_insert_authenticated" on public.submission_payments;
create policy "submission_payments_insert_authenticated"
  on public.submission_payments for insert to authenticated with check (true);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', true, 5242880, array['image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "payment_receipts_public_read" on storage.objects;
create policy "payment_receipts_public_read"
  on storage.objects for select to public
  using (bucket_id = 'payment-receipts');

drop policy if exists "payment_receipts_authenticated_insert" on storage.objects;
create policy "payment_receipts_authenticated_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-receipts');
