# T065 — Calendar UI

**Phase:** 5 · **Depends on:** T025, T064 · **Requirements:** CAL-01…CAL-04

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.10, §10, `docs/API_SPEC.md` §12.

## Goal
Month, week and agenda calendar views with event create/edit and responses.

## Scope
- Routes `/calendar` (all my calendars, `?event=<id>`) and `/projects/[id]/calendar`. Project filter select on `/calendar`.
- Custom components (no heavy calendar library): MonthGrid, WeekTimeGrid (overlapping events laid out in columns), Agenda list. Today/prev/next controls. Range fetched per visible window.
- Items: calendar events (solid), milestone due dates and my task due dates (outlined, read-only, icon + text label), cancelled events struck through with a "Cancelled" label.
- Create/edit dialog: title, scope (project/personal), start/end with date and time inputs and visible timezone, all-day, location, meeting link (validated), attendees (project members), reminder offsets (default 15 min, up to 3), description. Conflict banner on `409 version_conflict`.
- Event popover/panel: details, attendees with responses, "Join meeting" button, accept/decline for attendees, edit/cancel for creator and admin with confirmation.
- Keyboard: grid navigation with arrow keys, `Enter` opens, `Esc` closes. The Agenda view is the screen-reader-friendly default on small screens.
- Fill the Home "today's events" slot (T029 placeholder) and the project overview "upcoming events".

## Out of scope
Recurrence, drag-to-create or drag-to-resize (optional SHOULD later), external sync.

## Files you own
`apps/web/src/routes/(app)/calendar/**`, `routes/(app)/projects/[id]/calendar/**`, `lib/features/calendar/*`.

## Acceptance criteria
- Times display in the user's timezone with the event timezone available on hover/detail.
- DST-boundary events render at the correct local times (test with fixtures).
- All three views are keyboard operable, axe clean, with accessible names that include date, time and title.
- Overlays are visually and textually distinct from events.

## Tests
Component tests for layout algorithms (overlapping events) and DST cases. Playwright: E2E-08.
