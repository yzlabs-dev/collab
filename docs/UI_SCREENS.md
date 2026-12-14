# UI Screens

Wireframes and layout rules for the redesign. Colours, type, spacing and component recipes are in `docs/UI_DESIGN_SYSTEM.md`. Behaviour and routes stay as in `docs/FRONTEND_DESIGN.md`.

Legend: `[ ]` control, `( )` avatar, `▸` collapsed, `▾` expanded, `●` presence or unread dot, `⋯` overflow menu, `+` create button. Widths in px are guides. Screens must adapt, not match exactly.

Screen IDs are used in tasks and in screenshot file names (`chat-conversation-mobile-dark.png`).

## S1. App shell

### Desktop (≥1024)

```
┌──────┬────────────────────────────────────────────────────────────┐
│ logo │  ⌕ Search…                       /          🔔   (A) ▾     │ 48px top bar, border-b line
├──────┼────────────────────────────────────────────────────────────┤
│ Home │                                                            │
│ Chat │                      page content                          │
│ Work │               (padding px-8, max width per page)           │
│ Proj │                                                            │
│ Cal  │                                                            │
│ ──── │                                                            │
│ Proj │                                                            │
│  A   │                                                            │
│  B   │                                                            │
│      │                                                            │
│ ADMIN│                                                            │
│ [«]  │                                                            │
└──────┴────────────────────────────────────────────────────────────┘
 232px expanded (≥1280 default) / 56px collapsed icon rail (1024–1279 default)
```

- Sidebar is `bg-surface`, separated from content by `border-r border-line`. Nav rows: icon + label, `h-9`, active row `bg-surface-active` with the 2px accent indicator. Collapsed: icon only with tooltip.
- Order: Home, Chat, My work, Projects, Calendar. Then a "Projects" section header with a "+" (admins only) and the project list, then (admins) Admin section: Members, Invites. Settings and theme live in the avatar menu. Footer: collapse/expand toggle.
- The duplicated "Projects" heading seen today is removed: the nav item "Projects" opens the list, the section below lists individual projects without a second "Projects" label (use a muted `text-xs` "Your projects" header).
- Top bar: search field (`secondary`-style, 320px max, shows `/` kbd hint on desktop), bell, avatar menu button (avatar only, no bordered box). Avatar menu: name and email, Profile, Devices, Notifications, Theme (Dark/Light/System radio items), Install app (when available), Sign out.
- Search field and bell have no border box except the search field's `border-border` (it is a control).

### Workspace pages (chat and notes): full bleed

Pages set `layout: 'bleed'` in route data. The shell then renders `<main>` with **no padding and no max width**, and the page fills `height: calc(100dvh - 48px)` with its own panes. All other pages keep normal padding.

### Mobile (<1024)

```
┌─────────────────────────────┐
│ [←] Title / logo   ⌕  🔔 (A)│ 52px top bar
├─────────────────────────────┤
│                             │
│         page content        │
│                             │
├─────────────────────────────┤
│ Home  Chat  Projects  Cal  Me│ 56px bottom nav, 5 items
└─────────────────────────────┘
```

- Bottom nav: Home, Chat, Projects, Calendar, Me. Icons 22px, label `text-[11px]`, active item uses `text-accent-fg` plus a 2px top indicator. Unread chat count badge on Chat.
- "Me" opens `/me` which becomes a hub page: My tasks, Todos, Notes, Documents, Reminders, Settings, Admin (admins). Each is a large row with icon, label and chevron.
- Top bar on mobile: on top-level pages shows the page title, search icon button (opens full-screen search), bell, avatar. On drill-down pages (a conversation, a note, a task) shows a back arrow and the item title. Search field is not shown inline on mobile.
- **Immersive screens** hide the bottom nav: an open conversation and an open note editor. They provide their own back arrow.
- Respect safe-area insets (`env(safe-area-inset-*)`) for the bottom nav and composer.

## S2. Chat

### Desktop

