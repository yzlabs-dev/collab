# T031 — Notes editor UI

**Phase:** 3 · **Depends on:** T025, T030 · **Requirements:** NOTE-01, NOTE-02, NOTE-03, NOTE-04, NOTE-05, NOTE-06

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §1, §5, §6.7, §10, `docs/API_SPEC.md` §9.

## Goal
Project and personal notes with a folder tree and a Notion/Obsidian-style Markdown editor.

## Scope
- Routes `/projects/[id]/notes`, `/projects/[id]/notes/[noteId]`, `/me/notes`, `/me/notes/[noteId]`, with `?folder=<id>` preserving the selected folder. Shared feature components for both scopes.
- Folder tree (shared `FolderTree` component): nested folders per scope, keyboard navigation, "New folder", rename, move and delete menus. Drag and drop onto a folder is optional; the "Move to…" menu is the required keyboard alternative. Deleting a non-empty folder explains that it must be emptied first.
- List: search box (whole scope, not just the selected folder), "New note", rows with title, updated time, visibility badge (lock icon + text for private).
- Editor: Tiptap (lazy-loaded) with StarterKit, task list, table, link, code block. Toolbar with labels and tooltips. Keyboard shortcuts. A Markdown source toggle that edits raw Markdown.
- Markdown is the stored format: choose and verify a Tiptap Markdown (de)serializer that round-trips the supported formatting from NOTE-02 without loss. Write round-trip tests for each construct. Document known limitations.
- Autosave: debounce 1.5 s, status text "Saving… / Saved / Failed" in a polite live region, sends `version`. On `409`, show the conflict banner with **Reload their version** (offer to copy local content) and **Overwrite**.
- Visibility badge, "Make public" for private project notes (confirm that it can't be undone). Creating a note uses the selected folder; moving a note between folders uses `PATCH /notes/:id` with `version`.
- Read-only mode in archived projects.
- Links: `http(s)`, `mailto:` only. No raw HTML, no images in the MVP.
- Rendering of Markdown for read-only contexts uses the shared sanitizing renderer (create `lib/markdown/render.ts` with DOMPurify, reused by chat in T043).

## Out of scope
Mentions inside notes, version history.

## Files you own
`apps/web/src/routes/(app)/{projects/[id]/notes,me/notes}/**`, `lib/features/notes/*`, `lib/components/ui/FolderTree*`, `lib/markdown/*`.

## Acceptance criteria
- The folder tree is a `role="tree"` with arrow-key navigation, and every drag action has a menu alternative.
- Editor is keyboard operable and announces formatting changes where relevant. Toolbar buttons have accessible names and pressed states.
- Pasting HTML or script content never yields executable markup.
- Autosave doesn't lose keystrokes typed during a save.
- The editor bundle is code-split and not loaded on non-note routes.

## Tests
Round-trip serializer tests, component tests for the folder tree, autosave and conflict banner. Playwright: E2E-09 including folder navigation and moving a note.
