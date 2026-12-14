# U07 — Notes navigation (Obsidian style)

**Depends on:** U03 · **Docs:** `docs/UI_SCREENS.md` S3 (sidebar, tree, quick switcher, mobile), `docs/UI_DESIGN_SYSTEM.md` §5, §6, §8

## Goal
Notes feel like Obsidian: one tree of folders and notes in a resizable sidebar, a breadcrumb, a quick switcher, drag to move. Easy to find and move things.

## Scope
- Opt `notes` routes into `layout: 'bleed'`. Desktop: sidebar (default 260px, resizable 220–360, collapsible with a toggle and `Ctrl/Cmd+\`, state persisted) + editor pane, no outer padding or card borders.
- Rewrite `NotesWorkspace.svelte` (636 lines; split it up, target under 250 lines per file) and `lib/components/ui/FolderTree.svelte` and `NoteList.svelte`:
  - **One unified tree** with folders and notes together (notes sorted by title under their folder, folders first). Replace the separate folder tree + list. Visibility scope switch (Mine / Shared / Project) becomes a segmented control at the top of the sidebar.
  - Rows: 28px, chevron, folder/file icons, indent guides (`border-line`), selected row `bg-surface-active` with accent edge, hover actions (`+` new note here, `⋯`) that take no layout space when hidden.
  - Header: "Notes" title, `New note`, `New folder` icon buttons and a `⋯` menu (Collapse all, Sort).
  - Filter input at top that filters the tree live (match highlight, parents auto-expanded). Clear with `Esc`.
  - Breadcrumb above the editor (`Folder / Subfolder / Note`), each segment clickable. On mobile, truncated to the last two segments.
  - **Drag and drop**: notes and folders can be dragged onto a folder, with drop target highlight and auto-expand after 600ms hover. Keep `Move to…` in the row menu as the keyboard and touch alternative (existing dialog restyled). Persist through the existing API. Invalid drops (folder into itself or descendant) are refused visibly.
  - Context menu (right click and `⋯`): New note here, New folder here, Rename, Move to…, Duplicate (if API supports it, otherwise omit), Delete (confirm dialog).
  - **Quick switcher** `Ctrl/Cmd+O`: dialog with search over note titles and folder paths, arrow keys and Enter, recent notes first when the query is empty.
  - Keep ARIA tree semantics (`role="tree"`, `treeitem`, `aria-expanded`, roving tabindex, type-ahead, arrow keys, Home/End, `*` expand siblings, `F2` rename).
  - Inline rename (replace the row text with an input, Enter saves, Esc cancels).
  - Remember expanded folders and the last opened note (`localStorage`).
- Mobile (`< lg`): `/notes` is the list screen (the tree full width, large enough rows 44px via `coarse:`, a floating `+` button with New note / New folder). `/notes/[id]` is the editor screen only, immersive (U03 mechanism) with back arrow to `/notes`.
- Empty states: no notes yet ("Create your first note" primary button), empty folder, filter with no results.
- Keep optimistic updates, offline behaviour and existing API calls. Do not change data model or endpoints.

## Acceptance criteria
- Screenshots `notes-tree` (both viewports, both themes) match S3. No bordered boxes around the tree or list, no separate folder panel stacked above the list on mobile.
- A note three levels deep can be reached in two taps/clicks from the tree and moved by drag on desktop. Quick switcher opens a note in under 3 key presses.
- Existing tests (`folder-tree.test.ts`, `notes-*.test.ts`, `e2e/tests/notes*.spec.ts`, folders journey) updated and passing; new tests for filter, drag-drop move rules and quick switcher.
- Axe clean in both themes, tree keyboard behaviour unchanged.
