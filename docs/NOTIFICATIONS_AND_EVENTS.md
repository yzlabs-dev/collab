# Notifications and Events

Covers NTF-01…NTF-06 and the reminder and calendar delivery paths.

## 1. Three different things named "event"

| Term | What it is | Stored in |
|---|---|---|
| **Calendar event** | A meeting or deadline on the calendar. Called "event" in the product UI and `/calendar/events` API | `calendar_events` |
| **Activity event** | An internal record that something happened ("task created"). Feeds the activity feed and the notification pipeline | `activity_events` |
| **Notification** | A message addressed to one user, delivered in-app, by push and sometimes by email | `notifications` |

Code and docs must never use bare "event" for activity events. Use `activity event` / `ActivityEvent`.

## 2. Pipeline

```mermaid
flowchart LR
  S[Service mutation] -->|emitActivity| AE[(activity_events)]
  S -->|enqueue id| QE[[Q_EVENTS]]
  QE --> C[Notification consumer]
  C -->|rules + prefs + access re-check| N[(notifications)]
  N --> U[UserDO.notify]
  U -->|live socket| WS[notification.created]
  C -->|no active client and push enabled| QP[[Q_PUSH]]
  QP --> P[Web Push sender]
  CR[Cron: every minute] -->|critical, unread after delay| QM[[Q_EMAIL]]
  QM --> M[Email provider]
```

1. A service performs a mutation and calls `emitActivity(env, ctx, event)`. The helper inserts the `activity_events` row **in the same `db.batch()` as the mutation** and, after the batch succeeds, sends `{ activityEventId }` to `Q_EVENTS`.
2. The consumer loads the activity event, resolves recipients (§4), writes `notifications` rows (idempotent via `dedupe_key`), and tells each recipient's `UserDO`.
3. Push decision per recipient (§5).
4. A per-minute cron sweeps critical notifications whose `escalation_due_at` has passed and which are still unread and unacknowledged, and enqueues email (§6).

Failure handling: consumers are idempotent. The queue retries with backoff. After max retries the message goes to a dead-letter queue (`Q_EVENTS_DLQ`) or, if not configured, is logged with the activity event id. A nightly job lists activity events older than 1 hour that have no processed marker. (Add `processed_at` to `activity_events` if needed. Record the schema change in a new migration.)

## 3. Activity event catalog

`audience`: `project` (visible to project members, never contains private content), `user` (one user), `admins`.

| Type | Trigger | Entity | Audience | Payload (no private content) |
|---|---|---|---|---|
| `project.created` | Admin creates | project | `project` | name |
| `project.archived` / `project.unarchived` | Admin | project | `project` | |
| `project.member_added` / `project.member_removed` | Admin | project | `project` | userId |
| `milestone.created` / `milestone.completed` | Member | milestone | `project` | title |
| `task.created` | Public task created | task | `project` | title, assigneeId? |
| `task.assigned` | Assignee set or changed | task | `project` | assigneeId |
| `task.status_changed` | Status change | task | `project` | from, to |
| `task.commented` | Comment added | task | `project` | commentId |
| `note.created` / `note.updated` | Public note | note | `project` | title |
| `document.uploaded` | Public document | document | `project` | name |
| `event.created` / `event.updated` / `event.cancelled` | Public calendar event | calendar event | `project` | title, startsAt |
| `channel.created` | Project channel created | channel | `project` | name |
| `invite.created` / `invite.accepted` / `invite.revoked` | Admin / invitee | invite | `admins` | email (masked in UI) |
| `user.role_changed` / `user.disabled` / `user.enabled` | Admin | user | `admins` | |
| `message.mention` | Message with `<@user>` or `<@all>` | message | `user` (per recipient) | channelId, messageId |
| `dm.message` | Message in a DM | message | `user` (recipient) | channelId, messageId |
| `reminder.due` | Cron | reminder | `user` | |
| `event.reminder` | Cron | calendar event | `user` | offsetMinutes |

Rules:

- **Private and personal items emit no `project` audience events.** Creating or editing a private task, note, document or personal event may emit a `user`-audience event for the author's personal feed, or nothing. Never leak titles to project members.
- Chat messages are **not** activity events except mention and DM events. Normal channel traffic is too noisy and is covered by unread counts.
- Payloads stay small (under 1 KB). They hold ids and short labels so the feed can render without extra queries. The feed resolves current titles with the viewer's permissions.

## 4. Notification types and recipient rules

`Critical` means eligible for email escalation (§6). Push defaults assume the user has no active client.

