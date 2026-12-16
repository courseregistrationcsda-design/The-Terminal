-- Append-only snapshots for the original and every revised payment schedule.
create table if not exists public.submission_schedule_versions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  version_label text not null,
  reason text not null default '',
  net_total numeric(12, 2) not null check (net_total >= 0),
  total_paid numeric(12, 2) not null default 0 check (total_paid >= 0),
  balance_due numeric(12, 2) not null check (balance_due >= 0),
  schedule_snapshot jsonb not null default '[]'::jsonb,
  confirmed_by text not null,
  confirmed_at timestamptz not null default now(),
  unique (submission_id, version_number)
);

create index if not exists submission_schedule_versions_order_idx
  on public.submission_schedule_versions (submission_id, version_number asc);

create or replace function public.prevent_schedule_version_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Payment schedule versions are permanent and cannot be modified or deleted.'
    using errcode = '55000';
end;
$$;

drop trigger if exists submission_schedule_versions_prevent_mutation on public.submission_schedule_versions;
create trigger submission_schedule_versions_prevent_mutation
before update or delete on public.submission_schedule_versions
for each row execute function public.prevent_schedule_version_mutation();

alter table public.submission_schedule_versions enable row level security;

drop policy if exists "submission_schedule_versions_select_authenticated" on public.submission_schedule_versions;
create policy "submission_schedule_versions_select_authenticated"
  on public.submission_schedule_versions for select to authenticated using (true);

drop policy if exists "submission_schedule_versions_insert_authenticated" on public.submission_schedule_versions;
create policy "submission_schedule_versions_insert_authenticated"
  on public.submission_schedule_versions for insert to authenticated with check (true);
