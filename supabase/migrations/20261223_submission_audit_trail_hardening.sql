-- Idempotent audit-trail hardening; prior applied migrations remain immutable.


-- Keep immutable audit tables service-role-only and avoid broad ALL/TRUNCATE grants.
REVOKE ALL ON TABLE public.submission_audit_events, public.submission_email_send_attempts,
  public.submission_vault_audits FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.submission_audit_events,
  public.submission_email_send_attempts, public.submission_vault_audits TO service_role;

DROP POLICY IF EXISTS submission_audit_events_service_role_only ON public.submission_audit_events;
CREATE POLICY submission_audit_events_service_role_only ON public.submission_audit_events
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
DROP POLICY IF EXISTS submission_email_send_attempts_service_role_only ON public.submission_email_send_attempts;
CREATE POLICY submission_email_send_attempts_service_role_only ON public.submission_email_send_attempts
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
ALTER TABLE public.submission_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_email_send_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_vault_audits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "submission_vault_audits_select_authenticated" ON public.submission_vault_audits;
DROP POLICY IF EXISTS "submission_vault_audits_insert_authenticated" ON public.submission_vault_audits;
DROP POLICY IF EXISTS submission_vault_audits_service_role_only ON public.submission_vault_audits;
CREATE POLICY submission_vault_audits_service_role_only ON public.submission_vault_audits
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- Completion markers are the sole permitted update to an immutable vault row.
CREATE OR REPLACE FUNCTION public.prevent_vault_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin'))
     AND OLD.audit_completed_at IS NULL
     AND NEW.audit_completed_at IS NOT NULL
     AND (to_jsonb(NEW) - 'audit_completed_at') = (to_jsonb(OLD) - 'audit_completed_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Registrar audit logs are permanent and cannot be modified or deleted.' USING ERRCODE = '55000';
END;
$$;

-- Mark legacy rows without reconciliation metadata as historical-only, preventing endless retries.
UPDATE public.submission_vault_audits
SET audit_completed_at = coalesce(audit_completed_at, now())
WHERE audit_completed_at IS NULL
  AND (audit_event_id IS NULL OR audit_note_line IS NULL
       OR audit_actor_name IS NULL OR audit_actor_role IS NULL);

ALTER TABLE public.submission_email_send_attempts
  ADD COLUMN IF NOT EXISTS outbound_payload jsonb;
CREATE INDEX IF NOT EXISTS submission_email_send_attempts_recovery_idx
  ON public.submission_email_send_attempts (updated_at)
  WHERE state = 'sent' AND outbound_payload IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS submission_emails_audit_entry_id_uidx
  ON public.submission_emails (audit_entry_id);

UPDATE public.submission_audit_events SET summary = left(summary, 240) WHERE length(summary) > 240;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'submission_audit_events_summary_max_240' AND conrelid = 'public.submission_audit_events'::regclass) THEN
    ALTER TABLE public.submission_audit_events ADD CONSTRAINT submission_audit_events_summary_max_240 CHECK (length(summary) <= 240);
  END IF;
END $$;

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
  v_expected_note text;
  v_latest_event_at timestamptz;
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
  IF p_values ? '__expected_registrar_notes' AND jsonb_typeof(p_values->'__expected_registrar_notes') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Invalid expected Registrar Notes value.';
  END IF;
  IF p_values ? 'registrar_notes' AND NOT (p_values ? '__expected_registrar_notes') THEN
    RAISE EXCEPTION 'Registrar Notes must include the value they were based on.';
  END IF;
  v_append_note := p_values->>'__append_registrar_note';
  v_expected_note := p_values->>'__expected_registrar_notes';
  v_values := p_values - '__append_registrar_note' - '__expected_registrar_notes';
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
  IF p_values ? '__expected_registrar_notes' AND v_old.registrar_notes IS DISTINCT FROM v_expected_note THEN
    RAISE EXCEPTION 'Registrar Notes changed since they were loaded. Refresh and merge your edit before saving.' USING ERRCODE = '40001';
  END IF;
  v_new := jsonb_populate_record(v_old, v_values);

  FOR v_event IN SELECT value FROM jsonb_array_elements(p_audit_entries) AS e(value) LOOP
    IF coalesce(length(v_event->>'actorName'), 0) NOT BETWEEN 1 AND 160
       OR coalesce(length(v_event->>'actorRole'), 0) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'Invalid submission audit actor.';
    END IF;
    v_event_id := (v_event->>'id')::uuid;
    PERFORM (v_event->>'at')::timestamptz; -- Validate the client timestamp, but serialize stored chronology under the row lock.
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

    SELECT max(at) INTO v_latest_event_at FROM public.submission_audit_events WHERE submission_id = p_submission_id;
    v_event_at := greatest(clock_timestamp(), coalesce(v_latest_event_at + interval '1 microsecond', '-infinity'::timestamptz));
    v_summary := left(coalesce(v_summary, ''), 240);
    INSERT INTO public.submission_audit_events (id, submission_id, at, actor_name, actor_role, action, summary)
    VALUES (v_event_id, p_submission_id, v_event_at, v_event->>'actorName', v_event->>'actorRole', v_action, v_summary)
    ON CONFLICT (id) DO NOTHING;
  END LOOP;

  SELECT string_agg(format('%I = ($1).%I', input_keys.key, input_keys.key), ', ')
  INTO v_assignments FROM jsonb_object_keys(v_values) AS input_keys(key);
  IF v_append_note IS NOT NULL AND NOT (v_values ? 'registrar_notes') THEN
    v_assignments := concat_ws(', ', nullif(v_assignments, ''), 'registrar_notes = ($1).registrar_notes');
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(audit_event) ORDER BY audit_event.at, audit_event.event_order), '[]'::jsonb)
  INTO v_audit_log
  FROM (
    SELECT id, at, event_order, actor_name AS "actorName", actor_role AS "actorRole", action, summary
    FROM public.submission_audit_events
    WHERE submission_id = p_submission_id
    ORDER BY at DESC, event_order DESC LIMIT 200
  ) audit_event;
  SELECT actor_name || ' · ' || actor_role INTO v_last_updated_by
  FROM public.submission_audit_events WHERE submission_id = p_submission_id
  ORDER BY at DESC, event_order DESC LIMIT 1;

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
      'summary', left(format('Payment recorded: %s via %s (Ref: %s)', to_char(p_amount, 'FM999,999,990.00'), p_method, p_or_reference), 240)
    )),
    p_actor_name || ' · ' || p_actor_role
  );
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.record_submission_payment_audited(uuid,text,text,date,text,text,numeric,text,text,text,text,numeric,jsonb,jsonb,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_submission_payment_audited(uuid,text,text,date,text,text,numeric,text,text,text,text,numeric,jsonb,jsonb,text,text) TO service_role;

NOTIFY pgrst, 'reload schema';
