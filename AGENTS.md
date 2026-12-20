# AGENTS.md — The Terminal Engineering & Execution Contract

Every AI coding agent operating in this repository MUST read and obey these rules automatically on every request.

## 1. Strict Scope & MoSCoW Control
- **Touch Only Explicit Instructions:** Modify, add, or remove ONLY the exact files, components, routes, and behaviors explicitly requested in the active prompt.
- **Living Spec Authorization:** Updating `PROJECT_SPEC.md` is implicitly authorized when implementing a feature/version batch, so merged batches can be documented with version, commit SHA, schema/API additions, and current status.
- **Zero Bonus Refactoring:** Never rename, reformat, restyle, or "clean up" untouched files, copy, or spacing.
- **MoSCoW Discipline:** Implement **MUST** requirements first and verify them before adding **SHOULD** polish. Strictly obey all **WON'T** exclusions.

## 2. Arena Branch, Build & Release Gate
- **Stay on Active Branch:** Never run `git checkout -b` or attempt to switch away from the assigned Arena branch (`arena/*`).
- **Restore Dependencies When Needed:** If `node_modules` is missing in a fresh container (`next: not found`), run `npm ci` (never add unrequested packages to `package.json`).
- **Mandatory Local Verification Before Push:** Never push broken code to trigger wasted Vercel builds. Before every `git push`, run:
  1. `git diff --check` (0 whitespace/conflict errors)
  2. `npm run build` (0 TypeScript, lint, or static generation errors)
- **Zero-Defect Merge & Deploy:** Open or update a Pull Request targeting `main`. Merge into `main` (`gh pr merge --merge`) ONLY after Vercel checks pass with `0` errors and zero unresolved security/data-integrity blockers remain.

## 3. UI/UX, Responsive & Media Standards
- **Visual Identity:** Clean, Apple-inspired Light Mode (`#F8FAFC` canvas, `#FFFFFF` cards with `1px solid #E2E8F0` borders, crisp slate typography). Never introduce dark-mode clutter or bloated vertical card stacks.
- **Mandatory Responsive Bounds:** Every UI change must render cleanly with zero horizontal overflow and `>= 44px` touch targets across:
  - Mobile (`375px` — Portrait & Landscape)
  - Tablet (`768px–1024px` — Portrait & Landscape)
  - Desktop (`>= 1280px` — Landscape)
- **Media Optimization:** Convert any new raster images to lightweight `.webp` (`quality: 85–88` or lossless for crisp line art) and synchronize all references atomically. Never invent placeholder filenames or append `?width=` query strings to local assets.

## 4. Security, Privacy & Philippine DPA (`RA 10173`) Guardrails
- **Zero Hardcoded Secrets:** Never hardcode PINs, passwords, API keys, or service-role tokens in source code, SQL migrations, or `.env.example`. Always read secrets from `process.env.*`.
- **Database & RLS Integrity:** Any new Supabase table must use least-privilege role grants (`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.<table_name> TO <required_roles>;`—never grant `ALL` or `TRUNCATE` by default), a least-privilege RLS policy, and `NOTIFY pgrst, 'reload schema';`. Keep private tables such as `terminal_staff` accessible through `service_role` only; never add broad `anon` or `authenticated` policies to private data.
- **State & Error Honesty:** Never report success in the UI before the server/database confirms `200`/`201`. Always include loading, empty, error, and retry states.

## 5. Living Spec Maintenance
- Whenever a version or feature batch is merged into `main`, update `PROJECT_SPEC.md` with the new version number, commit SHA, schema/API additions, and current status.
