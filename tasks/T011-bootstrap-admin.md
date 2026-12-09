# T011 — Bootstrap admin

**Phase:** 1 · **Depends on:** T005 · **Requirements:** AUTH-07

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §2, §4.2, `docs/DECISIONS.md` F1, O12.

## Goal
On first deploy, the first admin exists (from `BOOTSTRAP_ADMIN_EMAIL`) and can sign in with Google. `#general` workspace channel exists.

## Scope
- `services/bootstrap.ts` with `ensureBootstrap(env)`: if there are zero users, insert one `admin` user with the normalized email from `BOOTSTRAP_ADMIN_EMAIL` (name = email local part until Google profile updates it) and create the workspace channel `#general` plus the admin's `channel_members` row. Idempotent and safe to run concurrently (use unique constraints, handle conflicts).
- Needs the `channels` and `channel_members` tables. Add them via a new migration containing **only** these two tables (the rest of the chat tables come in T040, which must extend, not recreate).
- Trigger: lazily on the first request that needs auth (cheap check cached per isolate with a "bootstrapped" flag), and via `wrangler` script `pnpm bootstrap:local` for local dev.
- Never creates a second admin. Never runs when users exist.

## Out of scope
Sign-in itself (T014), invite acceptance joining `#general` (T014 uses a shared helper from here: export `joinWorkspaceGeneral(db, userId)`).

## Files you own
`apps/api/src/services/bootstrap.ts`, the new migration, `scripts/bootstrap-local.ts`.

## Acceptance criteria
- Empty DB + env var → one admin and `#general` after the first request.
- Re-running or concurrent runs create no duplicates.
- Missing or invalid `BOOTSTRAP_ADMIN_EMAIL` with zero users fails with a clear startup error on auth routes, not a crash loop.

## Tests
Integration tests: empty DB, existing users, concurrent calls, invalid email.