```
┌──────┬────────────────┬──────────────────────────────────────────────┐
│ rail │ Chat        ⋯  │ # general                    topic…   👥 3 ⌕ │ 48px header, border-b line
│      │ ⌕ Find…        ├──────────────────────────────────────────────┤
│      │                │                                              │
│      │ DIRECT MESSAGES +                       ─── Today ───         │
│      │  (P)● Prajith  │  (A) You  1:29 PM                            │
│      │  (S)  Sara  2  │      No the notification didn't trigger      │
│      │ CHANNELS      +│  (P) Prajith P  1:29 PM       [😀][✎][⋯]    │ hover toolbar (floating)
│      │  # general     │      Ok!                                     │
│      │ PROJECTS       │      👍 2  ＋                                │
│      │  ▾ Collab      │                                              │
│      │    # general   │  ─────────── New ───────────                 │
│      │ SIDE CHATS     │                                              │
│      │  ▸ Task: …     │ ┌──────────────────────────────────────────┐ │
│      │                │ │ +  Message #general              😊  ➤  │ │ composer
│      │ (A) You  ⚙     │ └──────────────────────────────────────────┘ │
└──────┴────────────────┴──────────────────────────────────────────────┘
        260px secondary sidebar          flexible message pane
```

Rules:

- Secondary sidebar `bg-surface`, `border-r border-line`. Message pane `bg-bg`. No cards, no outer padding, no outer border.
- Sidebar sections: Direct messages, Channels (workspace), Projects (collapsible per project, channels nested), Side chats. Each header is `text-xs uppercase` with a "+" icon button (DMs: New DM, Channels: New channel / Browse channels in a menu, Side chats: no "+"). A "Find…" field filters the list locally (Ctrl+click unnecessary).
- Rows: `h-8`, channel `#` icon or avatar 20px, unread rows are `font-semibold text-text`, others `text-text-muted`. Unread count badge on the right, mention count in the danger-solid badge. Selected: `bg-surface-active` plus accent indicator. Row `⋯` menu appears on hover (mute, mark read, leave/archive).
- Footer of the sidebar: current user avatar with presence and a settings icon (opens Settings → Chat).
- Opening `/chat` with no channel selected: auto-open the most recently visited channel (store in `localStorage`), else `#general`. Only show the "No conversations" empty state when the user has no channels at all.
- Header (48px): channel icon + name, topic (truncated, muted), members button (avatar stack and count, opens a popover list), search icon (opens a channel search popover), `⋯` menu (mute, side chats, archive, delete). The members count button replaces "2 members" bordered button.

### Message rows

```
 (A)  Anand  1:29 PM                          ┌ 😀 ✎ ⋯ ┐   ← floating toolbar, top-right of the row, on hover/focus-within
      No the notification didn't trigger
      👍 2   ❤ 1   ＋
 ·    follow-up from same author within 5 min (no avatar, hover shows time at left, 36px gutter)
```

