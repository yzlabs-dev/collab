# T029 — Personal workspace UI

**Phase:** 2 · **Depends on:** T015, T022, T024 · **Requirements:** TSK-03, TSK-06, TODO-01, PRD §6.1 (Home)

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.1, §6.6, `docs/API_SPEC.md` §7–8.

## Goal
Personal pages (`/me/*`) for tasks and todos, and the Home dashboard.

## Scope
- `/me/tasks`: all tasks assigned to me across projects plus my personal tasks, grouped by project (personal group first). Filters by status and due. Quick add for personal tasks. Personal-task detail route `/me/tasks/[taskId]` reusing the task detail components from T028.
- `/me/todos`: standalone todos with add, check, reorder (keyboard alternative), due date, delete. Separate section "From tasks" listing todos attached to tasks, grouped by task.
- `/me` home: summary tiles (tasks due soon, overdue, open todos) linking to the pages above.
- Progress: show "My progress" per project (done ÷ assigned) from `GET /me/progress`, with text values.
- Home (`/`): "My tasks due soon", "Active projects with progress". Sections for events, unread chat and activity are placeholders filled by later tasks (T043, T065, T067) with a stable component slot for each.
- A lock indicator and helper text that personal items are private.

## Out of scope
Personal notes (T031), documents (T033), reminders list (T047).

## Files you own
`apps/web/src/routes/(app)/me/{tasks,todos}/**`, `routes/(app)/+page.svelte`, `lib/features/personal/*`, `lib/features/home/*`.

## Acceptance criteria
- Personal tasks never appear for other users or in project views.
- Lists update after create, toggle and move without reload.
- All views keyboard operable, axe clean, empty states with actions.

## Tests
Component tests for lists and quick add. Playwright: personal task + todo lifecycle; verify another user cannot reach them by URL (`404` page).
