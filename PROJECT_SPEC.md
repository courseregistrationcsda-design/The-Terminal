# The Terminal — Project Specification & Living Architecture

_Last reviewed: 2026-12-18 · Current release: 2.9.5 pending merge_

## Product

The Terminal is a private registrar and operations workspace for Cordillera School of Digital Arts (CSDA), Baguio City, Philippines. It is a Next.js application for reviewing enrollment submissions, payment schedules, email conversations, Banner campaigns, staff access, and Philippine DPA (RA 10173) operational disclosures.

## Stack & Runtime

- Next.js 15 App Router, React 19, TypeScript, Tailwind CSS.
- Supabase/PostgreSQL for submissions, registered apps, Banner campaigns/audiences, payment and vault audit records, and staff roster data.
- Server-side integrations use Supabase service-role credentials, SMTP/Nodemailer, and optional Resend delivery. Never expose service-role credentials in browser code.
- Vercel hosts production and preview deployments. `npm run dev` listens on `0.0.0.0`; `npm run build` is the required local release check.
- Avoid adding dependencies unless the active task explicitly requires them.

## Main Architecture

- `app/page.tsx` is the authenticated registrar workspace and primary navigation shell. Once `GET /api/session` verifies the `terminal_session` cookie, it renders the workspace directly; unauthorized sessions redirect to `/login`. No secondary password gate remains inside the workspace. It provides submission review, email threads, payment and vault workflows, Operations navigation, and the signed-in Profile menu.
- `app/login/page.tsx` provides one universal code-only login card; clicking the `T.` emblem reveals its masked code field. `middleware.ts` validates the signed `terminal_session` cookie with a 12-hour maximum lifetime; after 15 minutes without activity, the workspace displays a privacy curtain without signing out. Staff can also enable persistent Web Push alerts for new intake.
- `lib/staffAuth.ts` hashes weekly OTPs and signs/verifies the session identity payload. Keep session signing configuration consistent with the middleware and existing registrar session verifier.
- `components/OperationsWorkspace.tsx` contains Operations disclosures/security architecture, backup controls, and the Owner-only Authorized Personnel manager.
- `components/BannerEmailStudio.tsx` manages Banner website notices, campaigns, and CSV audiences. Preserve client-side JPEG compression (at most 110 KB), inline `cid:csda-ad-banner` delivery, and PATCH artwork update/clear behavior.
- `lib/parseSubmission.ts`, payment/vault helpers, and existing API routes are core data-processing paths. Preserve their contracts unless explicitly requested.

## Authentication & Staff Roster

- Owner authentication uses the server-only `TERMINAL_OWNER_CODE`; the value must never be committed or included in browser bundles.
- Registrar access uses a randomly generated six-digit weekly OTP and does not require an email in the login request. Store only `HMAC-SHA-256(staffId + ':' + code)`, keyed by `TERMINAL_SESSION_SECRET` (fallback: `SUPABASE_SERVICE_ROLE_KEY`), and an expiration timestamp (seven days) in `public.terminal_staff`. Verification temporarily accepts legacy unkeyed SHA-256 hashes during rolling deployment; active codes expire after seven days.
- Session identity is signed in the HTTP-only `terminal_session` cookie and contains `last_activity` in Unix milliseconds (`Date.now()`), `fullName`, `email`, `role`, and, for Registrar staff, `staffId` and `sessionVersion`. The cookie is path-wide, SameSite=Lax, Secure in production, and has a 12-hour max age. The signed issue/activity timestamp uses Unix milliseconds and is checked as an absolute 12-hour session lifetime by both middleware and `GET /api/session`; after 15 minutes without interaction, a client-side privacy curtain obscures the workspace without expiring the session. Manual curtain activation is available from the workspace header.
- Middleware checks each signed Registrar session against live `terminal_staff.is_active` and `session_version` on every protected request; `GET /api/session` repeats the check and clears revoked cookies. Suspension, replacement-code issuance, weekly OTP rotation, or roster deletion invalidates existing Registrar sessions. Rotation requests use persisted UUID idempotency keys, and delivery failures restore the prior OTP/session version. Owner sessions continue to use the configured Owner code and do not require a staff session version.
- `GET /api/login` returns only whether any active Registrar exists; it never returns roster details. `POST /api/login` automatically checks the Owner code, then active Registrar OTPs, accepting `{code}` and legacy `{mode, code}` payloads. It rejects Owner-code/Registrar-OTP collisions, and Registrar code issuance excludes the Owner code and all unexpired active staff OTPs. Registrar authentication checks unexpired codes, atomically updates `last_login_at` against the matched active row and stored OTP values, and rejects ambiguous matches. `GET /api/session` reports the verified identity. `app/page.tsx` relies on that session check, redirects unauthorized requests to `/login`, and renders the workspace without a duplicate login gate. The client activates a 15-minute inactivity privacy curtain and shares activity/logout signals across tabs; the signed cookie itself expires after 12 hours and is not rewritten by middleware responses. The Profile menu can opt this device into Web Push alerts; subscription writes and removals use the service role only after checking the active signed session. `app/api/staff/route.ts` protects roster reads and mutations by requiring a verified Owner session. The login client aborts sign-in requests after eight seconds and uses a full-page redirect after success.
- Weekly code requests are serialized per email within a server process and send mail only after Supabase confirms the updated OTP hash row. This in-process queue is not a distributed lock across serverless instances. Login failure throttling is also process-local, not a distributed rate limiter.
- `supabase/migrations/20261220_terminal_staff.sql` creates the roster and seeds only the Owner record; `supabase/migrations/20261220_terminal_staff_session_version.sql` adds the idempotent `session_version` column for immediate session revocation. RLS is enabled. Server-side staff APIs use the service-role key and bypass RLS; do not add broad `anon`/`authenticated` policies to this table because that would expose or permit tampering with roster/OTP data.
- **Resolved in v2.8.20, pending deployment of all migrations:** `session_version` is checked against the live row by middleware and `GET /api/session`; suspending staff, rotating their weekly code, or deleting their roster entry invalidates previously issued Registrar sessions. Apply the session-version and rotation-idempotency migrations before deploying the application code.

