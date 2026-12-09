# T023 — Task comments API

**Phase:** 2 · **Depends on:** T022 · **Requirements:** TSK-04

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §3 (`task_comments`), `docs/API_SPEC.md` §7, `docs/REALTIME_CHAT.md` §6 (token format).

## Goal
Flat comments on public tasks with mention tokens.

## Scope
- Migration for `task_comments`.
- Shared schemas: `CreateCommentInput { body }`, `CommentDto`.
- Shared `mentions.ts` parser skeleton in `packages/shared` (`parseMentionTokens(body)` returning `{ type, id }[]`). T044 extends it with validation. Implement the parsing now since comments need it.
- `services/taskComments.ts`: create (public tasks only; private tasks return `422` or `404` for non-authors — comments on private tasks are not supported), list (oldest first, paginated), edit (author, sets `edited_at`), delete (author, or admin with project access).
- Mention validation for comments: only `user` tokens for project members and item tokens for **public items of the same project** are accepted. Others → `422`.
- Emit `task.commented` activity with the commentId and mentioned user ids in the payload.
- Body max 4000 characters.

## Out of scope
UI (T028), notifications (T060).

## Files you own
`apps/api/src/services/taskComments.ts`, `routes/taskComments.ts`, `packages/shared/src/mentions.ts` (parse only), comment schemas and migration.

## Acceptance criteria
- Users without access to the task get `404` on every comment endpoint.
- Others' comments cannot be edited. Admin can delete others' comments in projects they can access.
- Mentioning a non-project-member returns `422`.
- Deleted comments are excluded from lists.

## Tests
Integration tests plus parser unit tests (valid tokens, malformed tokens, duplicates, code blocks containing token-like text still parse as literal tokens — document the decision).
