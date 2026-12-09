# T027 — Kanban and list UI

**Phase:** 2 · **Depends on:** T022, T025 · **Requirements:** TSK-02, PWA-04

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.3, §10, `docs/API_SPEC.md` §7.

## Goal
The project board with drag and drop plus a keyboard-accessible alternative, and a filterable list view.

## Scope
- `/projects/[id]/board` with a Board/List toggle (persist choice).
- Columns To do, In progress, In review, Done. Card contents per §6.3 (priority icon + label, assignee avatar, due date, milestone chip, todos count, private lock).
- Filters: assignee (incl. me and unassigned), priority, milestone, text search, private-only. Reflected in the URL query.
- Drag and drop between and within columns using the chosen library (verify Svelte 5 + keyboard support; document the choice). Optimistic move via `POST /tasks/:id/move`, rollback with a toast on error.
- **Keyboard alternative (required):** card "Move to…" menu (status, top/bottom) and, if the library supports it, Space/arrow/Esc pickup flow with live-region announcements.
- Quick add per column and a full create dialog (all fields, visibility toggle with a clear explanation of private vs public).
- Done column limited to 50 recent with "Load more".
- List view: table with sortable columns and the same filters.
- Clicking a card opens the task detail route (T028 builds the drawer; until then navigate to the placeholder route).

## Out of scope
Task detail contents (T028).

## Files you own
`apps/web/src/routes/(app)/projects/[id]/board/**`, `lib/features/tasks/{board,list,card,filters}*`.

## Acceptance criteria
- Every drag action can be done with keyboard only.
- Drag respects `prefers-reduced-motion`.
- A failed move reverts the card and announces the failure.
- Board of 200 tasks stays responsive (no layout thrash; virtualize only if needed, justify in the PR).
- Priorities and statuses are never conveyed by color alone.

## Tests
Component tests for card and menu moves. Playwright: E2E-03 (mouse drag and keyboard move). Axe clean.