- Row: `group relative flex gap-3 px-4 py-0.5 hover:bg-surface-hover/60` (hover wash only on desktop). First message of a group has avatar (36px), name `text-sm font-semibold`, time `text-xs text-subtle` tabular. Follow-up messages (same author, within 5 minutes, no day break) hide avatar and header and show the time on hover in the gutter.
- Text is `text-base` (15px), `leading-[22px]`, `text-text`. Paragraph spacing inside a message `mt-1`, **no extra margins**, `whitespace-pre-wrap` handled by the Markdown renderer so single newlines do not create tall gaps. Message row vertical rhythm: 2px between grouped messages, 16px between groups.
- Hover toolbar: `absolute -top-3 right-4 flex rounded-md border border-line bg-surface-raised shadow-sm`, icon buttons 28px (React, Edit [own], More). Visible on `group-hover` and `group-focus-within`, hidden otherwise (`hidden group-hover:flex group-focus-within:flex`), **never reserving space**. On mobile: long-press (500ms) opens a bottom sheet with actions (React, Copy, Edit, Delete) and a quick-reaction row. `⋯` menu holds Edit, Delete, Copy link.
- Reactions: pills `h-6 rounded-full px-2 text-xs bg-surface-active`, own reaction `bg-accent-soft text-accent-fg ring-1 ring-accent/40`, count tabular. "＋" opens an emoji popover (curated set, then text field). Pills wrap, 4px gap.
- Mentions: `rounded px-1 bg-mention text-accent-fg font-medium`. Mention of the viewer also gives the row `bg-accent-soft` and a 2px accent left edge.
- Edited marker `(edited)` in `text-xs text-subtle` inline after the text. Deleted: italic muted one line, no toolbar.
- Pending (optimistic) rows at 60% opacity with a small clock icon. Failed rows: red text "Failed to send" with Retry and Delete as ghost buttons.
- Day separator: centred label on a `border-t border-line`, label `bg-bg px-3 text-xs text-muted`. Unread divider: same style in `text-danger` with the word "New".
- System messages ("Maria created task …"): single line, `text-sm text-muted`, small icon, chips inline.
- Attachments: images as rounded 12px thumbnails (max 320×240, click opens preview). Files as a compact chip: icon, name, size, download icon. Polls: card `bg-surface-raised rounded-lg p-3 max-w-md` with options as full-width rows and result bars (text percentages visible).
- "Seen by": avatars 16px right-aligned under the last message, tooltip "Seen by …". No text label.
- Typing indicator: single line above the composer, `text-xs text-muted`, animated dots (static under reduced motion), reserved height 20px so the layout never jumps.
- "Jump to latest" floating pill bottom-centre above the composer when scrolled up, with unread count.

### Composer

```
┌────────────────────────────────────────────────────┐
│ [file chip ×] [file chip ×]                        │  pending attachments (only when present)
│ +   Message #general                          ➤    │
└────────────────────────────────────────────────────┘
```

- Container `bg-surface-raised border border-border rounded-xl mx-4 mb-4` (mobile `mx-2 mb-2`), focus ring on the container via `focus-within`. Textarea has no border of its own, auto-grows from 1 line to 8 lines.
- Left "+" icon button opens a menu: Upload file, Share document (DMs only), Poll, Reminder. Items that map to slash commands insert the command into the textarea.
- Right: emoji button (desktop only) and a send icon button. The send button is disabled and muted when empty, `bg-accent text-accent-text` when there is content. **No text "Send" button and no separate "Share document" button.**
- **No persistent helper paragraph.** Placeholder is `Message #general` (or `Message Prajith`). The hint about `@`, `/` and Shift+Enter appears in the "+" menu footer and in a tooltip on the textarea only the first time (store a `seenComposerHint` flag).
- `@` popover: anchored above the caret, `w-72 max-h-64`, sections Users then Items, selected row `bg-surface-active`, shows avatar or type icon plus label plus muted detail. `/` popover: same shell, rows show `/command` in mono, description, usage in muted. Both are `role="listbox"` driven by the textarea (`aria-activedescendant`), as today.
- Drag-over state: dashed `border-accent` overlay over the whole pane with "Drop files to attach".

### Mobile chat

Two separate screens (two routes), never stacked:

```
 /chat  (list)                         /chat/:id (conversation)
┌───────────────────────────┐        ┌───────────────────────────┐
│ Chat                  +  ⌕│        │ [←] # general      👥  ⋯  │
│ ⌕ Find…                   │        ├───────────────────────────┤
│ DIRECT MESSAGES           │        │  messages (full width)    │
│ (P)● Prajith       1:29 PM│        │                           │
│      Ok!                ② │        │                           │
│ CHANNELS                  │        │ ┌───────────────────────┐ │
│ # general                 │        │ │ +  Message…       ➤   │ │
│ PROJECTS                  │        │ └───────────────────────┘ │
│ ▾ Collab                  │        └───────────────────────────┘
│   # general               │         bottom nav hidden here
├───────────────────────────┤
│ Home Chat Proj Cal  Me    │
└───────────────────────────┘
```

