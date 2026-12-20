ALTER TABLE public.terminal_push_subscriptions
  ADD COLUMN IF NOT EXISTS actor_session_version integer;

DROP POLICY IF EXISTS terminal_push_subscriptions_service_role_all ON public.terminal_push_subscriptions;
CREATE POLICY terminal_push_subscriptions_service_role_all
  ON public.terminal_push_subscriptions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
