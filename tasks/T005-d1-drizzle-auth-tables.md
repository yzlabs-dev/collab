# T005 — D1, Drizzle and auth tables

**Phase:** 0 · **Depends on:** T003 · **Requirements:** AUTH-01

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §1–2, `docs/TESTING_AND_CI.md` §9.

## Goal
Database access layer, migration workflow, and the identity tables (`users`, `oauth_identities`, `invites`, `sessions`).

## Scope
- Drizzle ORM set up for D1 in `apps/api/src/db/` (`client.ts` factory from `env.DB`, `schema.ts`).
- Tables exactly as `DATA_MODEL.md` §2, including the partial unique index on open invites. Use a hand-written SQL migration file for anything Drizzle cannot express (CHECK constraints, partial indexes).
- `drizzle.config.ts`, scripts `db:generate` and `db:migrate:local`, migrations in `apps/api/drizzle/` with timestamp-prefixed names.
- A typed helper `batch(db, statements)` wrapper for atomic multi-statement writes, plus a note in code about D1's lack of interactive transactions.
- Test factories skeleton in `apps/api/test/factories/` (`makeUser`) and a test helper that applies migrations to a fresh D1 per test file.
- Verify (and record in the PR) whether D1 enforces foreign keys in the local test environment, and adapt tests accordingly.

## Out of scope
All other tables (added by their tasks as new migrations). Auth logic.

## Files you own
`apps/api/src/db/*`, `apps/api/drizzle/*`, `apps/api/drizzle.config.ts`, `apps/api/test/factories/*`, `apps/api/test/helpers/db.ts`.

## Acceptance criteria
- Migrations apply on an empty database and are idempotent through the migration tracker.
- `invites` rejects a second open invite for the same email and allows one after the first is revoked or accepted.
- `users.email` uniqueness is case-insensitive in practice because emails are stored lowercase. Add a service-level normalizer (`normalizeEmail`) used by all writers.
- CHECK constraints reject invalid `role` and `status` values.

## Tests
Integration tests for each constraint above using the factories.
