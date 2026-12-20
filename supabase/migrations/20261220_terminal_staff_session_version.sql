ALTER TABLE public.terminal_staff
  ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 1;

NOTIFY pgrst, 'reload schema';
