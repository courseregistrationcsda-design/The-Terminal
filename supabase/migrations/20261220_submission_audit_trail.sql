ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS last_updated_by text,
  ADD COLUMN IF NOT EXISTS audit_log jsonb NOT NULL DEFAULT '[]'::jsonb;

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
  v_assignments text;
BEGIN
  IF jsonb_typeof(p_values) <> 'object' OR jsonb_typeof(p_audit_entries) <> 'array' OR length(trim(p_actor_label)) = 0 THEN
    RAISE EXCEPTION 'Invalid submission audit arguments.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(p_values) AS input_keys(key)
    WHERE input_keys.key IN ('id', 'audit_log', 'last_updated_by')
       OR NOT EXISTS (
         SELECT 1
         FROM pg_attribute
         WHERE attrelid = 'public.submissions'::regclass
           AND attname = input_keys.key
           AND attnum > 0
           AND NOT attisdropped
       )
  ) THEN
    RAISE EXCEPTION 'Submission patch contains an unsupported or protected field.';
  END IF;

  SELECT string_agg(
    format('%I = (jsonb_populate_record(NULL::public.submissions, $1)).%I', input_keys.key, input_keys.key),
    ', '
  )
  INTO v_assignments
  FROM jsonb_object_keys(p_values) AS input_keys(key);

  RETURN QUERY EXECUTE format(
    'UPDATE public.submissions AS s SET %saudit_log = COALESCE(s.audit_log, ''[]''::jsonb) || $2, last_updated_by = $3 WHERE s.id = $4 RETURNING s.*',
    CASE WHEN v_assignments IS NULL THEN '' ELSE v_assignments || ', ' END
  ) USING p_values, p_audit_entries, p_actor_label, p_submission_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_submission_with_audit(uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_submission_with_audit(uuid, jsonb, jsonb, text) TO service_role;

NOTIFY pgrst, 'reload schema';
