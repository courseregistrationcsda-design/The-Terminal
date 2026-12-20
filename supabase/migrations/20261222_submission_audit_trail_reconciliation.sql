CREATE TABLE IF NOT EXISTS public.submission_audit_events (
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  at timestamptz NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  summary text NOT NULL
);
CREATE INDEX IF NOT EXISTS submission_audit_events_submission_at_idx
  ON public.submission_audit_events (submission_id, at DESC, id DESC);
ALTER TABLE public.submission_audit_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS submission_audit_events_service_role_only ON public.submission_audit_events;
CREATE POLICY submission_audit_events_service_role_only ON public.submission_audit_events
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
REVOKE ALL ON TABLE public.submission_audit_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.submission_audit_events TO service_role;
INSERT INTO public.submission_audit_events (id, submission_id, at, actor_name, actor_role, action, summary)
SELECT (entry.value->>'id')::uuid, s.id, (entry.value->>'at')::timestamptz,
       entry.value->>'actorName', entry.value->>'actorRole', entry.value->>'action', entry.value->>'summary'
FROM public.submissions s
CROSS JOIN LATERAL jsonb_array_elements(coalesce(s.audit_log, '[]'::jsonb)) AS entry(value)
WHERE (entry.value->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND entry.value->>'at' IS NOT NULL
  AND coalesce(length(entry.value->>'actorName'), 0) BETWEEN 1 AND 160
  AND coalesce(length(entry.value->>'actorRole'), 0) BETWEEN 1 AND 60
  AND entry.value->>'action' IN ('status', 'note', 'email', 'payment')
  AND entry.value->>'summary' IS NOT NULL
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.submission_email_send_attempts (
  idempotency_key uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  request_fingerprint text NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  state text NOT NULL DEFAULT 'sending' CHECK (state IN ('sending', 'sent', 'failed', 'uncertain')),
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.submission_email_send_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS submission_email_send_attempts_service_role_only ON public.submission_email_send_attempts;
CREATE POLICY submission_email_send_attempts_service_role_only ON public.submission_email_send_attempts
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
REVOKE ALL ON TABLE public.submission_email_send_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.submission_email_send_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.claim_submission_email_send(
  p_idempotency_key uuid,
  p_submission_id uuid,
  p_request_fingerprint text,
  p_actor_name text,
  p_actor_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempt public.submission_email_send_attempts%ROWTYPE;
BEGIN
  IF p_request_fingerprint IS NULL OR length(p_request_fingerprint) <> 64
     OR p_actor_name IS NULL OR length(trim(p_actor_name)) NOT BETWEEN 1 AND 160
     OR p_actor_role IS NULL OR length(trim(p_actor_role)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Invalid outbound email idempotency request.';
  END IF;
  INSERT INTO public.submission_email_send_attempts (idempotency_key, submission_id, request_fingerprint, actor_name, actor_role)
  VALUES (p_idempotency_key, p_submission_id, p_request_fingerprint, p_actor_name, p_actor_role)
  ON CONFLICT (idempotency_key) DO NOTHING;
  SELECT * INTO v_attempt FROM public.submission_email_send_attempts WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF v_attempt.submission_id <> p_submission_id OR v_attempt.request_fingerprint <> p_request_fingerprint THEN
    RETURN jsonb_build_object('claimed', false, 'state', 'conflict');
  END IF;
  IF v_attempt.state = 'failed' THEN
    UPDATE public.submission_email_send_attempts SET state = 'sending', response = NULL, updated_at = now()
    WHERE idempotency_key = p_idempotency_key;
    RETURN jsonb_build_object('claimed', true, 'state', 'sending');
  END IF;
  RETURN jsonb_build_object('claimed', false, 'state', v_attempt.state, 'response', v_attempt.response);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_submission_email_send(uuid,uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_submission_email_send(uuid,uuid,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_submission_email_send(
  p_idempotency_key uuid,
  p_state text,
  p_response jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_state NOT IN ('sent', 'failed', 'uncertain') THEN RAISE EXCEPTION 'Invalid email attempt state.'; END IF;
  UPDATE public.submission_email_send_attempts SET state = p_state, response = p_response, updated_at = now()
  WHERE idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Email attempt not found.'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_submission_email_send(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_submission_email_send(uuid,text,jsonb) TO service_role;

ALTER TABLE public.submission_vault_audits
  ADD COLUMN IF NOT EXISTS audit_event_id uuid,
  ADD COLUMN IF NOT EXISTS audit_note_line text,
  ADD COLUMN IF NOT EXISTS audit_actor_name text,
  ADD COLUMN IF NOT EXISTS audit_actor_role text,
  ADD COLUMN IF NOT EXISTS audit_completed_at timestamptz;

CREATE OR REPLACE FUNCTION public.update_submission_with_audit(
  p_submission_id uuid,
  p_values jsonb,
  p_audit_entries jsonb,
  p_actor_label text
)
RETURNS SETOF public.submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old public.submissions%ROWTYPE;
  v_new public.submissions%ROWTYPE;
  v_values jsonb;
  v_event jsonb;
  v_event_at timestamptz;
  v_event_id uuid;
  v_action text;
  v_summary text;
  v_assignments text;
  v_audit_log jsonb;
  v_last_updated_by text;
  v_append_note text;
BEGIN
  IF jsonb_typeof(p_values) <> 'object'
     OR jsonb_typeof(p_audit_entries) <> 'array'
     OR p_actor_label IS NULL
     OR length(trim(p_actor_label)) = 0
     OR length(p_actor_label) > 230 THEN
    RAISE EXCEPTION 'Invalid submission audit arguments.';
  END IF;
  IF p_values ? '__append_registrar_note' AND (jsonb_typeof(p_values->'__append_registrar_note') <> 'string' OR p_values ? 'registrar_notes') THEN
    RAISE EXCEPTION 'Invalid Registrar Note append request.';
  END IF;
  v_append_note := p_values->>'__append_registrar_note';
  v_values := p_values - '__append_registrar_note';
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(v_values) AS input_keys(key)
    WHERE input_keys.key IN ('id', 'audit_log', 'last_updated_by')
       OR NOT EXISTS (
         SELECT 1 FROM pg_attribute
         WHERE attrelid = 'public.submissions'::regclass
           AND attname = input_keys.key AND attnum > 0 AND NOT attisdropped
       )
  ) THEN
    RAISE EXCEPTION 'Submission patch contains an unsupported or protected field.';
  END IF;

  SELECT * INTO v_old FROM public.submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  v_new := jsonb_populate_record(v_old, v_values);

  FOR v_event IN SELECT value FROM jsonb_array_elements(p_audit_entries) AS e(value) LOOP
    IF coalesce(length(v_event->>'actorName'), 0) NOT BETWEEN 1 AND 160
       OR coalesce(length(v_event->>'actorRole'), 0) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'Invalid submission audit actor.';
    END IF;
    v_event_id := (v_event->>'id')::uuid;
    v_event_at := (v_event->>'at')::timestamptz;
    IF p_actor_label <> (v_event->>'actorName') || ' · ' || (v_event->>'actorRole') THEN
      RAISE EXCEPTION 'Submission audit actor label mismatch.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.submission_audit_events WHERE id = v_event_id) THEN
      CONTINUE;
    END IF;

    v_action := v_event->>'action';
    v_summary := v_event->>'summary';
    IF v_action = 'status' THEN
      IF v_old.status IS NOT DISTINCT FROM v_new.status THEN CONTINUE; END IF;
      v_summary := format('Status changed: %s → %s', coalesce(v_old.status, 'New'), coalesce(v_new.status, '—'));
    ELSIF v_action = 'note' THEN
      IF v_append_note IS NOT NULL THEN
        v_new.registrar_notes := concat_ws(E'\n', nullif(btrim(v_old.registrar_notes), ''), v_append_note);
      END IF;
      IF v_old.registrar_notes IS NOT DISTINCT FROM v_new.registrar_notes THEN CONTINUE; END IF;
      v_summary := CASE WHEN v_new.registrar_notes IS NULL OR v_new.registrar_notes = '' THEN 'Registrar Note cleared' ELSE coalesce(nullif(v_summary, ''), 'Registrar Note updated') END;
    ELSIF v_action = 'email' THEN
      IF coalesce(length(v_summary), 0) > 500 THEN RAISE EXCEPTION 'Email audit summary is too long.'; END IF;
    ELSIF v_action = 'payment' THEN
      IF coalesce(length(v_summary), 0) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid payment audit summary.'; END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported submission audit action.';
    END IF;

    INSERT INTO public.submission_audit_events (id, submission_id, at, actor_name, actor_role, action, summary)
    VALUES (v_event_id, p_submission_id, v_event_at, v_event->>'actorName', v_event->>'actorRole', v_action, v_summary)
    ON CONFLICT (id) DO NOTHING;
  END LOOP;

  SELECT string_agg(format('%I = ($1).%I', input_keys.key, input_keys.key), ', ')
  INTO v_assignments FROM jsonb_object_keys(v_values) AS input_keys(key);
  IF v_append_note IS NOT NULL AND NOT (v_values ? 'registrar_notes') THEN
    v_assignments := concat_ws(', ', nullif(v_assignments, ''), 'registrar_notes = ($1).registrar_notes');
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(audit_event) ORDER BY audit_event.at, audit_event.id), '[]'::jsonb)
  INTO v_audit_log
  FROM (
    SELECT id, at, actor_name AS "actorName", actor_role AS "actorRole", action, summary
    FROM public.submission_audit_events
    WHERE submission_id = p_submission_id
    ORDER BY at DESC, id DESC LIMIT 200
  ) audit_event;
  SELECT actor_name || ' · ' || actor_role INTO v_last_updated_by
  FROM public.submission_audit_events WHERE submission_id = p_submission_id
  ORDER BY at DESC, id DESC LIMIT 1;

  RETURN QUERY EXECUTE format(
    'UPDATE public.submissions AS s SET %saudit_log = $2, last_updated_by = coalesce($3, s.last_updated_by) WHERE s.id = $4 RETURNING s.*',
    CASE WHEN v_assignments IS NULL THEN '' ELSE v_assignments || ', ' END
  ) USING v_new, v_audit_log, v_last_updated_by, p_submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_submission_with_audit(uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_submission_with_audit(uuid, jsonb, jsonb, text) TO service_role;

CREATE OR REPLACE FUNCTION public.record_submission_payment_audited(
  p_submission_id uuid,
  p_reference_id text,
  p_app_id text,
  p_payment_date date,
  p_method text,
  p_or_reference text,
  p_amount numeric,
  p_receipt_path text,
  p_receipt_url text,
  p_confirmed_by text,
  p_notes text,
  p_net_total numeric,
  p_original_schedule jsonb,
  p_revised_schedule jsonb,
  p_actor_name text,
  p_actor_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
  v_at timestamptz := now();
BEGIN
  IF p_actor_name IS NULL OR length(trim(p_actor_name)) NOT BETWEEN 1 AND 160
     OR p_actor_role IS NULL OR length(trim(p_actor_role)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Invalid payment audit actor.';
  END IF;
  v_result := public.record_submission_payment(
    p_submission_id, p_reference_id, p_app_id, p_payment_date, p_method, p_or_reference,
    p_amount, p_receipt_path, p_receipt_url, p_confirmed_by, p_notes, p_net_total,
    p_original_schedule, p_revised_schedule
  );
  PERFORM * FROM public.update_submission_with_audit(
    p_submission_id,
    '{}'::jsonb,
    jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'at', v_at, 'actorName', p_actor_name,
      'actorRole', p_actor_role, 'action', 'payment',
      'summary', format('Payment recorded: %s via %s (Ref: %s)', to_char(p_amount, 'FM999,999,990.00'), p_method, p_or_reference)
    )),
    p_actor_name || ' · ' || p_actor_role
  );
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.record_submission_payment_audited(uuid,text,text,date,text,text,numeric,text,text,text,text,numeric,jsonb,jsonb,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_submission_payment_audited(uuid,text,text,date,text,text,numeric,text,text,text,text,numeric,jsonb,jsonb,text,text) TO service_role;

NOTIFY pgrst, 'reload schema';
