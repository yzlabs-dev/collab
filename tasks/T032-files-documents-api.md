# T032 — Files and documents API

**Phase:** 3 · **Depends on:** T020, T030 · **Requirements:** DOC-01, DOC-02, DOC-03, DOC-04, DOC-06

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §4, `docs/API_SPEC.md` §9, `docs/AUTH_AND_PERMISSIONS.md` §6–7, §8, `docs/ARCHITECTURE.md` §13, `docs/DECISIONS.md` D37, O21.

## Goal
Upload, store in R2, and serve files securely, with documents organized in folders on top.

## Scope
- Migration for `files`, `documents` (including `folder_id`), and FTS5 `documents_fts` with triggers. The `folders` table already exists from T030; do not recreate it.
- Use `assertFolderInScope` from T030's folder service with `kind = 'document'` to validate `folderId` on upload and move. Document folders are the same shared tree with a different kind.
- Upload pipeline (`POST /documents` and `POST /files`): stream the multipart body to R2 without buffering the whole file. Enforce 25 MB from `Content-Length` **and** while streaming (abort and clean up on overflow → `413`). Verify current Workers request-size limits and record them.
- Type checks: derive and store the server-detected MIME type from content sniffing of magic bytes plus extension. Denylist executables, scripts, HTML, SVG, JS and similar → `415`. Sanitize filenames (strip paths and control characters, limit length).
- R2 key `files/{yyyy}/{mm}/{fileId}`.
- `services/files.ts` with the access decision from `AUTH_AND_PERMISSIONS.md` §8 as a single function `canReadFile(actor, fileId)` (document grant OR message-attachment grant; the attachment branch returns false until T048 adds attachments, but the function and its tests exist now). Unattached uploads readable only by the uploader.
- Download and preview endpoints stream from R2 with the headers in §8 (`nosniff`, sandbox CSP, `Cache-Control: private, no-store`, correct `Content-Disposition`). Preview only for PNG, JPEG, GIF, WebP, PDF.
- Documents: create (personal forces `private`; `folderId` must be a document folder in the same scope), list (`scopedReadSql`, filter by `folderId` or `root`, `q` on name), get, rename/move (uploader or admin), publish, delete (rules in matrix; soft delete the document, keep the file while any attachment references it, hourly cron removes unreferenced files after retention).
- Hourly cron job `cron/orphan-files.ts`: delete files with no document and no attachment older than 24 h (R2 + soft delete row).
- Emit `document.uploaded` for public project documents.

## Out of scope
UI (T033), chat attachments and DM sharing (T048), folder CRUD endpoints (T030).

## Files you own
`apps/api/src/services/{files,documents}.ts`, `routes/{files,documents}.ts`, `cron/orphan-files.ts`, document schemas and migration.

## Acceptance criteria
- A 25 MB + 1 byte upload is rejected without leaving an R2 object.
- A `.html` or `.svg` upload is rejected. A renamed `.exe` as `.png` is rejected by sniffing.
- Download of a private document by another user or an admin returns `404`.
- A document cannot reference a note folder, another scope's folder, or a deleted folder; moving never changes scope or visibility.
- Response headers on download/preview match the spec exactly.
- Orphan cron removes only unreferenced, old files.

## Tests
Integration tests for size limits, type checks, header assertions, access (all actors), folder validation, cron behavior. Use R2 local simulation.
