# T064 — Calendar API

**Phase:** 5 · **Depends on:** T019, T020 · **Requirements:** CAL-01…CAL-05

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §6, `docs/API_SPEC.md` §12, `docs/AUTH_AND_PERMISSIONS.md` §6–7, `docs/NOTIFICATIONS_AND_EVENTS.md` §7.3.

## Goal
Internal calendar events with attendees, reminders and overlays.

## Scope
- Migration for `calendar_events`, `calendar_event_attendees`, `calendar_event_reminders`, `calendar_reminder_dispatches`.
- Shared schemas: `CreateEventInput`, `UpdateEventInput` (with `version`), `CalendarEventDto`, `CalendarQuery`, `OverlayItemDto`.
- `services/calendar.ts`:
  - create (personal forces `private`; project events: attendees must be project members; max 3 reminder offsets, default `[15]`; `ends_at >= starts_at`; `meeting_url` must be http(s));
  - update with `version` check, changes to `starts_at`/`ends_at`/`location`/`meeting_url`/attendees detected for notifications;
  - cancel (status `cancelled`), soft delete without notifying;
  - attendee response `PUT .../response` (attendees only);
  - range query `GET /calendar?from&to&projectId&include=` (≤ 62 days) using `scopedReadSql`, plus overlays computed from milestones due dates and the actor's assigned/own task due dates (respecting task visibility).
- Edit and cancel rights: creator or admin. Archived projects reject writes.
- Emit activity events: `event.created`, `event.updated` (only for the notifiable changes), `event.cancelled` (public project events) with payloads listing attendee ids for recipient resolution (T060). Private/personal events emit nothing project-visible.
- Timezone handling: store UTC ms plus the creator's IANA timezone; all-day events store day boundaries in that timezone.

## Out of scope
UI (T065), reminders dispatch (T066), recurrence, external sync.

## Files you own
`apps/api/src/services/calendar.ts`, `routes/calendar.ts`, calendar schemas and migration.

## Acceptance criteria
- Private and personal events never appear for others, in range queries, overlays or activity.
- Overlays never include private tasks of others or tasks in projects the actor can't access.
- A range over 62 days returns `422`.
- Changing only the description emits no `event.updated`. Changing the time does.
- Attendee who isn't a project member is rejected with `422`.

## Tests
Integration tests per rule, permission suite entries for events, overlay visibility tests.
