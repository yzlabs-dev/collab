# T066 — Event reminders and notifications

**Phase:** 5 · **Depends on:** T060, T064 · **Requirements:** CAL-04, NTF-06

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §4, §7.2–7.3, `docs/DATA_MODEL.md` §6.

## Goal
Attendees get notified about event invites, changes, cancellations, and get reminders before start.

## Scope
- Register the notification resolvers for `event.created` → `event.invited`, `event.updated` → `event.updated`/`event.invited` (for newly added attendees), `event.cancelled` → `event.cancelled`. Recipients are attendees except the actor. Resolvers live in the T060 registry (one file `rules/events.ts` plus one registry line).
- `cron/eventReminders.ts` (every minute): for scheduled, non-deleted events with `starts_at` within the next 7 days and each configured offset where `starts_at - offset*60000 <= now` and `now < starts_at`: for every attendee who hasn't declined and has no dispatch row for `(event, user, offset, starts_at)`, insert the dispatch row and emit `event.reminder` in one batch. Late reminders (cron downtime) are still sent if the event hasn't started. Skip cancelled events.
- `event.reminder` notifications are critical (email escalation eligible) with deep link `/calendar?event=<id>`. Title like "Starts in 15 minutes: <title>" (compute from the offset).
- Changing `starts_at` re-arms reminders automatically (snapshot in the key).
- Attendee decline after dispatch doesn't retract existing notifications.

## Out of scope
Calendar UI, recurrence.

## Files you own
`apps/api/src/cron/eventReminders.ts`, `services/notifications/rules/events.ts`.

## Acceptance criteria
- Running the cron repeatedly never double-sends.
- A reminder offset passed while an event was created late (e.g. event in 5 minutes with a 15-minute reminder) still fires once.
- Cancelled or already-started events fire nothing.
- Private/personal events notify only their attendee set (the creator for personal events, if they asked for reminders).
- A user without access to the event (removed from the project) gets nothing.

## Tests
Cron tests with an injected clock for each criterion. Resolver unit tests. Integration test for end-to-end event → notification → escalation eligibility.