- In the list, each DM/channel row is 56px tall on mobile with a last-message preview line (muted, one line) and time at right. Top-right "+" opens a bottom sheet: New message, New channel, Browse channels.
- The conversation top bar shows a back arrow to `/chat`. Members and channel menu open as bottom sheets.
- The composer sits above the keyboard (use `dvh` and `visualViewport` if needed) and above the safe-area inset.

## S3. Notes

### Desktop

```
┌──────┬────────────────────┬──────────────────────────────────────────────┐
│ rail │ Notes (Collab)  +▾ │  Collab / Design / Draft Notes      Saved  ⋯ │ breadcrumb + status
│      │ ⌕ Filter…          ├──────────────────────────────────────────────┤
│      │                    │                                              │
│      │ ▾ 📁 Design    (3) │      Untitled note                           │ 32px title
│      │    ▸ Drafts    (1) │      🔒 Private · Edited just now · v10      │ quiet meta line
│      │      Draft Notes   │                                              │
│      │      Moodboard     │      this is a test notes                    │
│      │ ▸ 📁 Meetings  (5) │                                              │
│      │ ▸ 📁 Research  (2) │      Type '/' for commands…                  │
│      │   Roadmap          │                                              │
│      │   Untitled note    │                                              │
└──────┴────────────────────┴──────────────────────────────────────────────┘
        260px tree + notes            editor column max-w 46rem, centred
```

Rules:

- **One tree, folders and notes together** in the secondary sidebar, like a file explorer. Folders first (sorted by name), then notes (sorted by last edited). No separate "all notes" list in the sidebar. A "Recent" section at the top lists the 5 last edited notes (collapsible).
- Rows `h-8`. Folder rows: chevron, folder icon, name, muted note count. Note rows: file-text icon, title (ellipsis), lock icon for private. Selected note `bg-surface-active` with accent indicator. Indentation 12px per level with faint vertical guide lines (`border-l border-line`).
- Header "+" menu: New note, New folder. Right-clicking or `⋯` on a folder: New note here, New subfolder, Rename, Move to…, Delete. On a note: Rename, Move to…, Make public (private only), Duplicate, Delete. Keep the existing `MoveToDialog` and Folder dialogs. Add **drag a note or folder onto a folder to move it** (pointer only; `Move to…` is the keyboard alternative and stays).
- "Filter…" field filters the tree by title as you type (client-side, includes matches inside collapsed folders by auto-expanding). Full-text search remains in global search.
- **Quick switcher** (`Ctrl/Cmd+O`): centred dialog `max-w-lg`, a text field, results list of notes in the current scope with folder path in muted text, arrow keys and Enter, `Esc` closes. Opens the note via the router.
- Breadcrumb in the editor header: `Scope / Folder / Subfolder` where each folder segment is a link that opens the folder in the tree. The note title is not part of the breadcrumb (it is the page title below).
- Clicking a folder expands or collapses it. Double-click is never required. The tree remembers expanded folders per scope in `localStorage`.
- The sidebar can be collapsed with `[` or a header chevron and resized by dragging its right edge (store width).
- When no note is open: centred empty state "Select a note or create one" with a primary "New note".

### Mobile notes

```
 notes list (tree)                       editor
┌───────────────────────────┐        ┌───────────────────────────┐
│ Notes · Collab        +  ⌕│        │ [←] Design / Drafts  ⋯    │
│ Recent                    │        ├───────────────────────────┤
│  Untitled note            │        │ Untitled note             │
│ ▾ 📁 Design           (3) │        │ 🔒 Private · Saved        │
│    Draft Notes            │        │                           │
│ ▸ 📁 Meetings         (5) │        │ body text …               │
├───────────────────────────┤        ├───────────────────────────┤
│ Home Chat Proj Cal  Me    │        │ B I S  H  •  ☑  ⌘ link ▸ │ keyboard-attached format bar
└───────────────────────────┘        └───────────────────────────┘
```

