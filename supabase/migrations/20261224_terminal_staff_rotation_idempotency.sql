ALTER TABLE public.terminal_staff
  ADD COLUMN IF NOT EXISTS last_otp_rotation_request_id uuid,
  ADD COLUMN IF NOT EXISTS last_otp_rotation_email_sent boolean NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
