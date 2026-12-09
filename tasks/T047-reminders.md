# T047 — Reminders

**Phase:** 4 · **Depends on:** T045, T060 · **Requirements:** CHAT-05, NTF-03 (source side)

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §7 (`/remind`), `docs/NOTIFICATIONS_AND_EVENTS.md` §4, §7.1, `docs/DATA_MODEL.md` §5 (reminders), `docs/API_SPEC.md` §11.

## Goal
`/remind` command, reminder management, and per-minute dispatch.

## Scope
- Migration for `reminders`.
- Shared: `/remind` definition and a deterministic time parser: `in <n><m|h|d|w>`, `at HH:MM` (next occurrence), `tomorrow [HH:MM]` (default 09:00), `on YYYY-MM-DD [HH:MM]`. Resolved in the user's timezone. Reject past times and anything beyond one year. Only `me` is supported.
- Handler creates the reminder linked to the source channel and message (if any) and returns an **ephemeral** confirmation ("Reminder set for Thu 15:00").
- REST: `GET /reminders`, `POST /reminders` (for the UI), `DELETE /reminders/:id`, `POST /reminders/:id/ack`.
- `cron/reminders.ts` (every minute): select due `pending` reminders (limit 100), in one batch mark `sent` and emit the `reminder.due` activity event. Idempotent if run twice. The T060 handler turns it into a critical notification.
- `ack` sets `acknowledged_at` on the reminder and the related notification (clears escalation).
- Web: `/me/reminders` page (list pending and past, cancel, create with a datetime input and text), ephemeral confirmation rendering in chat, "Done" action on reminder notifications (wired in T063).

## Out of scope
Reminding other people, snooze, recurring reminders.

## Files you own
`packages/shared/src/commands/remind.ts`, `apps/api/src/services/{reminders,commands/remind}.ts`, `routes/reminders.ts`, `cron/reminders.ts`, `apps/web/src/routes/(app)/me/reminders/**`.

## Acceptance criteria
- Parser unit tests cover every grammar form, DST boundaries (use a timezone with DST), invalid inputs, and past times.
- Running the cron twice dispatches once.
- A reminder due while the user is offline is delivered when the cron runs (the notification exists on next login).
- Users only see and manage their own reminders (`404` otherwise).

## Tests
Parser and cron unit tests with an injected clock. Integration tests for endpoints and permissions. Playwright: E2E-06.
