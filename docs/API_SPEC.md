# API Specification

Base path: `/api/v1`. JSON in, JSON out unless noted. Zod schemas live in `packages/shared/src/schemas/*`, are named as shown below, and drive validation, TypeScript types, the Hono RPC client and the generated OpenAPI document (`GET /api/v1/openapi.json`, available only when `ENVIRONMENT` is not `production` unless an admin session is present).

This file defines **contracts and rules**. Field-level details come from the Zod schemas and `DATA_MODEL.md`. If they disagree, `DATA_MODEL.md` wins for storage and this file wins for HTTP.

## 1. Conventions

### Authentication

Session cookie (see `AUTH_AND_PERMISSIONS.md`). Every endpoint requires it unless marked **public**.

### Required headers on mutating requests (POST, PUT, PATCH, DELETE)

```
X-Requested-With: collab
Content-Type: application/json   (or multipart/form-data for uploads)
```

### Errors

```json
{ "error": { "code": "validation_failed", "message": "Human readable", "details": { } } }
```

| HTTP | `code` | Use |
|---|---|---|
| 400 | `bad_request` | Malformed JSON or parameters |
| 401 | `unauthorized` | No or invalid session |
| 403 | `forbidden` | Visible to the actor but not allowed. Also CSRF failure |
| 404 | `not_found` | Missing **or inaccessible** |
| 409 | `conflict` | State conflict. Specific codes below |
| 409 | `version_conflict` | Optimistic concurrency failed. Body includes the current `version` |
| 413 | `payload_too_large` | Upload over 25 MB |
| 415 | `unsupported_media_type` | Blocked file type |
| 422 | `validation_failed` | Zod validation failed. `details` has per-field issues |
| 429 | `rate_limited` | Includes `Retry-After` |
| 500 | `internal` | Never leaks internals. Includes `requestId` |

Specific 409 `conflict` codes (in `error.details.reason`): `email_in_use`, `invite_open`, `last_admin`, `project_archived`, `name_taken`, `already_member`, `poll_closed`, `folder_not_empty`.

Invite-specific errors on public endpoints use 400 with codes `invite_invalid` and `invite_email_mismatch`.

### Pagination

List endpoints accept `limit` (default 50, max 100) and `cursor` (opaque ULID-based string) and return:

```json
{ "items": [ ... ], "nextCursor": "01H..." | null }
```

Message history uses `before` / `after` / `around` ULIDs instead of `cursor` (see §10).

### Concurrency

Tasks, notes and calendar events carry `version`. `PATCH` bodies include the `version` they were based on. On mismatch, respond `409 version_conflict` with the current resource.

### Idempotency

`POST /channels/:id/messages` accepts `clientMsgId` (client-generated ULID or UUID). A repeated `(channel, author, clientMsgId)` returns the original message with `200`.

### Ordering

Reorder endpoints take `{ "afterId": "<id>|null" }` (insert after that sibling; `null` = first). The server computes the new `position`.

### Soft delete

`DELETE` on user content soft-deletes and returns `204`.

## 2. Health and meta

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | **Public.** `{ ok, time }`. No internals |
| GET | `/openapi.json` | See above |

## 3. Auth and account

| Method | Path | Notes |
|---|---|---|
| GET | `/auth/invites/:token` | **Public.** → `InviteCheckDto { valid, maskedEmail?, invitedByName? }`. Generic on invalid |
| GET | `/auth/google/start` | **Public.** Query `invite?`. 302 to Google |
| GET | `/auth/google/callback` | **Public.** 302 to the app |
| POST | `/auth/logout` | Revokes the current session. `204` |
| GET | `/me` | → `MeDto { user, unreadNotifications, preferencesSummary }` |
| PATCH | `/me` | `UpdateMeInput { name?, timezone? }` |
| GET | `/me/sessions` | → `SessionDto[] { id, userAgent, country, lastUsedAt, createdAt, current }` |
| DELETE | `/me/sessions/:id` | Revoke one |
| POST | `/me/sessions/revoke-others` | `204` |
| GET | `/users` | Directory of **active** members: `UserSummaryDto { id, name, avatarUrl }` |

## 4. Admin