| Type | Source activity event | Recipients | Critical | Default in-app | Default push |
|---|---|---|---|---|---|
| `mention` | `message.mention`, `task.commented` with a mention | The mentioned user. For `@all`, every other channel member | **yes** | on | on |
| `dm` | `dm.message` | The other DM participant | no | on | on |
| `task.assigned` | `task.assigned` | The new assignee, if not the actor | no | on | on |
| `task.commented` | `task.commented` | Task author and assignee, not the actor, not already notified by a mention | no | on | off |
| `task.status_changed` | `task.status_changed` | Task author and assignee, not the actor | no | on | off |
| `milestone.completed` | `milestone.completed` | All project members except the actor | no | on | off |
| `project.member_added` | `project.member_added` | The added user | no | on | on |
| `event.invited` | `event.created` | Attendees except the creator | no | on | on |
| `event.updated` | `event.updated` (time, location or link changed) | Attendees except the actor | no | on | on |
| `event.cancelled` | `event.cancelled` | Attendees except the actor | no | on | on |
| `event.reminder` | `event.reminder` | Each attendee who has not declined | **yes** | on | on |
| `reminder.due` | `reminder.due` | The reminder owner | **yes** | on | on |
| `invite.accepted` | `invite.accepted` | The admin who invited | no | on | on |

Notes:

- Invites to **new** people are not notifications. They are direct emails (§6.3).
- `task.due_soon` is **SHOULD**, not MVP. If implemented, a cron emits one notification per assignee per task when it becomes due within 24 hours, `dedupe_key = task.due_soon:<taskId>:<dueDate>`, non-critical, push on.

### Recipient resolution checks (all must pass, evaluated at consume time)

1. Recipient is an `active` user and not the actor.
2. Recipient can still read the entity (re-run the policy). If not, drop silently.
3. Recipient's preference for the type allows the channel (`in_app` / `push` / `email`). Defaults apply when no row exists.
4. Project mute: a muted project suppresses `push` and `email`, and the in-app notification is still created but not counted toward the badge. **Exceptions that ignore mutes:** `mention`, `event.reminder`, `reminder.due`, `dm`.
5. Channel mute: suppresses `@all` push only (§5 of `REALTIME_CHAT.md`).

### Deduplication

`notifications.dedupe_key` is unique per user. Keys:

| Type | Key |
|---|---|
| `mention` | `mention:<messageId or commentId>` |
| `dm` | `dm:<messageId>` |
| `task.assigned` | `task.assigned:<taskId>:<assigneeId>:<taskVersion>` |
| `task.status_changed` | `task.status_changed:<taskId>:<taskVersion>` |
| `event.*` | `event.<kind>:<eventId>:<eventVersion>` |
| `event.reminder` | `event.reminder:<eventId>:<offset>:<startsAt>` |
| `reminder.due` | `reminder.due:<reminderId>` |

### Collapsing DMs

If the recipient already has an **unread** `dm` notification for the same channel, update that notification's body and `created_at` instead of creating a new row (use `dedupe_key = dm:<channelId>:unread`). This prevents a burst of DMs from creating dozens of rows. Push uses the same `tag`, so devices replace rather than stack.

## 5. Delivery

### 5.1 In-app

`UserDO.notify(notification)` sends `notification.created` to every live socket. The badge count comes from `GET /notifications/unread-count` and updates from WS frames.

### 5.2 Web Push

Decision for each recipient with `push = on`:

- If `UserDO.hasActiveClient()` is true (any socket reported `active` within the last 60 s) → **no push**. The user is looking at the app.
- Otherwise enqueue `Q_PUSH` `{ notificationId, userId }`.

The push sender:

1. Loads the user's non-disabled `push_subscriptions`.
2. For each, builds the payload and sends using the Web Push protocol: VAPID (JWT signed with `VAPID_PRIVATE_KEY`, `sub` = `VAPID_SUBJECT`), payload encrypted per RFC 8291 (aes128gcm). Use WebCrypto only (no Node crypto). Pick a library that runs on Workers or implement it. Verify before choosing.
3. Handling results: `201` → set `last_success_at`, reset `failure_count`, set `notifications.push_sent_at`. `404` or `410` → mark the subscription `disabled_at`. `429` or `5xx` → throw so the queue retries with backoff. Other `4xx` → increment `failure_count`, disable after 5.

Payload (JSON, kept small):

```json
{ "v": 1, "id": "<notificationId>", "title": "...", "body": "...", "url": "/projects/..", "tag": "<type>:<groupKey>", "type": "mention" }
```

Privacy: push bodies are truncated to 120 characters. They contain only content the recipient can already read.

Service worker (`apps/web/src/service-worker.ts`):

- `push` → show the notification (`title`, `body`, `icon`, `badge`, `tag`, `data.url`). If any client window is visible and focused, skip showing the system notification and let the in-app UI handle it.
- `notificationclick` → close, focus an existing window and navigate to `data.url`, or open one. The app marks the notification read on arrival.
- `pushsubscriptionchange` → re-subscribe and POST the new subscription.

Client subscription flow: after login, if the user has not decided, show an in-app prompt (never an unsolicited browser permission dialog) in settings and on first meaningful interaction. Call `Notification.requestPermission()` only from a click. On iOS/iPadOS, push works only for the installed home-screen PWA (16.4+). Show an install hint there.

### 5.3 Badge

Where supported, call `navigator.setAppBadge(unreadCount)` and clear it when zero.

## 6. Critical email escalation

### 6.1 Eligibility

A notification is critical if its type is `mention`, `event.reminder`, or `reminder.due`. When created for a recipient whose `email` preference is on (default on), set `escalation_due_at = created_at + ESCALATION_DELAY_MINUTES` (default 10).

### 6.2 What clears an escalation

