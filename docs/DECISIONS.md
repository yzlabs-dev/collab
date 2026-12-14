# Decisions

Status legend: **CONFIRMED** (owner said so), **DEFAULT** (proposed by us, owner accepted by not objecting or by saying "defaults"), **ASSUMPTION** (we filled a gap; owner should confirm).

Agents: do not change a CONFIRMED or DEFAULT decision without asking the owner. Treat ASSUMPTIONS as working choices; keep them isolated so they are cheap to change.

## 1. Confirmed by the owner

| # | Decision | Status |
|---|---|---|
| D1 | Single tenant, one team, internal use only | CONFIRMED |
| D2 | Users are team members only. No clients or guests as users | CONFIRMED |
| D3 | Scale: 3–10 members, about 2–3 new projects per month | CONFIRMED |
| D4 | Invite-only. Admin enters the new member's email in the portal, and the portal emails a one-time invite link automatically | CONFIRMED |
| D5 | Invitee signs in with Google OAuth using the same email as the invite | CONFIRMED |
| D6 | No OTP login in the MVP (not even as a later-phase stub) | CONFIRMED |
| D7 | Invites do not pre-assign role or project access | CONFIRMED |
| D8 | Global roles only: `admin` and `member`. Admin is also a member | CONFIRMED |
| D9 | No project-level roles. Project access = being assigned to the project | CONFIRMED |
| D10 | Members see only projects they are assigned to. Admins see all projects and manage membership | CONFIRMED |
| D11 | Private items are visible only to their author, including from admins. Private items cannot be shared | CONFIRMED |
| D12 | Public items are visible to everyone in the item's project scope | CONFIRMED |
| D13 | Personal (non-project) notes, todos, tasks and channels exist | CONFIRMED |
| D14 | Notes = Markdown with a Notion/Obsidian-like editor. Documents = uploaded files (docx, csv, etc.) | CONFIRMED |
| D15 | Upload limit 25 MB. No document versioning in the MVP | CONFIRMED |
| D16 | Hierarchy: Project → Milestone → Task → Todo. Todos are visible only to their owner. Tasks and todos can also exist in the personal workspace | CONFIRMED |
| D17 | Project progress is based on milestones. Member progress is based on tasks | CONFIRMED |
| D18 | Kanban board required. Priority labels required. No Gantt | CONFIRMED |
| D19 | Chat: DMs, channels inside projects, channels outside projects. No threads | CONFIRMED |
| D20 | Chat features: message edit and delete, reactions, attachments, read receipts, typing indicators, presence, search | CONFIRMED |
| D21 | Slash commands for the MVP: `/task`, `/poll`, `/remind`. Registry must be extensible (agents later) | CONFIRMED |
| D22 | Mentions: `@all`, members, documents, tasks, milestones (notes also referenceable, see D14/O-list) | CONFIRMED |
| D23 | No AI features now. Architecture leaves room for AI participants later | CONFIRMED |
| D24 | "AI chats" are modeled as side chats linked to a task, milestone or document. They can be created, archived and deleted. The AI participant is added later | CONFIRMED |
| D25 | Internal calendar. Meetings happen on Google Meet or in person. Calendar events exist for notifications and tracking. No guests | CONFIRMED |
| D26 | Notifications: PWA push for everything. Email only for critical notifications | CONFIRMED |
| D27 | Email sent from `notifications@<owned-domain>` via a transactional provider, with reply-to set to the admin's address. Owner owns a domain on Cloudflare | CONFIRMED |
| D28 | Hosting: Cloudflare Workers paid plan. D1, R2, KV, Queues, Durable Objects, Cron Triggers are all acceptable | CONFIRMED |
| D29 | Frontend: SvelteKit with `adapter-static`, no Vite server in production, lightweight UI library | CONFIRMED |
| D30 | Monorepo. REST API with Hono RPC. Zod as the spec language. API and frontend on the same domain | CONFIRMED |
| D31 | Responsive web, installable PWA, push support. Dark mode is the default. No i18n. Good accessibility. Drag and drop | CONFIRMED |
| D32 | Specs include a test strategy (Vitest, Playwright) and a GitHub Actions deploy pipeline | CONFIRMED |
| D33 | Tasks for agents must be granular. Multiple agents and models will be used | CONFIRMED |
| D34 | Only admins create projects and assign members. Any member can create non-project channels (open to all members). Anyone in a project can create milestones and tasks | CONFIRMED |
| D35 | Product name is `collab`. Used as-is for `APP_NAME`, the UI, manifest and email templates | CONFIRMED |
| D36 | Production host is `https://collab.yzlabs.dev` on Cloudflare, served by the single Worker | CONFIRMED |
| D37 | Notes and documents are organized in nested folders, not flat lists. Folder trees are per content kind (`note` or `document`) and per scope (personal or project) | CONFIRMED |
| D38 | Visual direction: Discord-style chat, Obsidian-style notes navigation, Notion-style editor, Linear-style lists and board. `docs/UI_DESIGN_SYSTEM.md` and `docs/UI_SCREENS.md` are authoritative over `FRONTEND_DESIGN.md` where they conflict. Cards and panels have no borders, and surface steps separate regions | CONFIRMED |
| D39 | Themes: Dark (default), Light and System, all first-class. Every UI change is reviewed in both themes. Optional per-device accent presets (U10) | CONFIRMED |
| D40 | Mobile navigation: five bottom items (Home, Chat, Projects, Calendar, Me). Chat and notes use list and conversation/editor as separate routes and hide the bottom nav. Chat and notes use a full-bleed shell. The 44px touch rule applies only to coarse pointers, via a `coarse:` variant, not as a global `!important` | CONFIRMED |

