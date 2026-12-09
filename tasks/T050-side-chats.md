# T050 — Side chats

**Phase:** 4 · **Depends on:** T040, T043 · **Requirements:** CHAT-07

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §8, `docs/DECISIONS.md` D24, O18, `docs/API_SPEC.md` §10 (`/side-chats`), `docs/FRONTEND_DESIGN.md` §6.4, §6.9.

## Goal
Side chats linked to tasks, milestones and documents with a full lifecycle in the UI. (The data and membership rules exist from T040. This task completes behavior and UI.)

## Scope
API:
- Finalize `POST /side-chats` (readable parent only; personal parents → creator-only chat; name defaults to the parent title; one active side chat per `(parent, creator)` is NOT required — multiple allowed).
- Archive, unarchive and delete by creator or admin (non-personal). Auto-archive when the parent is soft-deleted (hook from T040). Membership re-sync when project membership changes.
- Channel listing returns `parent: { type, id, title }` with the title resolved through the viewer's permissions.
- Ensure the `/task` command and mention validation behave correctly in side chats (T044, T045 rules).
- Forward-compatibility only: keep `author_id` nullable. Don't add AI behavior.

Web:
- "Chat" tab in the task detail (T028 placeholder) listing side chats for that task with "New side chat", and the same entry point on milestone rows and document items.
- Channel list "Side chats" group nested under a parent label. Header menu: rename, archive/unarchive, delete with confirmation (explain messages are removed from view).
- Archived side chats hidden by default with a "Show archived" toggle.

## Out of scope
AI participants, summarization, any model integration.

## Files you own
`apps/api/src/services/sideChats.ts`, `apps/web/src/lib/features/chat/sidechats/*`, wiring in task/milestone/document UIs (small additive edits).

## Acceptance criteria
- A side chat on a public task is visible to all project members and nobody else. A side chat on a personal task is visible only to the creator.
- A user who loses project access loses the side chat (no residual access).
- Deleting the parent archives its side chats and hides them from default lists.
- Pending-parent title leaks are impossible: titles of unreadable parents are never returned.

## Tests
Integration tests for audience rules and lifecycle hooks, permission suite entries, component tests for the Chat tab. Playwright smoke: create, chat, archive, delete.
