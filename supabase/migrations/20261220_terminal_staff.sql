create extension if not exists pgcrypto;

create table if not exists public.terminal_staff (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text unique not null,
  role text not null default 'Registrar' check (role in ('Owner', 'Registrar')),
  is_active boolean not null default true,
  weekly_otp_hash text,
  otp_expires_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.terminal_staff enable row level security;

grant all on table public.terminal_staff to anon, authenticated, service_role;

insert into public.terminal_staff (full_name, email, role, is_active)
values ('Niño Jose Seriosa', 'courseregistration.csda@gmail.com', 'Owner', true)
on conflict (email) do nothing;

notify pgrst, 'reload schema';
