# U09 — Tasks, projects and remaining screens

**Depends on:** U03 (U02 primitives) · can run in parallel with U04–U08 · **Docs:** `docs/UI_SCREENS.md` S4–S6, `docs/UI_DESIGN_SYSTEM.md` §5, §6, §9

## Goal
Bring every other screen to the same quality bar. Split into sub-PRs if large, one screen group per commit.

## Scope (each with screenshots in both themes and viewports)
1. **Project shell** (`projects/[id]/+layout.svelte`): compact header (name, status badge, members stack, `⋯`), tabs row (Overview, Board, Milestones, Notes, Documents, Chat, Calendar) as underline tabs, horizontally scrollable on mobile, no card around the header. Project list page: rows or simple cards without borders, search, "New project" primary.
2. **Board:** soft columns (`bg-surface rounded-xl`, no borders), column header with count and `+` quick add at the top, task cards (`bg-surface-raised`, subtle shadow in light, `bg-surface-raised` step in dark, no outline), priority as a small coloured dot plus label on hover, assignee avatar, due date chip (danger when overdue), private lock icon. Filter popover (assignee, priority, milestone, search) replacing the always-visible filter row, active filters shown as removable chips. Drag and drop restyled (lift shadow, placeholder). Mobile: horizontally snap-scrolling columns 85vw wide with a status segmented control at the top for jumping.
3. **Task detail sheet:** right-side sheet on desktop (width 480–560), bottom sheet (full height) on mobile; title input, property rows (status, priority, assignee, milestone, due date) in a two-column list, description editor using the same editor component in a lighter configuration if available (otherwise a textarea), todos checklist, comments if present, activity at the bottom. Properties change inline with menus.
4. **Overview, milestones, documents:** overview with stat tiles (no borders, `bg-surface`), progress bars, upcoming list; milestones as rows with progress and due date, expandable task list; documents as a tree/list in the same style as notes with upload dropzone and file-type icons, preview in a dialog.
5. **Home, My work, Todos:** home with greeting line, "Due soon", "Mentions", recent activity, no heavy boxes; My work grouped by due date; todos list with large checkboxes, inline add field at the top ("Add a todo, Enter to save").
6. **Calendar:** month grid with day numbers, event chips (tonal, project colour), today highlighted with accent circle, agenda list on mobile (default view on `< md`) with a month toggle. Event dialog/sheet restyled. Week view if it exists keeps working.
7. **Settings and Admin:** settings in a two-column layout (left nav list, right content max `640px`) on desktop and list-to-detail on mobile; sections as headed groups with rows (label left, control right), no nested cards. Members and invites tables become responsive lists with avatars, role badges and row menus. Danger actions in a clearly separated group.
8. **Notifications page and bell popover:** grouped by day, unread dot, compact rows, "Mark all read" ghost button.
9. **Login, accept-invite, error pages:** centred, logo mark, product name, one primary "Continue with Google" button (standard Google-button rules: use the official multicolour G on a neutral button), short copy, themed. 404/500/offline pages with illustration-free empty states.
10. **Loading, empty and error states** everywhere: skeletons matching final layout, empty states with icon, one-line explanation and primary action, error states with retry.

## Rules
- No bordered cards; use surface steps. Max one primary button per view.
- Do not change data flow or API usage, only presentation and the interaction improvements listed.
- Replace every remaining `border border-border` on containers (grep) except form controls and outline buttons.

## Acceptance criteria
- Screenshots for all screens listed in `U00` that this task touches, in both themes, reviewed against `UI_SCREENS.md`.
- Board works with mouse, touch and keyboard (existing DnD tests updated and green). Task detail edits persist.
- `e2e/tests` for projects, tasks, calendar, settings, admin and the a11y route suite pass in both themes.
- Grep check: `border border-border` appears only on inputs, selects, textareas, outline buttons, checkboxes and similar controls.
