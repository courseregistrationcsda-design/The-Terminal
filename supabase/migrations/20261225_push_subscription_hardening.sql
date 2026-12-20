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

CREATE OR REPLACE FUNCTION public.save_terminal_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_actor_id uuid,
  p_actor_name text,
  p_actor_email text,
  p_actor_role text,
  p_actor_session_version integer,
  p_transfer_ownership boolean DEFAULT false
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active boolean;
  v_session_version integer;
  v_owner_email text;
BEGIN
  IF p_actor_role = 'Owner' THEN
    IF p_actor_id IS NOT NULL OR p_actor_session_version IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid owner subscription identity.' USING ERRCODE = '28000';
    END IF;
  ELSE
    SELECT is_active, session_version INTO v_active, v_session_version
      FROM public.terminal_staff WHERE id = p_actor_id FOR UPDATE;
    IF NOT FOUND OR v_active IS DISTINCT FROM true OR v_session_version IS DISTINCT FROM p_actor_session_version THEN
      RAISE EXCEPTION 'STAFF_SESSION_REVOKED' USING ERRCODE = '28000';
    END IF;
  END IF;

  INSERT INTO public.terminal_push_subscriptions (endpoint, p256dh, auth, actor_id, actor_name, actor_email, actor_role, actor_session_version, updated_at)
  VALUES (p_endpoint, p_p256dh, p_auth, p_actor_id, p_actor_name, p_actor_email, p_actor_role, p_actor_session_version, now())
  ON CONFLICT (endpoint) DO NOTHING;

  SELECT actor_email INTO v_owner_email FROM public.terminal_push_subscriptions WHERE endpoint = p_endpoint FOR UPDATE;
  IF NOT p_transfer_ownership AND v_owner_email IS DISTINCT FROM p_actor_email THEN
    RETURN false;
  END IF;

  UPDATE public.terminal_push_subscriptions SET
    p256dh = p_p256dh,
    auth = p_auth,
    actor_id = p_actor_id,
    actor_name = p_actor_name,
    actor_email = p_actor_email,
    actor_role = p_actor_role,
    actor_session_version = p_actor_session_version,
    updated_at = now()
  WHERE endpoint = p_endpoint;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_terminal_push_subscription(
  p_endpoint text,
  p_actor_id uuid,
  p_actor_email text,
  p_actor_role text,
  p_actor_session_version integer
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active boolean;
  v_session_version integer;
BEGIN
  IF p_actor_role = 'Owner' THEN
    IF p_actor_id IS NOT NULL OR p_actor_session_version IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid owner subscription identity.' USING ERRCODE = '28000';
    END IF;
  ELSE
    SELECT is_active, session_version INTO v_active, v_session_version
      FROM public.terminal_staff WHERE id = p_actor_id FOR UPDATE;
    IF NOT FOUND OR v_active IS DISTINCT FROM true OR v_session_version IS DISTINCT FROM p_actor_session_version THEN
      RAISE EXCEPTION 'STAFF_SESSION_REVOKED' USING ERRCODE = '28000';
    END IF;
  END IF;

  DELETE FROM public.terminal_push_subscriptions WHERE endpoint = p_endpoint AND actor_email = p_actor_email;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_terminal_push_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_terminal_push_rate_limit(text, integer, integer) TO service_role;
REVOKE ALL ON FUNCTION public.save_terminal_push_subscription(text, text, text, uuid, text, text, text, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_terminal_push_subscription(text, text, text, uuid, text, text, text, integer, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.delete_terminal_push_subscription(text, uuid, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_terminal_push_subscription(text, uuid, text, text, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
