# T002 — Shared package foundations

**Phase:** 0 · **Depends on:** T001 · **Requirements:** NFR-03, NFR-06

## Read first
`AGENTS.md`, `docs/ARCHITECTURE.md` §9, `docs/API_SPEC.md` §1.

## Goal
`@collab/shared` exposes the primitives every other task imports: constants, ids, errors, pagination and common schemas.

## Scope
`packages/shared/src/`:
- `constants.ts`: `APP_NAME = 'collab'`, `MAX_UPLOAD_BYTES = 25 * 1024 * 1024`, `INVITE_TTL_MS` (7 days), `SESSION_TTL_MS` (30 days), `SESSION_ABSOLUTE_CAP_MS` (180 days), `MESSAGE_MAX_CHARS = 4000`, role/status/priority/visibility/channel-kind enums as Zod enums + TS types.
- `ids.ts`: `Ulid` Zod schema, `isUlid()`, and a **monotonic** ULID factory interface `IdGenerator` (implementation takes a clock and an RNG so tests can inject them).
- `errors.ts`: `ErrorCode` enum (all codes in `API_SPEC.md` §1 including conflict reasons), `AppErrorShape` Zod schema, `AppError` class (`code`, `status`, `message`, `details`).
- `pagination.ts`: `PageQuery` (`limit` default 50, max 100, `cursor`) and `Page<T>` helper schema `{ items, nextCursor }`.
- `schemas/common.ts`: `UserSummaryDto`, `Email` (trim + lowercase + email), `DateOnly` (`YYYY-MM-DD`), `UnixMs`.
- `time.ts`: helpers for `now()` injection, date-only parsing and validation.
- `fractional-index.ts`: `positionBetween(a: string | null, b: string | null): string` for ordering (implement or wrap a small, well-tested approach. Justify any dependency).
- `index.ts` barrel with subpath exports (`@collab/shared/schemas`, etc. if useful).

## Out of scope
Resource-specific schemas (added by their tasks), WS protocol, command registry.

## Files you own
Everything under `packages/shared/` created here.

## Acceptance criteria
- Pure TypeScript with Zod as the only runtime dependency (plus an optional tiny ULID/fractional-index helper if justified).
- Works in Workers and in the browser (no Node APIs).
- `positionBetween` always returns a string strictly between its inputs, supports `null` bounds, and is stable under 1,000 repeated inserts in the same gap.
- Monotonic ID generator returns strictly increasing ids within the same millisecond.

## Tests
Unit tests for ULID monotonicity, `Email`/`DateOnly` parsing, `AppError` serialization, fractional index property tests (random insertion order stays sorted).
