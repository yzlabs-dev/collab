# Product Requirements (MVP)

## 1. Vision

One place where a small freelance team runs its projects: plan work, write notes, share files, talk, and get reminded. It replaces a stack of separate chat, task and notes tools with one invite-only workspace.

## 2. Users

| Role | Description |
|---|---|
| Admin | A team member who also administers the workspace: invites people, creates projects, manages project membership. Also uses the product as a normal member |
| Member | A team member who works in the projects they are assigned to and in their personal workspace |

There are no clients, guests or public visitors. Everything sits behind login.

## 3. Scope

### In scope (MVP)

Invite-only onboarding with Google sign-in. Projects with milestones, tasks (kanban) and todos. Notes and documents. Real-time chat with channels, DMs, side chats, mentions, slash commands, polls, reminders. Internal calendar. Notifications (in-app, push, critical email) and an activity feed. Global search. Installable PWA.

### Out of scope (MVP)

OTP login, email/password login, client or guest access, AI features, real-time co-editing, document versioning, Gantt charts, recurring events, external calendar sync, threads, group DMs, billing, i18n, native mobile apps, offline data editing, public API tokens.

## 4. Glossary

| Term | Meaning |
|---|---|
| Workspace | The whole single-tenant installation |
| Scope | Where an item lives: a **project** or the owner's **personal** space |
| Visibility | `private` (author only) or `public` (everyone in the item's project) |
| Event | A **calendar event** (meeting, deadline). Never used for system events |
| Activity event | An internal system event ("task created") that feeds the activity feed and notifications |
| Side chat | A chat linked to a task, milestone or document |
| Critical notification | A notification eligible for email escalation: missed mention, event reminder, user reminder |

## 5. Access model in one paragraph

Roles are global: `admin` or `member`. A person can access a project only if they are in `project_members` (admins can access every project). Inside a project, public items are visible to all project members, and private items only to their author. Personal-scope items are always private. Nobody, including admins, can read another person's private items. Full rules are in `AUTH_AND_PERMISSIONS.md`.

## 6. Requirements

Priority: all items are MUST for the MVP unless marked SHOULD.

### 6.1 Authentication and onboarding

| ID | Requirement |
|---|---|
| AUTH-01 | Access is invite-only. There is no self sign-up. A Google account that is neither an active user nor holding a valid invite gets a generic "no access" message |
| AUTH-02 | An admin creates an invite by entering the invitee's email. The system emails a single-use invite link to that address automatically |
| AUTH-03 | An invite expires after 7 days, is single-use, and is bound to its email. Admins can list, revoke and resend invites. Resending rotates the token and invalidates the old link |
| AUTH-04 | The invitee opens the link and signs in with Google. The Google account's verified email must equal the invite email (case-insensitive). On mismatch, show an error and keep the invite valid |
| AUTH-05 | On success, a member account is created, the invite is marked accepted, and the user lands in the app |
| AUTH-06 | Returning users sign in with Google. The email must match an active user. After the first login the Google `sub` is stored and used as the identity |
| AUTH-07 | The first admin is created from `BOOTSTRAP_ADMIN_EMAIL` on first deploy. That person signs in with Google like anyone else |
| AUTH-08 | Sessions use an HttpOnly cookie with 30-day sliding expiry. Users can view their active devices and revoke any of them, or sign out everywhere |
| AUTH-09 | An admin can disable and re-enable a member. Disabling revokes all sessions and closes all live sockets immediately |
| AUTH-10 | Auth endpoints are rate limited. Invite and session tokens are never logged |

### 6.2 Roles and membership

| ID | Requirement |
|---|---|
| ROL-01 | Two global roles: `admin` and `member`. An admin participates like any member |
| ROL-02 | Admins can promote a member to admin and demote an admin. The last remaining admin cannot be demoted or disabled |
| ROL-03 | There are no project-level roles. Project access is a row in `project_members` |
| ROL-04 | Private items are readable only by their author, never by admins |

### 6.3 Projects

| ID | Requirement |
|---|---|
| PRJ-01 | Only admins create, edit, archive and unarchive projects and assign or remove members |
| PRJ-02 | Members see only projects they are assigned to. Admins see all projects |
| PRJ-03 | The project overview shows progress (from milestones), members, upcoming calendar events, and recent activity |
| PRJ-04 | When a member is removed from a project they lose all access to it, including their own private items there. Data is preserved and returns if they are re-added |
| PRJ-05 | Creating a project auto-creates its `#general` channel. Adding or removing a member updates channel membership in the same transaction |

### 6.4 Milestones

| ID | Requirement |
|---|---|
| MIL-01 | Any project member can create, edit, reorder and soft-delete milestones with: title, description, due date (optional), status (`open`, `completed`) |
| MIL-02 | A milestone shows a derived percent complete from its public tasks (done ÷ total). Project progress is completed milestones ÷ total milestones. Both are computed server-side |

### 6.5 Tasks

| ID | Requirement |
|---|---|
| TSK-01 | Task fields: title, description (Markdown), status (`todo`, `in_progress`, `in_review`, `done`), priority (`urgent`, `high`, `medium`, `low`), assignee (one project member, optional), due date (optional), milestone (optional), visibility (`private` or `public`) |
| TSK-02 | A kanban board groups tasks by status. Cards can be dragged between and within columns. A keyboard-accessible alternative exists for every drag action. A list view offers filters: assignee, priority, milestone, status, due date |
| TSK-03 | Member progress is derived from tasks: assigned tasks done ÷ assigned tasks, shown per project and overall |
| TSK-04 | Public tasks have flat comments. Comments support @mentions |
| TSK-05 | A private task is visible only to its author, cannot be assigned to someone else, and is excluded from milestone and member progress |
| TSK-06 | Tasks can be created in the personal workspace (no project). Personal tasks are always private |
| TSK-07 | Task changes (create, assign, status, comment) emit activity events and notifications per `NOTIFICATIONS_AND_EVENTS.md` |

### 6.6 Todos

| ID | Requirement |
|---|---|
| TODO-01 | A todo is a checklist item owned by exactly one user and always visible only to them. It can stand alone (personal) or be attached to a task the user can access |
| TODO-02 | Todos can be toggled, reordered, edited, deleted, and given an optional due date |

### 6.7 Notes

| ID | Requirement |
|---|---|
| NOTE-01 | Notes live in a project (public or private) or in the personal workspace (private), organized in nested folders within that scope. Content is Markdown, edited in a WYSIWYG editor with a Markdown source of truth |
| NOTE-02 | Supported formatting: headings, bold, italic, strike, inline code, code blocks, links, bullet and numbered lists, checklists, quotes, horizontal rules, tables |
| NOTE-03 | Notes autosave (debounced). Saves carry the version the editor started from. If the server version is newer, the user is warned and can reload or overwrite |
| NOTE-04 | Notes can be referenced with @mentions in chat and comments |
| NOTE-05 | Notes are organized in a nested folder tree per scope; the list inside a folder is searchable and sorted by last edited (D37) |
| NOTE-06 | Users with write access to a scope can create, rename and move folders. Only the creator or an admin can delete one, and only when it is empty. Folder names are unique among siblings; moving a folder into its own descendant is rejected (ASSUMPTION O21) |

### 6.8 Documents

| ID | Requirement |
|---|---|
| DOC-01 | Users upload files up to 25 MB into a project (public or private) or their personal space. Files are stored in R2 and served only through authorized endpoints |
| DOC-02 | Users can download, rename and delete documents per the delete rules in `DECISIONS.md` O17. There is no versioning |
| DOC-03 | Images and PDFs get an in-app preview. Other types are download-only |
| DOC-04 | Dangerous types (executables, scripts, HTML, SVG) are rejected. Files are always served with `nosniff` and a safe `Content-Disposition` |
| DOC-05 | Documents can be referenced with @mentions and attached to DMs (ASSUMPTION O5) |
| DOC-06 | Documents are organized in nested folders within their scope, with the same folder rules as notes (D37, ASSUMPTION O21) |

### 6.9 Chat

| ID | Requirement |
|---|---|
| CHAT-01 | Channel kinds: `project` (auto, membership follows the project), `workspace` (any member creates, open to all members to join and leave), `dm` (1:1), `side` (linked to a task, milestone or document) |
| CHAT-02 | Messages: send, edit (with an "edited" marker), soft delete, reactions, attachments, cursor-paginated history. No threads |
| CHAT-03 | Real-time delivery over WebSocket with automatic reconnect and gap backfill. Typing indicators, presence (online, idle, offline), read receipts, per-channel unread counts |
| CHAT-04 | Mentions: `@user`, `@all`, and references to tasks, milestones, documents and notes. Autocomplete in the composer. Resolution respects the viewer's permissions |
| CHAT-05 | Slash commands via an extensible registry: `/task`, `/poll`, `/remind`. A command palette lists available commands while typing `/` |
| CHAT-06 | Channel and global message search (FTS5), permission-filtered |
| CHAT-07 | Side chats can be created from a task, milestone or document, archived, unarchived and deleted. Their audience follows ASSUMPTION O18. An AI participant can be added later without a data-model change |
| CHAT-08 | Members can create workspace channels. Channel creators and admins can rename, archive and delete them |

### 6.10 Calendar

| ID | Requirement |
|---|---|
| CAL-01 | An internal calendar with month, week and agenda views. It shows calendar events plus milestone due dates and the user's task due dates as read-only overlays |
| CAL-02 | An event has: title, description, start, end, all-day flag, timezone, location (text), meeting URL (e.g. Google Meet), scope (project or personal), visibility, attendees (team members), reminder offsets |
| CAL-03 | Project events are visible to all project members. Attendees are a subset used for notifications and responses. Personal events are private to the creator |
| CAL-04 | Attendees get a notification on invite, update and cancellation, and a reminder before start. Attendees can respond (pending, accepted, declined) |
| CAL-05 | No recurrence and no external calendar sync in the MVP |

### 6.11 Notifications and activity

| ID | Requirement |
|---|---|
| NTF-01 | An in-app notification center with unread badge, mark read, mark all read, and live updates over WebSocket |
| NTF-02 | Web Push delivers notifications to installed devices when the user has no active client. Subscriptions are per device |
| NTF-03 | Critical notifications (missed mention, event reminder, user reminder) are emailed if still unread or unacknowledged after a delay (default 10 minutes). Invites are always emailed |
| NTF-04 | Users set preferences per notification type (in-app, push, email where applicable) and can mute a project |
| NTF-05 | An activity feed per project and a personal feed show recent events the viewer is allowed to see |
| NTF-06 | Notification types and their rules are defined in `NOTIFICATIONS_AND_EVENTS.md` |

### 6.12 Search

| ID | Requirement |
|---|---|
| SRCH-01 | Global search across projects, tasks, notes, documents (name) and messages. Results never include items the user cannot access |

### 6.13 PWA and UX

| ID | Requirement |
|---|---|
| PWA-01 | The app is installable (manifest, service worker, icons) and responsive from phone to desktop |
| PWA-02 | Dark mode is the default. A light theme is available. The preference persists |
| PWA-03 | WCAG 2.2 AA target: full keyboard operation, visible focus, correct roles and labels, sufficient contrast, reduced-motion support |
| PWA-04 | Drag and drop is used for kanban and list reordering, always with a keyboard alternative |

### 6.14 Non-functional

| ID | Requirement |
|---|---|
| NFR-01 | Chat message round trip under 500 ms at the 95th percentile for users near the same region |
| NFR-02 | Typical API read under 300 ms at the 95th percentile |
| NFR-03 | All timestamps are UTC integers (ms). Clients render in the user's timezone |
| NFR-04 | Every mutating endpoint validates input with Zod and checks permissions through the shared policy module. There is no endpoint-local permission logic |
| NFR-05 | Secrets are never committed. Tokens and session identifiers are never logged |
| NFR-06 | Structured logs with a request ID on every request. Errors use the standard error shape |
| NFR-07 | Every data access path that returns user content is covered by a permission test (see `TESTING_AND_CI.md`) |

## 7. Key user journeys

1. **Onboard:** Admin enters an email → invite email arrives → invitee opens the link → signs in with Google → lands in the app, auto-joined to `#general`.
2. **Start a project:** Admin creates a project → assigns members → members see it → someone adds milestones → tasks → work moves across the kanban.
3. **Work in chat:** Member types `/task Fix login bug @maria` in a project channel → a task is created and linked in the message → Maria gets a push.
4. **Stay reminded:** Member types `/remind me in 30m send invoice` → push at the time → if not acknowledged within 10 minutes, an email.
5. **Plan a meeting:** Member creates a calendar event with a Meet link and attendees → attendees get a notification and a reminder before it starts.
6. **Think privately:** Member keeps private notes and todos in the personal workspace, and a private task inside a project that only they see.

## 8. Definition of done (MVP)

- All MUST requirements above implemented and covered by tests
- Permission test suite passes (no cross-user or cross-project leaks)
- Deployed to production on the owner's Cloudflare domain through the CI pipeline
- Installable PWA with working push on Android Chrome and desktop. iOS requires the app to be installed to the home screen
- Accessibility pass completed (`T071`)