All require `role = admin`; otherwise `403`.

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/invites` | Query `status=open\|accepted\|expired\|revoked`. → `InviteDto { id, email, status, invitedBy, createdAt, expiresAt, lastSentAt, sendCount }` |
| POST | `/admin/invites` | `CreateInviteInput { email }` → `201 InviteDto`. Sends the email via `Q_EMAIL` |
| POST | `/admin/invites/:id/resend` | Rotates token, re-sends. `204` |
| DELETE | `/admin/invites/:id` | Revoke. `204` |
| GET | `/admin/users` | → `AdminUserDto[] { id, email, name, role, status, lastLoginAt }` |
| PATCH | `/admin/users/:id` | `AdminUpdateUserInput { role?, status? }`. Enforces last-admin guard |
| GET | `/admin/email-log` | Recent `email_log` rows for debugging invites |

## 5. Projects and membership

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/projects` | access | Assigned projects (all for admin). Includes progress and archived flag. Query `includeArchived` |
| POST | `/projects` | admin | `CreateProjectInput { name, description?, memberIds? }`. Creates `#general` channel and `channel_members` in one batch. `201` |
| GET | `/projects/:id` | access | `ProjectDto` with members |
| PATCH | `/projects/:id` | admin | `UpdateProjectInput { name?, description? }` |
| POST | `/projects/:id/archive` | admin | `204` |
| POST | `/projects/:id/unarchive` | admin | `204` |
| GET | `/projects/:id/members` | access | `UserSummaryDto[]` |
| POST | `/projects/:id/members` | admin | `{ userId }`. Adds channel memberships. `409 already_member` |
| DELETE | `/projects/:id/members/:userId` | admin | Removes memberships per Auth §11 |
| GET | `/projects/:id/overview` | access | `ProjectOverviewDto { project, progress, milestoneCounts, taskCounts, memberProgress[], upcomingEvents[] }` |

## 6. Milestones

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/projects/:id/milestones` | access | With `percent`, `taskCounts` |
| POST | `/projects/:id/milestones` | project member | `CreateMilestoneInput { title, description?, dueDate? }` |
| GET | `/milestones/:id` | access | |
| PATCH | `/milestones/:id` | project member | `UpdateMilestoneInput { title?, description?, dueDate?, status? }`. Setting `completed` stamps `completed_at` and emits `milestone.completed` |
| POST | `/milestones/:id/move` | project member | `{ afterId }` |
| DELETE | `/milestones/:id` | author or admin | Tasks keep existing with `milestone_id` cleared in the same batch |

## 7. Tasks and comments

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/tasks` | scoped read | Query: `scope=personal\|project`, `projectId?`, `milestoneId?`, `assigneeId?` (`me` allowed), `status?` (repeatable), `priority?` (repeatable), `dueBefore?`, `dueAfter?`, `q?` (FTS), `cursor`, `limit`. For board use, `limit` up to 200 with `view=board` which returns all non-done tasks plus the 50 most recent done |
| POST | `/tasks` | see below | `CreateTaskInput { projectId?, milestoneId?, title, description?, status?, priority?, assigneeId?, dueDate?, visibility? }` |
| GET | `/tasks/:id` | scoped read | `TaskDto` with `todosCount`, `commentsCount` |
| PATCH | `/tasks/:id` | scoped edit | `UpdateTaskInput { version, ...fields }`. Status changes to `done` set `completed_at` |
| POST | `/tasks/:id/move` | scoped edit | `{ status, afterId }`. Used by kanban drag and keyboard moves. Changes status and position atomically |
| POST | `/tasks/:id/publish` | author | Private → public |
| DELETE | `/tasks/:id` | scoped delete | |
| GET | `/tasks/:id/comments` | scoped read | Paginated, oldest first |
| POST | `/tasks/:id/comments` | scoped read, public task | `{ body }`. Validates mention tokens |
| PATCH | `/task-comments/:id` | author | `{ body }` |
| DELETE | `/task-comments/:id` | author or admin | |
| GET | `/me/progress` | self | Per-project and overall task progress for the actor |

Create rules: omit `projectId` → personal, forced `visibility = private`. With `projectId` → actor needs project access (admins count). `visibility` defaults to `public` in a project. A private task cannot set `assigneeId` to someone else (`422`). `milestoneId` must belong to `projectId` (`422`).

## 8. Todos

| Method | Path | Notes |
|---|---|---|
| GET | `/todos` | Actor's own. Query `taskId?`, `standalone=true`, `done?` |
| POST | `/todos` | `CreateTodoInput { text, taskId?, dueDate? }`. `taskId` must be readable by the actor |
| PATCH | `/todos/:id` | `{ text?, done?, dueDate? }` |
| POST | `/todos/:id/move` | `{ afterId }` |
| DELETE | `/todos/:id` | `204` |

## 9. Notes, documents, files

### Folders

