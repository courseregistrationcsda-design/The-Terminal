DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.submission_audit_events'::regclass
      AND confrelid = 'public.submissions'::regclass
      AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE public.submission_audit_events DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.submission_emails
  ADD COLUMN IF NOT EXISTS audit_reconcile_after timestamptz;
ALTER TABLE public.submission_vault_audits
  ADD COLUMN IF NOT EXISTS audit_reconcile_after timestamptz;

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
  IF p_state NOT IN ('sent', 'failed', 'uncertain') THEN
    RAISE EXCEPTION 'Invalid email attempt state.';
  END IF;
  UPDATE public.submission_email_send_attempts
  SET state = p_state,
      response = p_response,
      sent_at = CASE WHEN p_state = 'sent' THEN coalesce(sent_at, now()) ELSE sent_at END,
      message_id = coalesce(p_response->>'messageId', message_id),
      updated_at = now()
  WHERE idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Email attempt not found.';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_submission_email_send(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_submission_email_send(uuid, text, jsonb) TO service_role;
