CREATE TABLE IF NOT EXISTS public.terminal_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_name text NOT NULL,
  actor_email text NOT NULL,
  actor_role text NOT NULL,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.terminal_push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.terminal_push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.terminal_push_subscriptions TO service_role;

NOTIFY pgrst, 'reload schema';