Folders organize notes and documents. One endpoint family serves both kinds; `kind` is always required. Folder rules are in `DATA_MODEL.md` §4.

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/folders` | scoped read | Query `kind=note\|document`, `projectId?` (omit for personal). Returns every non-deleted folder for that scope as a flat array ordered by parent then name: `FolderDto { id, kind, projectId, parentId, name }`. Not paginated; folder count is small |
| POST | `/folders` | scoped create | `CreateFolderInput { kind, projectId?, parentId?, name }`. `201 FolderDto`. Parent must match kind and scope |
| PATCH | `/folders/:id` | scoped edit | `UpdateFolderInput { name?, parentId? }`. Moving into itself or a descendant → `422`; duplicate sibling name → `409 name_taken` |
| DELETE | `/folders/:id` | creator or admin (personal: owner) | `204`. Non-empty → `409 folder_not_empty` |

### Notes

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/notes` | scoped read | Query `scope=personal\|project`, `projectId?`, `folderId?`, `root=true`, `q?`, `cursor`. List returns metadata only (no body) |
| POST | `/notes` | scoped create | `CreateNoteInput { projectId?, folderId?, title, bodyMd?, visibility? }` |
| GET | `/notes/:id` | scoped read | Full body |
| PATCH | `/notes/:id` | scoped edit | `UpdateNoteInput { version, title?, bodyMd?, folderId? }`. `409 version_conflict` returns the server copy. Moving between folders does not change scope or visibility |
| POST | `/notes/:id/publish` | author | Private → public |
| DELETE | `/notes/:id` | scoped delete | |

`folderId` selects one folder; `root=true` selects items with no folder; omitting both returns the whole scope. Body size limit: 500 KB.

### Documents

| Method | Path | Policy | Notes |
|---|---|---|---|
| POST | `/documents` | scoped create | `multipart/form-data`: `file`, `projectId?`, `folderId?`, `visibility?`, `name?`. `201 DocumentDto` |
| GET | `/documents` | scoped read | Query `scope`, `projectId?`, `folderId?`, `root=true`, `q?` (name), `cursor` |
| GET | `/documents/:id` | scoped read | Metadata |
| GET | `/documents/:id/download` | scoped read | Streams with `Content-Disposition: attachment` |
| GET | `/documents/:id/preview` | scoped read | Inline for PNG, JPEG, GIF, WebP, PDF only. Else `415` |
| PATCH | `/documents/:id` | uploader or admin | `{ name?, folderId? }` |
| POST | `/documents/:id/publish` | author | Private → public |
| DELETE | `/documents/:id` | per matrix | |

### Chat files

| Method | Path | Notes |
|---|---|---|
| POST | `/files` | `multipart/form-data` `file`. Creates an unattached file readable by the uploader only. `201 { id, name, mimeType, sizeBytes }`. Used for chat attachments |
| GET | `/files/:id/download` | Access per Auth §8 (document grant or message-attachment grant) |
| GET | `/files/:id/preview` | Same, preview-safe types only |

## 10. Channels and messages

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/channels` | self | All channels the actor belongs to, each with `unreadCount`, `mentionCount`, `lastMessageId`, `muted`. Query `kind?`, `projectId?`, `includeArchived?` |
| GET | `/channels/browse` | member | Joinable workspace channels the actor has not joined |
| POST | `/channels` | see Auth matrix | `CreateChannelInput { kind: 'workspace'\|'project', name, topic?, projectId? }` |
| GET | `/channels/:id` | channel read | `ChannelDto` with members |
| PATCH | `/channels/:id` | creator or admin | `{ name?, topic?, archived? }` |
| DELETE | `/channels/:id` | creator or admin | Soft delete. `#general` channels cannot be deleted (`409`) |
| POST | `/channels/:id/join` | member | Workspace channels only |
| POST | `/channels/:id/leave` | member | Workspace channels only. Not allowed for `#general` |
| POST | `/dms` | member | `{ userId }` → get-or-create. Returns `ChannelDto` |
| POST | `/side-chats` | readable parent | `{ parentType, parentId, name? }` |
| GET | `/channels/:id/messages` | channel read | `before?`, `after?`, `around?`, `limit` (default 50, max 100). Returns `{ items, hasMoreBefore, hasMoreAfter }`, items ascending by id |
| POST | `/channels/:id/messages` | channel post | `SendMessageInput { clientMsgId, body, attachmentFileIds?, shareDocumentIds? }`. Fallback to the WS path |
| PATCH | `/messages/:id` | author | `{ body }`. Sets `edited_at` |
| DELETE | `/messages/:id` | author or admin | Soft delete |
| PUT | `/messages/:id/reactions/:emoji` | channel read | Idempotent |
| DELETE | `/messages/:id/reactions/:emoji` | channel read | Idempotent |
| POST | `/channels/:id/read` | channel read | `{ messageId }`. Monotonic |
| POST | `/channels/:id/commands/:name` | channel post | `{ rawArgs, clientMsgId }`. Executes a slash command. See `REALTIME_CHAT.md` §7 |
| POST | `/polls/:id/votes` | channel read | `{ optionIds }`. Replaces the actor's votes |
| DELETE | `/polls/:id/votes` | channel read | Clears the actor's votes |
| POST | `/polls/:id/close` | poll creator or admin | |
| POST | `/mentions/resolve` | self | `{ items: [{ type, id }] }` → `[{ type, id, label?, url?, accessible }]`. Max 100 items |
| GET | `/mentions/search` | self | `q`, `channelId`, `types?`. Candidate users and items valid for that channel |

