revoke all on table public.social_posts from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.social_posts to service_role;

notify pgrst, 'reload schema';