- The tree is a full-screen list (same component, larger rows 48px). The "+" opens a bottom sheet: New note, New folder. Folder rows are tappable to expand. A long-press (or `⋯`) opens the folder or note actions sheet.
- The editor is a separate route with a back arrow and breadcrumb. Bottom nav hidden.
- A **compact format bar** is pinned above the on-screen keyboard (use `visualViewport` to position). It shows B, I, S, heading menu, bullet, checklist, link and a "more" overflow. It appears only while the editor has focus on coarse pointers.

### S3a. Editor page

- Page background `bg-bg`. Column `max-w-[46rem] mx-auto px-4 sm:px-8 pt-8 pb-32`.
- Title: borderless `<input>` styled as an `h1` (`note-title`), placeholder "Untitled", Enter moves focus into the body.
- Meta line under title: visibility badge (icon + text), "Edited 2 min ago", version, and a status text (`Saving…`/`Saved`/error) all `text-xs text-subtle`. "Make public" moves into the `⋯` menu for private project notes (with confirmation).
- Body: Tiptap editable, **no border, no background box, no outline** (`focus-visible` ring is applied to the whole column using `:focus-within` on a wrapper at 2px `outline-offset` only when navigated by keyboard, not as a second inner box). Typography `note-body`. Headings h1–h3 `font-semibold` with generous top margin (`mt-8`, `mt-6`, `mt-5`). Lists, checklists (custom checkbox 18px with strikethrough muted when done), blockquote (`border-l-2 border-line pl-4 text-muted`), inline code (`bg-surface-active rounded px-1 font-mono text-[0.9em]`), code block (`bg-surface rounded-lg p-4 font-mono text-sm`), table (borders `line`, header `bg-surface`, cells `px-3 py-2`), horizontal rule `border-line my-6`, links `text-accent-fg underline-offset-2 hover:underline`.
- Placeholder in an empty paragraph: "Type '/' for commands…" (`text-subtle`).
- **Selection (bubble) toolbar**: appears above a non-empty text selection: Bold, Italic, Strike, Code, Link, a "Text" dropdown (Paragraph, H1, H2, H3, bullet, numbered, checklist, quote). `bg-surface-raised border border-line rounded-lg shadow-md p-1`, 28px buttons with `aria-pressed`. Keyboard: `Esc` hides it and keeps selection. It never appears on touch devices (the compact bottom bar is used instead).
- **Slash menu**: typing `/` at the start of an empty block (or after a space) opens a popover with filterable items: Text, Heading 1/2/3, Bulleted list, Numbered list, To-do list, Quote, Code block, Table, Divider. Icon, name, short description, Markdown hint in muted (`#`, `-`, `1.`, `[ ]`, `>`, ```` ``` ````). Arrow keys, Enter, Esc. `role="listbox"` with `aria-activedescendant`, announces result count. Typing filters. Selecting removes the slash text and applies the block.
- Markdown shortcuts from Tiptap input rules keep working (`# `, `- `, `1. `, `[] `, `> `, ``` ``` ```). Keep the existing shortcut set (Ctrl/Cmd+B/I, Ctrl/Cmd+K link, Ctrl/Cmd+Alt+M toggles Markdown source).
- **Markdown source mode** lives in the header `⋯` menu ("View Markdown source", toggle). The source editor is a monospaced textarea in the same borderless column, with the same autosave. The old always-visible "Markdown" button and the shortcuts paragraph are removed (shortcuts appear in a "Keyboard shortcuts" menu item that opens a small dialog).
- Conflict banner (`version_conflict`): inline banner at the top of the column, `bg-accent-soft` or `bg-surface-raised` with warning icon, buttons "Reload their version" and "Overwrite". Keep current logic.
- Desktop: **no permanent toolbar**. Optional "Aa" toggle in the header `⋯` menu to pin a toolbar (stored per user) for people who want one. If pinned, it is a single compact row, not a bordered two-row block.

## S4. Projects and board

### Project header and tabs (desktop and mobile)

```
 Collab                                              [Filter] [Board|List] [+ New task]
 The platform we are using right now.
 Overview  Board  Milestones  Notes  Documents  Chat  Calendar  Activity
 ──────────────────────────────────────────────────────────────────────
```

- Project title `text-2xl`, description one line muted (truncate, full text in Overview). Members avatar stack at right with a "+" for admins.
- Tabs: underline style, horizontally scrollable on mobile, selected tab scrolled into view.

### Board

```
 To do 3  +          In progress 1  +       In review 0  +         Done 12  +
┌────────────────┐  ┌────────────────┐     ┌────────────────┐     ┌────────────────┐
│ Fix login bug  │  │ Write copy     │     │                │     │ ✓ Setup        │
│ ↑ High   (A)   │  │ → Medium  (P)  │     │   No tasks     │     │                │
│ Due Mon  M2    │  └────────────────┘     │                │     └────────────────┘
└────────────────┘                          └────────────────┘
```

- Columns are `bg-surface rounded-xl p-2` (no border), min width 280px, equal flex, horizontally scrollable with `snap-x snap-mandatory` on mobile (one column ≈ 85vw). Column header: status name, count, "+" icon (quick add opens an inline input at the top of the column, replacing the always-visible "Add a task…" field and "+" button at the bottom).
- Cards `bg-surface-raised rounded-lg p-3 shadow-sm`, hover `bg-surface-hover`, title `text-sm font-medium` (2 lines max), footer row with priority icon + label, due date (overdue in `text-danger` with text "Overdue"), milestone chip, assignee avatar 20px, a lock icon for private tasks. The move menu is a `⋯` icon on hover/focus; keyboard drag stays.
- Filters: a single "Filter" button (badge with active count) opens a popover with assignee, priority, milestone, "private only". A search icon expands a search field inline. Active filters render as removable chips under the header. The four always-visible filter controls are removed.
- List view: dense table, 40px rows, sticky header, same filter button.

### Other project screens

- **Overview:** progress as a slim bar with percentage at the top, then a two-column grid of "Milestones", "Team progress", "Upcoming events", "Recent activity" using `bg-surface rounded-xl p-4` cards (single level, no nested cards, no borders).
- **Milestones:** rows with title, due date, progress bar and status toggle. Reorder handle visible on hover. "+" in the header.
- **Documents:** same folder tree sidebar pattern as notes (S3) on desktop and the same mobile list pattern.
- **Task detail:** right-hand sheet on desktop (`w-[480px]`), full screen on mobile. Title is borderless like the note title. Fields in a two-column property list (label muted, value ghost-select). Tabs: Todos, Comments, Chat, Activity.

## S5. Other screens

- **Home:** greeting `text-2xl`, then sections as single-level `bg-surface rounded-xl` cards: My tasks due soon, Today, Unread chats, Recent activity, Active projects.
- **My work / Me:** list rows, no cards inside cards.
- **Calendar:** toolbar row (prev, next, Today, title, view switch segmented control, project select, "+ New event"). Grid lines `border-line`, today highlighted with `bg-accent-soft` day number circle, event chips `bg-accent-soft text-accent-fg` with left 2px accent edge, overlays outlined with an icon.
- **Settings:** left list of sections on desktop, a single list page on mobile. Forms `max-w-2xl`. Theme picker shows three preview tiles (Dark, Light, System) with a radio role.
- **Notifications:** list rows with unread dot, grouped by day.
- **Login / invite:** centred `max-w-sm` panel on `bg-bg`, logo mark 48px, one primary "Continue with Google" button, no card border (just spacing).

## S6. Loading, empty and error states

- Every list: skeleton rows matching final row height. Empty: centred icon, title, one action. Error: inline message with a "Retry" ghost button. Offline banner is a slim 32px bar under the top bar (`bg-warning/15 text-warning`), not a bordered box.
