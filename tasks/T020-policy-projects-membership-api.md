# T020 — Policy module, projects and membership API

**Phase:** 2 · **Depends on:** T010, T019 · **Requirements:** PRJ-01, PRJ-02, PRJ-04, PRJ-05, ROL-03, ROL-04

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §6–7, §11, `docs/DATA_MODEL.md` §3, §9, `docs/API_SPEC.md` §5.

## Goal
The central policy module that all later tasks reuse, plus projects and project membership.

## Scope
- `policy/` module:
  - `scoped.ts`: pure `canRead`, `canEdit`, `canDelete`, `canPublish` for `ScopedItem` per §6.2 and the matrix in §7.
  - `project.ts`: `canAccessProject`, admin-only guard helper.
  - `sql.ts`: builders for the canonical predicates in `DATA_MODEL.md` §9 (`projectAccessSql`, `scopedReadSql(alias)`), used in list and search queries.
  - `loaders.ts`: helpers like `loadScopedItemOr404(...)` that return `404` for inaccessible items.
  - Archived-project check helper (`assertProjectWritable` → `409 project_archived`).
- Migration for `projects` and `project_members`.
- Shared schemas: `CreateProjectInput`, `UpdateProjectInput`, `ProjectDto`, `ProjectOverviewDto` (progress fields may be zero until milestones and tasks exist).
- Routes per `API_SPEC.md` §5, admin-only for create, edit, archive, unarchive, member add and remove.
- Creating a project creates its `#general` project channel and `channel_members` rows for initial members in one batch. (The `channels` and `channel_members` tables exist from T011. If the channel columns required for `kind='project'` are missing, add a migration extending them per `DATA_MODEL.md` §5, but do not recreate the tables.)
- Adding a member adds their `channel_members` rows for the project's channels. Removing deletes them (and for project-parented side chats when they exist). One batch each. Hook `ChannelDO.invalidateMembers` as a no-op interface until T041.
- Lazy admin channel access per `AUTH_AND_PERMISSIONS.md` §6.3 (service function `ensureAdminChannelAccess(admin, projectId)`; call it from `GET /projects/:id`).
- Emit activity events: `project.created|archived|unarchived|member_added|member_removed`.

## Out of scope
Milestones, tasks, UI.

## Files you own
`apps/api/src/policy/*`, `services/projects.ts`, `routes/projects.ts`, project schemas and migration.

## Acceptance criteria
- Members list only their projects. Admins list all. Non-members get `404` on `GET /projects/:id`.
- Removing a member immediately removes access, including to their own private items in that project (tested once items exist; add the policy unit test now).
- `policy/` has ≥95% line coverage via unit tests that cover every cell in the permission matrix applicable to scoped items.
- The SQL predicates and the pure functions agree (property or table test running both on the same fixtures).
- Archived project writes return `409 project_archived`.

## Tests
Unit tests (policy), integration tests (routes, batch atomicity, channel membership sync), permission suite entries for projects.
