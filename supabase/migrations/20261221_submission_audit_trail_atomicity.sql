ALTER TABLE public.submission_emails
  ADD COLUMN IF NOT EXISTS audit_entry_id uuid,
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
SET search_path = public
AS $$
DECLARE
  v_old public.submissions%ROWTYPE;
  v_new public.submissions%ROWTYPE;
  v_event jsonb;
  v_audit_entries jsonb := '[]'::jsonb;
  v_combined jsonb;
  v_bounded jsonb;
  v_assignments text;
  v_action text;
BEGIN
  IF jsonb_typeof(p_values) <> 'object'
     OR jsonb_typeof(p_audit_entries) <> 'array'
     OR p_actor_label IS NULL
     OR length(trim(p_actor_label)) = 0
     OR length(p_actor_label) > 220 THEN
    RAISE EXCEPTION 'Invalid submission audit arguments.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(p_values) AS input_keys(key)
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
  v_new := jsonb_populate_record(v_old, p_values);

  FOR v_event IN SELECT value FROM jsonb_array_elements(p_audit_entries) AS e(value) LOOP
    IF coalesce(length(v_event->>'actorName'), 0) NOT BETWEEN 1 AND 150
       OR coalesce(length(v_event->>'actorRole'), 0) NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'Invalid submission audit actor.';
    END IF;
    PERFORM (v_event->>'id')::uuid;
    PERFORM (v_event->>'at')::timestamptz;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(v_old.audit_log, '[]'::jsonb)) AS existing(value)
      WHERE existing.value->>'id' = v_event->>'id'
    ) THEN
      CONTINUE;
    END IF;
    v_action := v_event->>'action';
    IF v_action = 'status' THEN
      IF v_old.status IS DISTINCT FROM v_new.status THEN
        v_audit_entries := v_audit_entries || jsonb_build_array(
          v_event || jsonb_build_object('summary', format('Status changed: %s → %s', coalesce(v_old.status, 'New'), coalesce(v_new.status, '—')))
        );
      END IF;
    ELSIF v_action = 'note' THEN
      IF v_old.registrar_notes IS DISTINCT FROM v_new.registrar_notes THEN
        v_audit_entries := v_audit_entries || jsonb_build_array(
          v_event || jsonb_build_object('summary', CASE WHEN v_new.registrar_notes IS NULL OR v_new.registrar_notes = '' THEN 'Registrar Note cleared' ELSE 'Registrar Note updated' END)
        );
      END IF;
    ELSIF v_action = 'email' AND length(coalesce(v_event->>'summary', '')) <= 500 THEN
      v_audit_entries := v_audit_entries || jsonb_build_array(v_event);
    ELSE
      RAISE EXCEPTION 'Unsupported submission audit action.';
    END IF;
  END LOOP;

  SELECT string_agg(format('%I = ($1).%I', input_keys.key, input_keys.key), ', ')
  INTO v_assignments
  FROM jsonb_object_keys(p_values) AS input_keys(key);

  v_combined := coalesce(v_old.audit_log, '[]'::jsonb) || v_audit_entries;
  SELECT coalesce(jsonb_agg(value ORDER BY ord), '[]'::jsonb) INTO v_bounded
  FROM (
    SELECT value, ord
    FROM jsonb_array_elements(v_combined) WITH ORDINALITY AS e(value, ord)
    ORDER BY ord DESC
    LIMIT 200
  ) retained;

  RETURN QUERY EXECUTE format(
    'UPDATE public.submissions AS s SET %saudit_log = $2, last_updated_by = $3 WHERE s.id = $4 RETURNING s.*',
    CASE WHEN v_assignments IS NULL THEN '' ELSE v_assignments || ', ' END
  ) USING v_new, v_bounded, p_actor_label, p_submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_submission_with_audit(uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_submission_with_audit(uuid, jsonb, jsonb, text) TO service_role;

NOTIFY pgrst, 'reload schema';
