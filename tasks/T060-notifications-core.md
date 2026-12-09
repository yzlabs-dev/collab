# T060 — Notifications core

**Phase:** 5 · **Depends on:** T019, T041 · **Requirements:** NTF-01, NTF-04 (rules side), NTF-06

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §2–5, §8, §10, `docs/DATA_MODEL.md` §7, `docs/API_SPEC.md` §14, `docs/REALTIME_CHAT.md` §4 (notification frames).

## Goal
Turn activity events into notifications, deliver them in-app in real time, and expose the notification API. Push and email are separate tasks.

## Scope
- Migration for `notifications`, `notification_preferences`, `project_mutes`.
- Shared: `NotificationType` union (§4), `NotificationDto`, default preference table (`defaultPrefs[type] = { inApp, push, email, critical }`), preference schemas.
- `services/notifications/rules.ts`: a registry mapping activity event types to recipient resolvers (pure functions of event + DB state) for every row in the §4 table. Each returns `{ userId, type, title, body, url, dedupeKey, critical }[]`.
- `services/notifications/pipeline.ts`: the events-queue handler (registered in T019's `handlers` array). Applies recipient checks in order: active user, not the actor, still can read the entity (policy), effective preferences, project mute and its exceptions, channel mute. Inserts rows idempotently by `dedupe_key`. DM collapsing per §4. Sets `escalation_due_at` for critical types when email preference is on. Calls `UserDO.notify`.
- `UserDO.notify(notificationDto)` sends `notification.created` to live sockets. `notification.updated` frames on read/ack.
- Push hook: after insert, call `schedulePush(notification)` — an interface with a no-op default that T061 implements. Decision logic (active-client check) lives in T061.
- Implement `onChannelRead` (from T049): mark the user's unread `mention`/`dm` notifications for messages at or before the read pointer as read.
- Routes: `GET /notifications` (+ `unread`), `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `POST /notifications/:id/ack`, `GET/PUT /notification-preferences`, `PUT/DELETE /projects/:id/mute`.
- Preferences API returns the full list with defaults filled in. Invalid types rejected.
- Retention: add a daily cron deleting notifications older than 180 days.

## Out of scope
Web push (T061), email (T062), UI (T063), calendar and reminder events (T066, T047 emit events that this pipeline already handles).

## Files you own
`apps/api/src/services/notifications/*`, `routes/notifications.ts`, `cron/notifications-retention.ts`, schemas and migration.

## Acceptance criteria
- Every type in §4 has resolver tests covering actor exclusion, access re-check, preferences on/off, project mute and the exceptions list.
- Re-processing an activity event creates no duplicate notifications.
- Consecutive unread DMs in one channel collapse into one notification.
- A user who lost access to the entity between emit and consume gets no notification and no error.
- Notifications are only ever readable by their owner (`404` otherwise).

## Tests
Unit tests for resolvers (largest test file in the project). Integration tests for the pipeline and endpoints. Permission suite entries for notifications.
