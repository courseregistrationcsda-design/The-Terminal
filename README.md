# The Terminal

A light-mode registrar workspace built with Next.js App Router, TypeScript, and Tailwind CSS.

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Configure these environment variables before use:

- `TERMINAL_LOGIN_PASSWORD`: shared workspace password (required to enable the login gate).
- `TERMINAL_INGEST_KEY`: secret required by `POST /api/catch` in `x-terminal-key` and the forwarding endpoint.
- `TERMINAL_CATCH_URL`: full URL of the downstream Terminal catcher (for example, `https://your-terminal.example/api/catch`), called by `POST /api/submit-to-terminal`.
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase browser credentials for Realtime. Enable Realtime for `public.submissions` and apply appropriate read-only RLS policies to the anon key.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only key used by server API routes. Never expose it with a `NEXT_PUBLIC_` prefix.
- Optional email: `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `AUTO_REPLY_SUBJECT`, `AUTO_REPLY_TEXT`, and `FORWARD_TO_GMAIL`.

## Supabase expectations

The app expects `public.submissions` with `id`, `app_id`, `is_read`, `status`, `created_at`, `registrar_notes`, and `raw_payload` columns. The catcher inserts only the stable `app_id`, `is_read`, `status`, `registrar_notes`, and `raw_payload` columns; source-specific fields (including contact fields and reference identifiers) are preserved inside `raw_payload` to avoid unknown-column failures. `public.banners` stores `message`, `target_apps` (text array), `expires_at`, `is_active`, and timestamps. `public.terminal_settings` stores `forward_copy_to_gmail` and timestamps. Add these tables/columns and policies in Supabase before production use. The service role key should be kept private; the authenticated app API performs reads and updates server-side.

`POST /api/catch` accepts a JSON submission object, inserts it with unread/New defaults, sends an auto-reply when SMTP and the auto-reply settings are configured, and forwards a backup when the settings row enables forwarding.
