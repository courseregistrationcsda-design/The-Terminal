ALTER TABLE public.terminal_push_subscriptions
  ADD COLUMN IF NOT EXISTS actor_session_version integer;

DROP POLICY IF EXISTS terminal_push_subscriptions_service_role_all ON public.terminal_push_subscriptions;
CREATE POLICY terminal_push_subscriptions_service_role_all
  ON public.terminal_push_subscriptions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.terminal_push_alert_rate_limits (
  bucket_key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS terminal_push_alert_rate_limits_updated_at_idx
  ON public.terminal_push_alert_rate_limits (updated_at);
ALTER TABLE public.terminal_push_alert_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.terminal_push_alert_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.terminal_push_alert_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.claim_terminal_push_rate_limit(
  p_bucket_key text,
  p_window_seconds integer,
  p_limit integer
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_bucket_key IS NULL OR length(p_bucket_key) > 128
    OR p_window_seconds < 1 OR p_window_seconds > 3600
    OR p_limit < 1 OR p_limit > 10000 THEN
    RAISE EXCEPTION 'Invalid rate limit parameters.';
  END IF;

  INSERT INTO public.terminal_push_alert_rate_limits (bucket_key, window_started_at, request_count, updated_at)
  VALUES (p_bucket_key, v_now, 1, v_now)
  ON CONFLICT (bucket_key) DO UPDATE SET
    request_count = CASE
      WHEN terminal_push_alert_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds) THEN 1
      ELSE terminal_push_alert_rate_limits.request_count + 1
    END,
    window_started_at = CASE
      WHEN terminal_push_alert_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds) THEN v_now
      ELSE terminal_push_alert_rate_limits.window_started_at
    END,
    updated_at = v_now
  RETURNING request_count INTO v_count;

  DELETE FROM public.terminal_push_alert_rate_limits WHERE updated_at < v_now - interval '2 days';
  RETURN v_count <= p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_terminal_push_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_terminal_push_rate_limit(text, integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