## Key API Surface

- Intake and submission: `/api/catch`, `/api/data`, `/api/submissions/[id]`.
- Login/session: `/api/login`, `/api/logout`, `/api/session`, `/api/staff`.
- Push subscriptions: `/api/push/subscribe`.
- Email: `/api/send-email`, `/api/sync-emails`, `/api/emails/[id]`, `/api/email-attachment`.
- Payments and vault: `/api/payments`, `/api/vault-audit`.
- Banner: `/api/banner-campaigns` and its `process`, `status`, and `image-grid` routes; `/api/banner-audiences`, `/api/banner-upload`, `/api/banner-unsubscribe`.
- Backup: `/api/export-zip/request` and `/api/export-zip/download`.

Keep existing route names, Supabase table contracts, webhook behavior, and email delivery semantics stable unless the active task explicitly authorizes a change.

## Database & Privacy

- Migrations are in `supabase/migrations/`; review existing schema and RLS policies before changing data access.
- Important domain records include submissions, payment schedules/receipts, vault audit evidence, registered apps, Banner campaigns/audiences/recipients, and terminal staff.
- Follow data-minimization principles for personal information under Philippine DPA (RA 10173). Do not persist raw card numbers, plaintext credentials, OTP plaintext, or authentication tokens in browser storage.
- Any new table must have explicit grants, a least-privilege RLS policy, and `NOTIFY pgrst, 'reload schema';`. Public-facing grants must not be mistaken for safe access: RLS must prevent unauthorized reads and writes.

## UI & Accessibility

- Use the existing clean light theme with a `#F8FAFC` canvas, white cards, slate borders/type, clear focus indicators, and restrained spacing.
- Every responsive UI change must avoid horizontal overflow and maintain touch targets of at least 44px at 375px mobile, 768–1024px tablet, and 1280px desktop, in portrait and landscape where applicable.
- Include honest loading, empty, success, error, and retry states for asynchronous flows. Do not show success until server/database confirmation.
- Respect `prefers-reduced-motion` and preserve accessible keyboard, focus, and screen-reader behavior.

## Release Ledger

