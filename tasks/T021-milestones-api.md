# T021 — Milestones API

**Phase:** 2 · **Depends on:** T020 · **Requirements:** MIL-01, MIL-02

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §3 (milestones and rules), `docs/API_SPEC.md` §6, `docs/AUTH_AND_PERMISSIONS.md` §6–7.

## Goal
Milestone CRUD, ordering, status, and server-side progress.

## Scope
- Migration for `milestones`.
- Shared schemas: `CreateMilestoneInput`, `UpdateMilestoneInput`, `MilestoneDto` (`percent`, `taskCounts { total, done }`), `MoveInput { afterId }`.
- `services/milestones.ts`: create (position at end), update (completing stamps `completed_at`, reopening clears it), move (fractional index), soft delete (clears `milestone_id` on tasks once tasks exist, in the same batch; implement the hook now as a no-op if the tasks table is absent and complete it in T022).
- Routes per `API_SPEC.md` §6. Project members (and admins with access) can write. Delete by author or admin.
- Progress queries: milestone percent = done public tasks ÷ public non-deleted tasks. Project progress = completed ÷ non-deleted milestones. Provide `getProjectProgress(projectId)` used by projects list and overview (update the T020 DTO fields).
- Emit `milestone.created` and `milestone.completed` activity events.

## Out of scope
UI (T026), tasks.

## Files you own
`apps/api/src/services/milestones.ts`, `routes/milestones.ts`, milestone schemas and migration.

## Acceptance criteria
- Zero tasks → 0%. Zero milestones → 0% project progress.
- Archived projects reject writes.
- Non-members get `404`. Members of other projects get `404`.
- Reordering many times keeps a consistent order (position strings).
- Completing a milestone emits exactly one `milestone.completed` event even if the request is retried with the same state.

## Tests
Integration tests for CRUD, ordering, progress math, permissions, retry idempotency.
