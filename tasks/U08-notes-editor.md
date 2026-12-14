# U08 — Notes editor (Notion/Obsidian feel)

**Depends on:** U07 · **Docs:** `docs/UI_SCREENS.md` S3 "Editor", `docs/UI_DESIGN_SYSTEM.md` §3, §5, §8, §9

## Goal
A calm, borderless writing page: big title, comfortable body text, a `/` menu to insert blocks, a floating toolbar on selection, and Markdown source one click away. No permanent 14-button toolbar.

## Known problems today
`NoteEditor.svelte` renders a bordered box with a two-row toolbar and a double focus outline. No slash or bubble menu exists. Extensions live in `lib/features/notes/editor/extensions.ts` (StarterKit, TaskList/TaskItem, TableKit, Markdown).

## Scope
- Layout: page column `max-w-[760px]` centred, padding `px-6 lg:px-12 py-8`, no outer border, no inner box. Title is a separate `<input>` (or contenteditable h1) at 32px/semibold with placeholder "Untitled", Enter moves focus into the body. Under the title a quiet meta line (saved state, updated time, visibility badge as a small button opening the visibility menu, project). Body 16px/1.7 using `.markdown-note` styles.
- Header actions (right side of the breadcrumb row): saved-state text, Share/visibility, `⋯` menu with Markdown source toggle, Copy as Markdown, Download `.md`, Delete. Remove the old buttons row.
- **Slash menu** (Tiptap suggestion plugin, `@tiptap/suggestion`; add the dependency if missing, same major as other Tiptap packages): `/` at line start or after space opens a popover with filter-as-you-type. Items: Text, Heading 1/2/3, Bulleted list, Numbered list, To-do list, Quote, Code block, Divider, Table, Link to note (only if wiki links exist; otherwise omit). Each item has icon, label, hint, optional markdown shortcut. Keyboard: arrows, Enter, Esc. `role="listbox"` with `aria-activedescendant`.
- **Bubble menu** (`@tiptap/extension-bubble-menu`, or custom floating element if incompatible): appears on non-empty selection with Bold, Italic, Strike, Code, Link, Heading toggle, List toggle. Link opens an inline input in the same bubble (Enter apply, Esc cancel, remove button). Hidden on touch devices where the mobile bar is used.
- **Mobile format bar:** on `< lg` with a coarse pointer, a single-row horizontally scrollable bar above the on-screen keyboard (use `visualViewport` to position it) with Bold, Italic, Heading, Bullet, To-do, Link, Indent/Outdent, Undo, Redo and a `+` that opens the slash menu. 44px tall.
- Optional **pinned toolbar** (setting "Show formatting toolbar" in `Settings → Editor`, default off on desktop): one compact row, grouped with separators, using IconButtons. Keep it simple, can be a thin component reusing the same commands.
- **Markdown source mode:** toggle from the `⋯` menu and shortcut `Ctrl/Cmd+/`. Shows a monospace textarea with the same width and padding, round-trip through `tiptap-markdown` as today. Keep the existing sanitisation (DOMPurify) and the markdown round-trip tests green.
- Autosave and offline behaviour untouched. Saved state shows "Saving…/Saved/Offline – will sync" as quiet text, with `aria-live="polite"`.
- Task list items, tables (borders `border-line`, header `bg-surface`), code blocks (`bg-surface rounded-lg`), blockquote, hr, links, images (if supported) styled for both themes. Selection and caret use tokens. A subtle placeholder in the empty first paragraph: "Type '/' for commands".
- Focus: one visible focus indication only (no double outline). The editor itself shows no ring while typing, the title input and buttons keep theirs. Keep `aria-label`s on the editable region (`role="textbox"`, `aria-multiline`).
- Read-only notes (viewer cannot edit) render the same page without menus.
- Set `immersive: true` and `pageTitle` for mobile (U03 mechanism).

## Acceptance criteria
- Screenshots `notes-editor`, `notes-editor-slash`, `notes-editor-bubble` for both viewports and both themes match S3. No bordered editor box, no two-row toolbar visible by default.
- Every block available in the old toolbar can be created from the slash menu or bubble menu or keyboard shortcuts.
- `markdown-roundtrip.test.ts`, `note-editor.test.ts`, notes e2e and a11y suites pass. New tests: slash menu filtering and insertion, bubble menu link flow, mobile bar renders on coarse pointers.
- Typing performance unchanged on a 5,000-word note (no per-keystroke re-render of the whole tree).
- Axe clean in both themes.