| Version | Main merge commit | Summary | Status |
|---|---|---|---|
| 2.9.5 | `3e33af04c6d7905df589d02a402bce88610296de` | Clean CTA artwork mode, Asia/Manila repost calendar, Created Archive, and phone-calendar `.ics` export. | PR #112 merged; Vercel production READY/PROMOTED; Supabase schema and least-privilege service-role CRUD grants verified. |
| 2.9.4 | `7ca9957533febefb36ac5845b286db6733920fe4` | Idempotent `/api/catch` slide attribution and resilient `/api/inquire` upstream URL fallback. | PR #111 merged; production deployment READY / PROMOTED. |
| 2.9.3 | `af5b03b2a6aeffc56b9c18e8418105f37d6b5ee4` | Social Media Post multi-slide carousel studio with dual-ratio WebP export and inquiry tracking. | PR #109 merged; Vercel production deployment auto-triggered for this commit. No schema changes. |
| 2.8.23 | Pending | Personalized one-tap plain-text registrar replies, Philippine mobile copy/call/Viber actions, and optional next-New auto-advance triage. | Local build and responsive source audit verified at 375px, 768px, and 1280px; new actions use 44px minimum hit areas. No schema or API changes; local only. |
| 2.8.22 | Pending | 12-hour workday session, one-tap privacy curtain, persistent Web Push intake alerts. | Local build verified; apply the push-subscription migrations and configure VAPID environment variables before deployment. |
| 2.8.21 | Pending | Server-verified staff audit trail for submission status changes, Registrar Notes, and sent replies. | Local implementation pending build verification; migration must be applied before production deployment. |
| 2.8.20 | Pending | Immediate Registrar session revocation through a live `session_version` check on `/api/session`; suspension, weekly code rotation, and deletion revoke existing sessions. | Local implementation and build verification in progress; migration must be applied to Supabase before production deployment. |
| 2.8.19 | `d72ebe43337c9b5a89be2140eeeaa00fe064daf9` | Live baseline: Owner permanent-code authentication, weekly staff OTPs, Owner-managed staff onboarding/rotation/suspension, session-cookie persistence, and direct session-gated workspace access. | PR #61 merged to `main`; Vercel, Sourcery, and Vercel Preview Comments checks passed. |

### 2.8.19 Schema & API additions

The 2.8.19 hardening patch adds no database schema changes. The login route now confirms the active staff update before creating a session and confirms persisted OTP values before sending email.

- Added `public.terminal_staff` via `supabase/migrations/20261220_terminal_staff.sql`; owner seed: Niño Jose Seriosa (`courseregistration.csda@gmail.com`).
- Added `POST /api/login` modes for Owner and staff, plus the neutral `action: 'request-code'` response for weekly code requests.
- Added `GET /api/session` for verified signed identity and Owner-protected `GET`, `POST`, `PATCH`, and `DELETE /api/staff` roster operations.
- Weekly OTP expiration: 7 days. Session maximum lifetime: 12 hours; workspace inactivity sign-out: 15 minutes. Login lockout: 5 failed attempts for 15 minutes (current limiter is process-local).

### 2.9.3 Social Media Post

- Added an independent Social Media Post mode beside the unchanged Social Media Catcher. Portrait 4:5 supports two to four slides; Landscape 3:2 locks the carousel to three. Client-side canvas conversion creates exact-size quality-0.86 WebP files and provides a cover-fit safe-zone preview and branded CTA slide.
- Each published inquiry link includes the CTA slide, slide total, and ratio. `/c/[slug]` clamps these query values, adds the slide badge, and emits a 1200 × 630 carousel OpenGraph image. The public inquiry pipeline prefixes the same slide attribution to notes before forwarding through the existing `/api/catch` handler and retains the `NODE_ENV === 'test'` isolation gate.
- Added a Social Media Post walkthrough to the Interactive Staff & Owner Guide. No database schema changes or new dependencies. Merged to main in `af5b03b2a6aeffc56b9c18e8418105f37d6b5ee4`; the Vercel production deployment was automatically triggered.

### 2.9.5 Social Media Post Calendar & Archive

- CTA artwork uploaded to the CTA slot is exported cleanly, without overlay text. The alternate standalone CSDA card includes the selected enrolled app, headline, Tap to Inquire button, and destination URL. The studio now includes Studio, Repost Calendar, and Created Archive sub-views.
- Added Asia/Manila month/list scheduling, due-today/status badges, mark-posted and clone-for-repost actions, `.ics` downloads with `TZID=Asia/Manila`, saved caption/layout reloads, and local-storage fallback. Archive cover data URLs are compressed WebP images capped at 120 KB.
- Added `public.social_posts` via `supabase/migrations/20261227000000_social_posts.sql` and CRUD through `/api/social-posts`. The migration enables RLS, revokes table access from `PUBLIC`, `anon`, `authenticated`, and inherited `service_role` grants before granting only SELECT/INSERT/UPDATE/DELETE to the server-side `service_role`, applies a service-role-only policy, and reloads the PostgREST schema. Follow-up `20261228000000_social_posts_privileges.sql` corrects the already-applied table privileges. No existing submission or registered-app schema was changed; no new dependencies.

### 2.8.23 Registrar triage

