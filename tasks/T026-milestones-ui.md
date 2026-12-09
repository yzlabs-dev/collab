# T026 — Milestones UI

**Phase:** 2 · **Depends on:** T021, T025 · **Requirements:** MIL-01, MIL-02

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.5, `docs/API_SPEC.md` §6.

## Goal
Milestones tab for a project.

## Scope
- `/projects/[id]/milestones`: ordered list. Each row: title, due date (overdue shown with text), status toggle (open/completed), progress bar with "x of y tasks" text, link "View tasks" that opens the board filtered by the milestone.
- Create/edit dialog (title, description, due date). Soft delete with confirmation that warns tasks will be unlinked.
- Reorder with drag and drop **and** a "Move up/down" menu for keyboard and assistive tech.
- Optimistic updates with rollback on error. Archived projects are read-only.
- Empty state with "Add the first milestone".

## Out of scope
Board (T027).

## Files you own
`apps/web/src/routes/(app)/projects/[id]/milestones/**`, `lib/features/milestones/*`.

## Acceptance criteria
- Completing a milestone updates project progress in the overview without a full reload.
- Reordering works by mouse and keyboard with live-region announcements.
- Overdue and status are distinguishable without color.

## Tests
Component tests for the list, dialog validation, reorder fallback. Playwright path covered within E2E-03.