## 2. Defaults applied (accepted)

| # | Decision |
|---|---|
| F1 | First admin seeded from env var `BOOTSTRAP_ADMIN_EMAIL` |
| F2 | Invite links are single-use, expire in 7 days, and are bound to the invited email. Google must return that same verified email |
| F3 | Sessions: opaque random token, SHA-256 hash stored in D1, HttpOnly Secure SameSite=Lax cookie, 30-day sliding expiry, device list with revoke |
| F4 | One Worker serves the Hono API (`/api/*`) and the static SvelteKit build (Workers Static Assets) |
| F5 | Durable Objects: one `ChannelDO` per channel, one `UserDO` per user |
| F6 | D1 (SQLite) with Drizzle ORM. Full-text search via D1 FTS5 |
| F7 | Zod schemas in `packages/shared` are the single source of truth for validation, types and the OpenAPI document |
| F8 | Notes are single-editor with an optimistic version check and a "someone else edited this" warning. No real-time co-editing |
| F9 | Documents have no versioning |
| F10 | Task comments are flat. Notes and documents have no comments in the MVP |
| F11 | One internal event bus feeds the activity feed, push notifications and critical email. Users set per-type preferences |
| F12 | Critical email covers: invites, missed @mentions, and unacknowledged event or reminder alerts |
| F13 | Admins can see all projects and manage project membership. Admins cannot see anyone's private items |

## 3. Assumptions to confirm

These fill gaps in the owner's answers. Each lists the working choice and what changes if it is wrong. O1 and O2 were confirmed by the owner and are retained so existing references stay valid (see D35 and D37).

| # | Topic | Working choice | If wrong |
|---|---|---|---|
| O1 | Product name | `collab` (confirmed, see D35) | — |
| O2 | Notes and documents structure | Nested folders per content kind and scope, sorted by name within a parent. Searchable across the whole scope. Confirmed, see D37 | Add per-folder visibility or alternative organization |
| O3 | "Priority labels" | Fixed enum: `urgent`, `high`, `medium`, `low`. Default `medium`. No free-form labels | Add a `labels` table later |
| O4 | Workspace-level (non-project) items | Personal notes, tasks, todos are private to their owner. No workspace-wide public notes or tasks | Add a workspace scope with public visibility |
| O5 | Sharing in DMs | A document, even a private one, can be attached to a DM. This creates an attachment visible to the DM participants only. The original stays private and unchanged | If "private" must never leave, restrict DM attachments to fresh uploads |
| O6 | Task and milestone link | A task's milestone is optional | Make `milestone_id` required |
| O7 | Milestone completion | A milestone has a manual `status` (open or completed) plus a derived percent from its public tasks. Project progress = completed milestones ÷ total milestones | Auto-complete when all tasks are done |
| O8 | Calendar scope | No recurrence. Attendees are team members. Each attendee has a simple response (pending, accepted, declined). Reminder offsets are set per event | Add recurrence and per-user reminders |
| O9 | DMs | 1:1 only. No group DMs | Add group DM kind |
| O10 | Visibility changes | An author can change private → public. Public → private is not allowed in the MVP | Allow both with a confirmation |
| O11 | Email provider | Resend behind an `EmailProvider` interface. Escalation delay is 10 minutes | Swap provider or delay in config |
| O12 | Default channels | A workspace channel `#general` is seeded at bootstrap, and every member auto-joins on invite acceptance. Each project gets an auto-created `#general` project channel | Remove auto-join |
| O13 | `/task` outside a project | In a project channel it creates a public project task. In any other channel or DM it creates a private personal task | Disable outside projects |
| O14 | Disabled members | Their content stays. Their sessions and sockets are revoked. They can be re-enabled. Hard deletion is out of scope | Add a deletion and anonymization flow |
| O15 | Chat moderation | Authors edit and delete their own messages. Admins can delete any message in channels they can access (not DMs) | Remove admin deletion |
| O16 | Message retention | Kept until deleted by their author, an admin, or via channel deletion | Add retention policies |
| O17 | Doc deletion | The uploader or an admin can delete a public project document. Only the uploader can delete private or personal documents | Adjust |
| O18 | Side chat access | A side chat inherits its parent's audience: project members for project items, the creator only for personal items | Allow explicit participants |
| O19 | Project channels | Any project member can create extra channels inside their project, in addition to the auto-created `#general` | Restrict to admins |
| O20 | Edit rights | Any project member can edit public tasks, milestones and notes. Only the creator or an admin can edit or cancel a calendar event. Authors (or admins) delete. See the matrix in `AUTH_AND_PERMISSIONS.md` §7 | Tighten or loosen per resource |
| O21 | Folder semantics | Folder names are visible to everyone with access to the scope; item visibility still limits which notes and documents are listed. Names are unique among non-deleted siblings. A folder can be deleted only when empty; moving a folder into its own descendant is rejected | Add folder-level visibility, cascade delete, or per-folder ACLs |

## 4. Open technical questions for implementers

Do not guess. Verify in official docs and record the answer in the relevant task's PR description.

- Current Workers Static Assets options (`run_worker_first` patterns, SPA fallback)
- Durable Objects WebSocket Hibernation API and SQLite-backed class migration syntax
- A Web Push implementation that works on Workers (WebCrypto-based, VAPID, RFC 8291 payload encryption)
- Queue delay limits (used for email escalation)
- Rate limiting options on Workers (binding vs KV-based)
- Current limits for D1, DO, and request body size (affects the 25 MB upload path)