- Added four applicant/course/reference-personalized plain-text replies to the existing single-thread email composer. Bank instructions request a deposit-slip photo in the same email thread; slot/orientation, missing-information, and follow-up replies are also available as horizontally scrollable, touch-sized quick-reply pills.
- Philippine mobile numbers are normalized from local or international forms for copy, `tel:` calling, and Viber chat links. Unsupported or invalid numbers receive no unsafe quick-action links.
- The optional “Auto-advance next New” control advances only after a successful Called/Confirmed update or sent thread reply, selecting the next New submission and closing the detail drawer when none remains. `/`, J/ArrowDown, K/ArrowUp, and Escape keyboard navigation preserve editable-field and existing modal behavior.
- No schema or API changes; outbound replies retain the existing locked-subject and in-reply-to thread semantics, and existing Confirmed-status proof and archive confirmation safeguards remain in force.

### 2.8.22 Schema & API additions

- Added `public.terminal_push_subscriptions` through `supabase/migrations/20261224_push_subscriptions.sql`. RLS is enabled, all access is revoked from `PUBLIC`, `anon`, and `authenticated`, and CRUD is granted only to `service_role`. Follow-up migration `supabase/migrations/20261225_push_subscription_hardening.sql` adds the session-version binding, explicit service-role RLS policy, and atomic intake rate-limit RPC/table.
- Added `/api/push/subscribe`: public GET returns only the VAPID public key; POST/DELETE require a verified active staff session and use atomic service-role RPCs that recheck live activation and `session_version`. Push endpoints are restricted to HTTPS browser push providers; subscription ownership can be explicitly transferred on a shared desk after confirmation. Configure `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` outside source control.
- New-submission notifications are scheduled with Next.js `after()` after successful intake insertion, keeping Web Push dispatch outside the webhook response path. Intake is capped at 20 requests per minute per hashed client-IP/app key by default; tune with `TERMINAL_CATCH_RATE_LIMIT_MAX` and `TERMINAL_CATCH_RATE_LIMIT_WINDOW_SECONDS`. Dispatch failures are caught; 404/410 endpoints are pruned only when the stored keys still match the failed attempt. Registrar subscription deliveries recheck live `is_active` and `session_version` before sending, removing revoked subscriptions. Subscription queries are keyset-paginated so all devices are considered. `public/sw.js` shows persistent, interactive notifications and aggregates overlapping intake alerts while focusing or opening `/` when clicked.
- The 12-hour signed session maximum and live Registrar `is_active`/`session_version` verification are retained. The 15-minute idle behavior now obscures the workspace rather than ending the session; the separate 15-minute Vault proof lifetime is unchanged.

### 2.8.21 Schema & API additions

- Added idempotent `public.submissions.last_updated_by text` and `audit_log jsonb NOT NULL DEFAULT '[]'::jsonb` columns via `supabase/migrations/20261220_submission_audit_trail.sql`; the migration notifies PostgREST to reload its schema cache. Follow-up migration `20261221_submission_audit_trail_atomicity.sql` serializes appends and persists email retry metadata. Reconciliation migration `20261222_submission_audit_trail_reconciliation.sql` stores immutable audit events in a restricted ledger while projecting the latest 200 chronologically, applies vault-note appends under the submission row lock, reconciles pending vault/email events, wraps payment recording with signed-in actor attribution, and provides idempotent outbound-send claims to prevent duplicate replies.
- Submission status and Registrar Note mutations require a verified, active `terminal_session` cookie. The server rechecks staff activation and `session_version`, derives identity from the signed session, appends structured timestamped entries, and updates `last_updated_by`; client-provided audit fields are rejected. Sent outbound email replies are recorded and pending audit events are reconciled on subsequent sends.
- The submission detail panel shows last-handler attribution and a compact chronological audit history formatted in Asia/Manila time.

### 2.8.20 Schema & API additions

- Added `session_version integer NOT NULL DEFAULT 1` to `public.terminal_staff` via `supabase/migrations/20261220_terminal_staff_session_version.sql`. Added `last_otp_rotation_request_id` and `last_otp_rotation_email_sent` via the follow-up idempotent migration `supabase/migrations/20261224_terminal_staff_rotation_idempotency.sql`. Both migrations request a PostgREST schema reload and add no RLS policies.
- Registrar login signs the current session version. `/api/session` checks the live row and clears revoked cookies; suspending a Registrar or rotating that Registrar's OTP increments the version atomically. Deleting the roster row invalidates the session when checked.
- Local implementation and build verification are complete. The session-version migration has been applied; apply the additional rotation-idempotency migration before deploying the application code.

## Change & Release Workflow

- Read `AGENTS.md` and the relevant API/schema/component before editing.
- Modify only files authorized by the active request; do not fold in unrelated cleanup.
- Before pushing, run `git diff --check` and `npm run build`. Review the full diff and check security/data-integrity implications.
- Open/update a PR targeting `main`; merge only after required Vercel checks pass and no unresolved blockers remain.
