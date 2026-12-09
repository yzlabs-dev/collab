# T062 — Critical email escalation

**Phase:** 5 · **Depends on:** T012, T060 · **Requirements:** NTF-03

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §6, `docs/DECISIONS.md` F12, D26, D27, `docs/DATA_MODEL.md` §7.

## Goal
Email only the critical notifications that are still unseen after a delay, as a single digest per user.

## Scope
- `cron/escalation.ts` (every minute): select notifications with `critical = 1`, `escalation_due_at <= now`, `read_at IS NULL`, `acknowledged_at IS NULL`, `email_sent_at IS NULL`. Group by user, re-check the user's `email` preference and active status, enqueue **one** `critical_digest` job per user (cap 10 ids, mention the overflow count).
- Register the `critical_digest` handler in the email consumer (T012): re-check each notification is still unread, render, send, write `email_log`, set `email_sent_at` on included notifications. If all became read in the meantime, send nothing.
- Digest template: subject for one item `[{APP_NAME}] {title}`, for several `[{APP_NAME}] {n} important notifications waiting`; plain text + HTML; each item with deep link (`APP_ORIGIN` + path); footer link to notification settings. From/Reply-To per D27. No tracking, no content beyond what push would show.
- Escalation timing from `ESCALATION_DELAY_MINUTES` (default 10), applied when the notification is created (T060 sets `escalation_due_at`; verify and add a test).
- Clearing rules: read, ack, preference turned off, or user disabled → skipped. Reading a channel past a mention clears escalation (T060 `onChannelRead`).
- Cron safety: if the job runs twice, no second email (guarded by `email_sent_at` set when the job is enqueued or by a unique `email_log` key; choose and document one approach that is race-safe).

## Out of scope
Invite emails (T012/T013), preferences UI (T063).

## Files you own
`apps/api/src/cron/escalation.ts`, `lib/email/templates/criticalDigest.ts`, digest handler in `queues/email.ts`.

## Acceptance criteria
- Three unread critical notifications for one user at the same sweep → one email.
- A notification read at minute 9 produces no email at minute 10.
- Turning the email preference off before the sweep suppresses it.
- Provider failure retries and eventually records `failed` without re-sending duplicates when it later succeeds.
- Invites and digests never share templates or logic paths that could leak tokens.

## Tests
Cron and consumer integration tests with the fake provider and injected clock for each criterion.
