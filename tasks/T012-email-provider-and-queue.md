# T012 — Email provider and email queue

**Phase:** 1 · **Depends on:** T003, T005 · **Requirements:** AUTH-02

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §6.4, `docs/DATA_MODEL.md` §7 (`email_log`), `docs/DECISIONS.md` D27, O11.

## Goal
A provider-agnostic email sender, the `Q_EMAIL` consumer, and the invite email template.

## Scope
- `lib/email/provider.ts`: `EmailProvider` interface `{ send(msg): Promise<{ providerMessageId }> }`. Implementation for Resend over `fetch` (no heavy SDK). A `FakeEmailProvider` for tests that records messages.
- `lib/email/templates/`: `invite` (subject, text, HTML) and a `base` layout. Placeholders: `APP_NAME`, invite link, inviter name, expiry date. Plain, accessible HTML, no tracking pixels.
- `queues/email.ts`: consumer for `Q_EMAIL` handling job types `invite` and (later, T062) `critical_digest`. Writes `email_log` (create the table in a new migration), retries on failure via queue retry, marks `failed` after max attempts. Handler registry so T062 adds one entry.
- Sender: `"{APP_NAME}" <EMAIL_FROM>` with `Reply-To: EMAIL_REPLY_TO`.
- `enqueueEmail(env, job)` helper.
- The provider is chosen from config. Tests and local dev default to the fake or a console logger when `RESEND_API_KEY` is absent in non-production.

## Out of scope
Invite creation endpoints (T013), digests (T062), DNS setup (T073).

## Files you own
`apps/api/src/lib/email/*`, `apps/api/src/queues/email.ts`, the `email_log` migration.

## Acceptance criteria
- Invite job renders correct link `APP_ORIGIN/invite/<token>`, From and Reply-To per config.
- Provider failure → retry → eventually `email_log.status = 'failed'` with an error string that contains no token.
- Raw invite tokens never appear in logs or `email_log`.
- Swapping the provider requires changing only the factory.

## Tests
Unit tests for templates. Integration tests for the consumer using the fake provider: success, transient failure retry, permanent failure.
