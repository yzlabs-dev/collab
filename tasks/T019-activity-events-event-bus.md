# T019 — Activity events and event bus

**Phase:** 1 · **Depends on:** T003, T005 · **Requirements:** NTF-05

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §1–3, `docs/DATA_MODEL.md` §7 (`activity_events`).

## Goal
The foundation every feature uses to record "something happened": the table, the emit helper, and a queue consumer skeleton. Notifications themselves come in T060.

## Scope
- Migration for `activity_events` (with `processed_at INTEGER NULL` added as noted in §2 of the notifications doc).
- Shared schemas: `ActivityEventType` (string union of the catalog in §3), `ActivityEventDto`, payload schemas per type (small Zod objects).
- `services/activity.ts`: `emitActivity(env, ctx, event)` returns a **prepared insert statement** so callers can include it in their `db.batch()`, plus a `flushActivity(env, ids)` that enqueues `{ activityEventId }` to `Q_EVENTS` after the batch commits. Provide a convenience `withActivity(db, statements, events)` that runs both.
- Enforce the audience rules: `audience = 'project'` events must not include private content (a unit-tested guard that rejects payloads with fields not allow-listed for the type). `user` audience requires `audience_user_id`.
- `queues/events.ts`: consumer skeleton that loads the activity event and calls a pluggable `handlers` array (empty now; T060 registers the notification handler). Idempotent: marks `processed_at` after all handlers succeed. Retries on failure.
- A cron job (hourly, in `cron/`) that re-enqueues activity events older than 5 minutes with `processed_at IS NULL` (cap 100 per run).
- Read API is **not** part of this task (T067).

## Out of scope
Notification rows, delivery, feed UI.

## Files you own
`apps/api/src/services/activity.ts`, `queues/events.ts`, `cron/activity-retry.ts`, shared activity schemas, the migration.

## Acceptance criteria
- A service can emit an event inside its own `db.batch()` and the event row commits atomically with the mutation.
- Enqueue happens only after a successful batch.
- Payload guard rejects a `project`-audience event containing a field not in the allow-list.
- Reprocessing the same event does not run handlers twice (processed marker).

## Tests
Unit tests for the payload guard and type catalog. Integration tests for atomic emit + enqueue, consumer idempotency, and the retry cron.
