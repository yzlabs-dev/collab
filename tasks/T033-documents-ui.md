# T033 — Documents UI

**Phase:** 3 · **Depends on:** T025, T031, T032 · **Requirements:** DOC-01, DOC-02, DOC-03, DOC-06

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §5, §6.8, §10, `docs/API_SPEC.md` §9.

## Goal
Documents tab for projects and personal space, organized in folders.

## Scope
- Routes `/projects/[id]/documents` and `/me/documents`, with `?folder=<id>` preserving the selected folder (shared components).
- Folder tree beside the list, reusing the `FolderTree` component and interactions from T031: create, rename, move, delete, keyboard navigation, and a "Move to…" alternative to drag and drop.
- Grid and list toggle. Item: name, type icon + text label, size, uploader, date, visibility badge.
- Upload: button and drag-and-drop zone, multi-file, per-file progress with cancel, client-side pre-checks for size (25 MB) and obviously blocked extensions with friendly errors, server errors displayed inline. Uploads go into the selected folder; choose visibility on upload (default public in projects, forced private in personal).
- Move files between folders with a "Move to…" menu or drag and drop (keyboard alternative required).
- Preview dialog for images and PDFs (use the `/preview` endpoint in an `<img>` or `<object>`/`<iframe sandbox>` as appropriate). Others show a download button.
- Rename inline, delete with confirmation, "Make public" for private (confirm irreversibility).
- Search by name across the whole scope.
- Read-only in archived projects.

## Out of scope
Chat attachments (T048), a separate documents folder model (the tree is shared with notes).

## Files you own
`apps/web/src/routes/(app)/{projects/[id]/documents,me/documents}/**`, `lib/features/documents/*`.

## Acceptance criteria
- Upload progress is announced politely. Cancel actually aborts the request.
- The dropzone is also usable via keyboard (button).
- The folder tree is keyboard operable and every move has a menu alternative.
- Deleting a non-empty folder explains that it must be emptied first.
- Previews never execute content (sandboxed).
- A user without access sees the generic not-found page.

## Tests
Component tests for the dropzone validation, list and folder tree. Playwright: E2E-07 (upload into a folder, move a file, reject large or blocked file, preview image).
