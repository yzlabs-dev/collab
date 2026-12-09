# T015 — Auth UI and route guards

**Phase:** 1 · **Depends on:** T004, T014 · **Requirements:** AUTH-01, AUTH-04

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §2, §4–5, §7–8, `docs/AUTH_AND_PERMISSIONS.md` §3.

## Goal
Login and invite landing pages, the session store, and guarded app layout.

## Scope
- `GET /me` endpoint if not yet present (`MeDto`), with shared schema.
- `session.svelte.ts` store: loads `/me`, exposes `user`, `isAdmin`, `refresh()`, `logout()`.
- `/login`: "Continue with Google" button (navigates to `/api/v1/auth/google/start`), shows friendly messages for `?error=` codes (`no_access`, `invite_invalid`, `email_mismatch`, `oauth_failed`). Message for `no_access` is generic: "This account doesn't have access. Ask an admin for an invite."
- `/invite/[token]`: calls `GET /auth/invites/:token`. Valid: shows who invited, the masked email, and "Continue with Google" (passes `invite`). Invalid: generic "invalid or expired" message. Handles `?error=email_mismatch` with the masked email hint.
- `(app)/+layout.ts`: guard. `401` → `/login?next=<path>`. Admin routes redirect non-admins.
- Logout from the user menu.
- Wire the user menu and avatar into the app shell from T004.

## Out of scope
Devices and profile (T016), admin UI (T017).

## Files you own
`apps/web/src/routes/login`, `routes/invite`, `routes/(app)/+layout*`, `lib/stores/session.svelte.ts`, `lib/features/auth/*`, `apps/api/src/routes/me.ts`.

## Acceptance criteria
- Unauthenticated navigation to any app route redirects to login and returns to the original path after sign-in.
- Pages are fully keyboard operable, errors announced via live region, axe clean.
- No flash of authenticated content before the guard resolves (show a skeleton).
- The token in the URL is never sent to analytics or logs. Set `Referrer-Policy: no-referrer` (already global) and avoid putting it in page titles.

## Tests
Component tests for the pages with mocked API. E2E-01 will cover the full flow in T072. Add a Playwright test for guard redirects now.
