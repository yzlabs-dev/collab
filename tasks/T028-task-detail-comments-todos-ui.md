# T028 — Task detail, comments and todos UI

**Phase:** 2 · **Depends on:** T023, T024, T027 · **Requirements:** TSK-04, TODO-01, TODO-02

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.4, `docs/API_SPEC.md` §7–8.

## Goal
The task detail view with description, fields, my todos for this task, and comments.

## Scope
- Route `/projects/[id]/tasks/[taskId]` rendered as a side sheet over the board on desktop and a full page on mobile. Deep-linkable.
- Header with inline-editable title; controls for status, priority, assignee (project members), due date, milestone, visibility badge, and "Make public" (author, private tasks only, with a confirmation explaining it cannot be undone).
- Description: Markdown textarea with live preview (full Tiptap integration is T031; use a simple Markdown editor here. Keep it replaceable behind one component `TaskDescriptionEditor`).
- Tabs: **Todos** (my checklist for this task: add, check, reorder with keyboard alternative, due date, delete. Clearly labeled "Only you can see these"), **Comments** (flat list, composer, edit and delete own, mention autocomplete for project members using a simple user picker; full `@` item mentions arrive with T044), **Activity** placeholder, **Chat** placeholder (side chats, T050).
- Concurrency: on `409 version_conflict` show the conflict banner with Reload and Overwrite.
- Private tasks have no comments tab (explain why in the UI).
- Archived projects are read-only.

## Out of scope
Side chat, activity content.

## Files you own
`apps/web/src/routes/(app)/projects/[id]/tasks/**`, `lib/features/tasks/{detail,todos,comments}*`.

## Acceptance criteria
- Edits save with optimistic UI and rollback. Field changes announce "Saved" in a polite live region.
- Todos on a task are never shown to other users (verify with two sessions in E2E).
- Comment mentions render as chips.
- Keyboard: tabs follow the ARIA tabs pattern. Sheet traps focus and restores it on close.

## Tests
Component tests for fields, todos, comments. Playwright extension of E2E-03/04 for task detail and private-vs-public behavior.