Any of the following before the email is sent:

- `read_at` set: the user opened the notification, opened its deep link, or read past it (for mentions, `last_read_message_id` reaching the message marks the matching notification read).
- `acknowledged_at` set (the "Done" or "Dismiss" action on reminders and event reminders).
- The notification is deleted, or the user's `email` preference is turned off.

### 6.3 Sweep

Every minute the cron runs:

```sql
SELECT * FROM notifications
WHERE critical = 1 AND escalation_due_at <= :now
  AND read_at IS NULL AND acknowledged_at IS NULL AND email_sent_at IS NULL;
```

Group by user. For each user, enqueue **one** `Q_EMAIL` job `critical_digest` containing the notification ids (cap 10; mention how many more). When the job runs it re-checks each notification is still unread, sends one email, writes `email_log`, and sets `email_sent_at` on each included notification. If the provider fails, the queue retries. After max retries mark the `email_log` row `failed`.

The cron approach is primary so that correctness does not depend on queue delay limits.

### 6.4 Email details

- From: `"{APP_NAME}" <EMAIL_FROM>` (`notifications@<your-domain>`). Reply-To: `EMAIL_REPLY_TO` (the admin's address) (D27).
- To: the user's account email.
- Subject for one item: `[{APP_NAME}] {title}`. For several: `[{APP_NAME}] {n} important notifications waiting`.
- Plain text part and HTML part. Each item links to its deep link. A footer link goes to notification settings.
- No tracking pixels. No private content beyond what the push body would show.
- **Invites** use the `invite` template, are sent immediately through `Q_EMAIL`, ignore preferences, and are logged in `email_log`. The admin UI shows the latest send status.
- DNS for the sending domain (SPF, DKIM, DMARC) is configured in `T073`.

## 7. Calendar and reminder dispatch

### 7.1 User reminders (`/remind`)

Per-minute cron: `SELECT … FROM reminders WHERE status = 'pending' AND remind_at <= :now LIMIT 100`. For each, in one batch set `status = 'sent'`, `sent_at`, and emit `reminder.due`. The notification links to the source message if it exists, else `/reminders`. "Done" calls `POST /reminders/:id/ack`, which sets `acknowledged_at` on both the reminder and its notification.

### 7.2 Calendar event reminders

Per-minute cron: for each scheduled event with `starts_at` in the next 7 days and each configured offset, if `starts_at - offset*60000 <= now` and there is no `calendar_reminder_dispatches` row for `(event, user, offset, starts_at)`, then for every attendee who has not declined, insert the dispatch row and emit `event.reminder`. Late reminders (cron downtime) are still sent if the event has not started yet. If the event has already started, skip.

Changing `starts_at` naturally re-arms reminders because the snapshot is part of the key.

### 7.3 Event change notifications

- Created → `event.invited` to attendees.
- Updated → `event.updated` only when `starts_at`, `ends_at`, `location`, `meeting_url` or the attendee set changes. Added attendees get `event.invited`. Removed attendees get nothing.
- Cancelled → `event.cancelled` to attendees. Pending reminders are suppressed because the event status is no longer `scheduled`.

## 8. Preferences (NTF-04)

`notification_preferences` rows are created lazily. The effective value is the row if present, else the default from §4. Valid `type` values are the notification types in §4.

| Setting | Behavior |
|---|---|
| `in_app` | Create the notification row. Off means the type is not recorded for that user |
| `push` | Allow web push for that type |
| `email` | Allow escalation email. Only meaningful for critical types. The UI hides it for others |

`PUT /projects/:id/mute` toggles project mute. The settings UI groups types: Chat, Tasks, Calendar, Reminders, Admin.

## 9. Activity feed (NTF-05)

- `GET /projects/:id/activity` returns `audience = 'project'` events for that project, newest first, cursor-paginated. Requires project access.
- `GET /activity` returns the union of: `project` events for every project the actor can access, `user` events where `audience_user_id` is the actor, and, for admins, `admins` events.
- Never return an event whose entity the viewer cannot read when the payload would reveal its title. Resolve titles at read time through the policy and show a generic line otherwise.
- UI renders each type with an icon, one sentence, actor, relative time, and a link.

## 10. Deep links

| Type | URL |
|---|---|
| `mention`, `dm` | `/chat/<channelId>?around=<messageId>` (or the task page for comment mentions) |
| `task.*` | `/projects/<projectId>/tasks/<taskId>` (personal: `/me/tasks/<taskId>`) |
| `milestone.completed` | `/projects/<projectId>/milestones` |
| `project.member_added` | `/projects/<projectId>` |
| `event.*` | `/calendar?event=<eventId>` |
| `reminder.due` | the source message, else `/me/reminders` |
| `invite.accepted` | `/admin/members` |

Deep links are stored as in-app paths on the notification, never absolute URLs.

## 11. Testing hooks

- The consumer is a pure function of `(activityEvent, db state, prefs)` plus side-effect adapters (`UserDO`, `Q_PUSH`). Unit-test recipient resolution without queues.
- Provide fakes for the push gateway and the email provider. No test may call real services.
- Required cases are in `TESTING_AND_CI.md` §6.
