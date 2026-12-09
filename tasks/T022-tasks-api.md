# T022 — Tasks API

**Phase:** 2 · **Depends on:** T021 · **Requirements:** TSK-01, TSK-02, TSK-03, TSK-05, TSK-06, TSK-07

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §3 (tasks, rules and progress), §9, `docs/API_SPEC.md` §7, `docs/AUTH_AND_PERMISSIONS.md` §6.2, §7.

## Goal
Tasks with kanban ordering, filters, visibility rules, publish, and progress.

## Scope
- Migration for `tasks` (CHECK constraints per the spec) and FTS5 `tasks_fts` with triggers (hand-written SQL).
- Shared schemas: `CreateTaskInput`, `UpdateTaskInput` (with `version`), `TaskDto`, `MoveTaskInput { status, afterId }`, `TaskListQuery`.
- `services/tasks.ts`:
  - create (personal vs project, visibility rules, assignee must be a project member, milestone must belong to the project, private tasks can't be assigned to others);
  - update with optimistic `version` (`409 version_conflict` returns the current task), status `done` sets `completed_at`, leaving `done` clears it;
  - move (atomic status + position via fractional index);
  - publish (private → public, author only);
  - soft delete (clears related FTS via trigger);
  - list with filters and `view=board` behavior from `API_SPEC.md` §7, using `scopedReadSql`.
- `GET /me/progress` and member progress for `ProjectOverviewDto.memberProgress` (done ÷ assigned public tasks).
- Complete the milestone-delete hook from T021 (clear `milestone_id` in the same batch).
- Emit activity: `task.created` (public only), `task.assigned`, `task.status_changed`. Private/personal tasks emit nothing project-visible.
- Routes per `API_SPEC.md` §7 (comments are T023).

## Out of scope
Comments (T023), todos (T024), UI (T027–T029), notifications (T060).

## Files you own
`apps/api/src/services/tasks.ts`, `routes/tasks.ts`, task schemas and migration.

## Acceptance criteria
- Every must-pass permission assertion in `TESTING_AND_CI.md` §4 that applies to tasks passes (private visibility, admin-outside, member-removed, 404 not 403).
- Private tasks never appear in lists, search (`q`), progress, overlays or activity for anyone but the author.
- A task update with a stale `version` returns `409 version_conflict`.
- `move` is atomic: concurrent moves never leave two tasks with identical positions in one column (retry with a new position on collision).
- Changing a task's milestone to one from another project returns `422`.

## Tests
Integration tests for each rule, plus table-driven permission tests for task actions. Unit tests for progress math.