## 11. Reminders

| Method | Path | Notes |
|---|---|---|
| GET | `/reminders` | Actor's pending reminders |
| POST | `/reminders` | `{ text, remindAt }`. `remindAt` must be in the future, at most 1 year out |
| DELETE | `/reminders/:id` | Cancel |
| POST | `/reminders/:id/ack` | Acknowledge (also clears the notification escalation) |

## 12. Calendar

| Method | Path | Policy | Notes |
|---|---|---|---|
| GET | `/calendar` | scoped read | Query `from`, `to` (Unix ms, max 62-day span), `projectId?`, `include=events,milestones,tasks`. → `{ events: CalendarEventDto[], overlays: [{ kind, id, title, date, projectId? }] }` |
| POST | `/calendar/events` | scoped create | `CreateEventInput { projectId?, title, description?, location?, meetingUrl?, startsAt, endsAt, allDay?, timezone?, attendeeIds?, reminderOffsets?, visibility? }`. Attendees must be project members (project events) |
| GET | `/calendar/events/:id` | scoped read | |
| PATCH | `/calendar/events/:id` | creator or admin | `{ version, ...fields }` |
| POST | `/calendar/events/:id/cancel` | creator or admin | Sets `status = cancelled`, notifies attendees |
| DELETE | `/calendar/events/:id` | creator or admin | Soft delete without notifying. Prefer cancel |
| PUT | `/calendar/events/:id/response` | attendee | `{ response }` |

## 13. Search

| Method | Path | Notes |
|---|---|---|
| GET | `/search` | Query `q` (min 2 chars), `types?` (`projects,tasks,notes,documents,messages`), `projectId?`, `limit` (default 10 per type, max 25). Returns grouped results with highlighted snippets. Permission-filtered per `DATA_MODEL.md` §9 |

## 14. Notifications, preferences, push, activity

| Method | Path | Notes |
|---|---|---|
| GET | `/notifications` | Paginated, newest first. Query `unread=true` |
| GET | `/notifications/unread-count` | `{ count }` |
| POST | `/notifications/:id/read` | `204` |
| POST | `/notifications/read-all` | `204` |
| POST | `/notifications/:id/ack` | Sets `acknowledged_at` (and `read_at`) |
| GET | `/notification-preferences` | Full list with defaults filled in, plus muted project ids |
| PUT | `/notification-preferences` | `{ items: [{ type, inApp, push, email }] }` |
| PUT | `/projects/:id/mute` | `204` |
| DELETE | `/projects/:id/mute` | `204` |
| GET | `/push/vapid-public-key` | Returns the key |
| POST | `/push/subscriptions` | `{ endpoint, keys: { p256dh, auth }, userAgent? }`. Upsert by endpoint |
| DELETE | `/push/subscriptions/:id` | |
| GET | `/activity` | Personal feed: events the actor may see across their projects plus their own `user` audience events |
| GET | `/projects/:id/activity` | Project feed. Requires project access |

## 15. WebSocket

`GET /ws` (upgrade). Authenticated by the session cookie. `Origin` must equal `APP_ORIGIN`. Protocol in `REALTIME_CHAT.md` §4.

## 16. OpenAPI and RPC

- Routes are declared with `@hono/zod-openapi` (or the equivalent current Hono approach) using the shared Zod schemas, so one definition yields validation, types and the OpenAPI document.
- `apps/api/src/app.ts` exports `type AppType`. `apps/web` imports it type-only and uses `hc<AppType>` for a typed client.
- CI fails if the generated OpenAPI document changes without a committed snapshot update (`apps/api/openapi.snapshot.json`).
