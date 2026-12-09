# T024 — Todos API

**Phase:** 2 · **Depends on:** T022 · **Requirements:** TODO-01, TODO-02

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §3 (`todos`), `docs/API_SPEC.md` §8, `docs/AUTH_AND_PERMISSIONS.md` §6.2 rule 7.

## Goal
Owner-only checklist items, standalone or attached to a task.

## Scope
- Migration for `todos`.
- Shared schemas: `CreateTodoInput`, `UpdateTodoInput`, `TodoDto` (with `task: { id, title } | null`, null when the task is no longer readable).
- `services/todos.ts`: create (task must be readable by the actor), list (own only; filters `taskId`, `standalone`, `done`), update, toggle done (stamps `done_at`), move (fractional index within the same `(owner, task_id)` list), soft delete.
- Routes per `API_SPEC.md` §8.
- Todos never emit project-visible activity.

## Out of scope
UI (T028, T029).

## Files you own
`apps/api/src/services/todos.ts`, `routes/todos.ts`, todo schemas and migration.

## Acceptance criteria
- A user never sees another user's todos, even when attached to a public task they both can read.
- Attaching to an inaccessible task returns `404`/`422` and creates nothing.
- If the actor later loses access to the task, the todo is still returned with `task: null`.
- Ordering stays consistent under repeated moves.

## Tests
Integration tests for ownership, attach rules, access loss, ordering. Add to the permission suite.
