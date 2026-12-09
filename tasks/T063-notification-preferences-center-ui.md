# T063 — Notification preferences and center UI

**Phase:** 5 · **Depends on:** T015, T060, T061 · **Requirements:** NTF-01, NTF-04

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.11, §9, §10, `docs/NOTIFICATIONS_AND_EVENTS.md` §5, §8, `docs/API_SPEC.md` §14.

## Goal
The in-app notification center, settings and push enablement UX.

## Scope
- `notifications` store: initial load, live updates from WS frames, unread count, app badge update where supported.
- Top-bar bell with count (text alternative "N unread notifications"), dropdown with the latest 10, "Mark all read", link to `/notifications`.
- `/notifications` page: All/Unread filter, cursor pagination, mark read on click, **Done/Dismiss** action for reminder-type notifications (calls ack), deep-link navigation.
- `/settings/notifications`:
  - matrix of types grouped (Chat, Tasks, Calendar, Reminders, Admin) with switches for in-app, push, and email (email only on critical types);
  - per-project mute list with toggles;
  - "Enable push on this device" control showing state (unsupported, needs install on iOS with instructions, denied with help text, enabled) and a "Send test notification" button (T061 endpoint);
  - list of this account's subscribed devices with remove.
- Opening a deep link from a notification marks it read.
- Toasts for new in-app notifications when the user is active (respect a "quiet toasts" setting stored in local storage), announced politely.

## Out of scope
Email content, push internals.

## Files you own
`apps/web/src/lib/stores/notifications.svelte.ts`, `lib/features/notifications/*`, `routes/(app)/notifications/**`, `routes/(app)/settings/notifications/**`.

## Acceptance criteria
- Preference changes persist and are reflected by the API defaults endpoint.
- Count and list stay correct across two open tabs (via WS).
- Push permission is requested only from a click. Denied/unsupported states explain what to do.
- All controls labeled, keyboard operable, axe clean.

## Tests
Component tests for the matrix and bell. Playwright: notification appears live and can be marked read; preferences round trip.
