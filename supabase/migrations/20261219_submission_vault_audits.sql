-- Append-only access events for the payment and statement vault.
create table if not exists public.submission_vault_audits (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete restrict,
  reference_id text not null,
  registrar_name text not null,
  action_type text not null check (action_type in ('VAULT_OPEN', 'PRINT_VERSION')),
  selfie_path text not null,
  selfie_url text not null,
  user_agent text not null default '',
  accessed_at timestamptz not null default now()
);

create index if not exists submission_vault_audits_submission_accessed_idx
  on public.submission_vault_audits (submission_id, accessed_at desc);

create or replace function public.prevent_vault_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Registrar audit logs are permanent and cannot be modified or deleted.'
    using errcode = '55000';
end;
$$;

drop trigger if exists submission_vault_audits_prevent_mutation on public.submission_vault_audits;
create trigger submission_vault_audits_prevent_mutation
before update or delete on public.submission_vault_audits
for each row execute function public.prevent_vault_audit_mutation();

alter table public.submission_vault_audits enable row level security;

drop policy if exists "submission_vault_audits_select_authenticated" on public.submission_vault_audits;
create policy "submission_vault_audits_select_authenticated"
  on public.submission_vault_audits for select to authenticated using (true);

drop policy if exists "submission_vault_audits_insert_authenticated" on public.submission_vault_audits;
create policy "submission_vault_audits_insert_authenticated"
  on public.submission_vault_audits for insert to authenticated with check (true);

-- Storage is public-read for the links rendered in vault history. Service role uploads bypass RLS.
drop policy if exists "payment_receipts_authenticated_insert" on storage.objects;
create policy "payment_receipts_authenticated_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-receipts');
