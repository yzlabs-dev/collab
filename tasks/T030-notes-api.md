# T030 — Notes API and folders

**Phase:** 3 · **Depends on:** T020 · **Requirements:** NOTE-01, NOTE-03, NOTE-05, NOTE-06

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §4, §8–9, `docs/API_SPEC.md` §9, `docs/AUTH_AND_PERMISSIONS.md` §6–7, `docs/DECISIONS.md` D37, O21.

## Goal
Markdown notes in project or personal scope, organized in nested folders, with visibility, optimistic concurrency and FTS. The `folders` table and its CRUD API are created here and shared with documents (T032).

## Scope
- Migration for the shared `folders` table (`kind = 'note'|'document'`), `notes.folder_id`, `notes`, and FTS5 `notes_fts` with triggers (hand-written SQL). Do not create a separate folder table for documents.
- Shared schemas: `CreateNoteInput`, `UpdateNoteInput` (with `version` and optional `folderId`), `NoteDto`, `NoteListItemDto` (no body), `FolderDto`, `CreateFolderInput`, `UpdateFolderInput`.
- `services/folders.ts`: list/create/rename/move/delete for a required `kind` and scope. Enforce the rules in `DATA_MODEL.md` §4 and `AUTH_AND_PERMISSIONS.md` §6.2 rule 11: parent kind/scope match, no cycles, unique sibling names (`409 name_taken`), empty-delete only (`409 folder_not_empty`), personal owner-only, project members may create/rename/move, creator or admin may delete. Export `assertFolderInScope(db, kind, projectId, folderId, actor)` for T032.
- `services/notes.ts`: create (personal forces `private`; `folderId` must be a note folder in the same scope), list (metadata only, `scopedReadSql`, filter by `folderId` or `root`, sorted by `updated_at` desc, optional `q` via FTS), get, update with `version` check (`409 version_conflict` returning the server copy) including moving between folders, publish (author, private → public), soft delete.
- Body limit 500 KB. Title required (1–200 chars). Store Markdown as sent after normalizing line endings. **No HTML sanitization at write time** (rendering sanitizes), but reject bodies containing NUL bytes.
- Public notes editable by any project member (`last_edited_by` updated). Delete by author or admin.
- Emit `note.created` and `note.updated` activity events for **public** project notes only (throttle `note.updated` to at most one per author per note per 10 minutes via a check in the service).
- Routes per `API_SPEC.md` §9 for both `/folders` and `/notes`.

## Out of scope
Editor UI (T031), binding document folders (T032), mentions inside notes (not in MVP), search endpoint (T034).

## Files you own
`apps/api/src/services/{notes,folders}.ts`, `routes/{notes,folders}.ts`, note and folder schemas, migration.

## Acceptance criteria
- Private and personal notes are invisible to everyone but the author (including admins, including FTS `q`).
- Folder trees are scoped: a personal folder is invisible to others; a project folder is visible to anyone with project access, and private notes inside it remain visible only to their author.
- A note cannot reference a folder of another kind or scope; moving a note never changes its scope or visibility.
- Deleting a non-empty folder returns `409 folder_not_empty`; moving a folder into its own descendant returns `422`; duplicate sibling names return `409 name_taken`.
- Two concurrent updates from the same base version: one succeeds, one gets `409` with the current copy.
- List responses never include bodies.
- Archived projects reject writes with `409 project_archived`.

## Tests
Integration tests for concurrency, visibility, FTS filtering, throttled activity, and every folder rule. Permission suite entries for notes and folders.
