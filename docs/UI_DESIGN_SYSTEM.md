# UI Design System

Status: **authoritative for all visual work.** Where this file disagrees with `docs/FRONTEND_DESIGN.md` §3 (tokens), §5 (components) or §10 (touch targets, borders), this file wins. Behaviour, routes and data flow in `FRONTEND_DESIGN.md` are unchanged.

Read together with `docs/UI_SCREENS.md` (wireframes) and your task file in `tasks/U##-*.md`.

## 1. Direction

collab should feel calm, fast and obvious. Four references, each for one job. Take the interaction patterns and spatial logic. Never copy anyone's brand assets, logos or exact colours.

| Area | Reference | What to take |
|---|---|---|
| Chat | Discord | Full-bleed panes, compact message rows, hover toolbar, pill reactions, "+" next to section headers, mobile list → conversation navigation |
| Notes navigation | Obsidian | Persistent file tree, breadcrumbs, quick switcher, everything one click away |
| Notes editor | Notion | Borderless page, big title, `/` block menu, floating selection toolbar, no permanent toolbar |
| Lists and board | Linear | Dense rows, soft column surfaces, quiet chrome, keyboard friendly |

Principles, in priority order:

1. **Content first.** Chrome (borders, toolbars, helper text) is quiet. The message, the note, the task is the loudest thing on screen.
2. **Surfaces, not outlines.** Separate areas with a small background step or a faint divider. Do not wrap things in bordered boxes.
3. **One obvious next action.** Each screen has at most one filled primary button. Secondary actions are ghost buttons or icons.
4. **Show on demand.** Rarely used controls appear on hover, focus, selection or inside a menu. Never reserve layout space for them.
5. **Same pattern, same place.** Creating something is always a "+" in the section header. Row actions are always a "…" menu or a hover toolbar.
6. **Accessible by construction.** Contrast, focus, keyboard and reduced motion rules in §10 are not optional and not negotiable for style.

## 2. Themes

Three user choices, stored in `localStorage('theme')` and applied before first paint by the inline script in `app.html` (keep it):

| Choice | Behaviour |
|---|---|
| **Dark** (default) | Always dark |
| **Light** | Always light |
| **System** | Follows `prefers-color-scheme` live |

Rules for every task:

- Both themes are first-class. **Every UI change is reviewed in dark and light** (screenshots, see `U00`). A screen that only looks right in dark is not done.
- Components use semantic tokens only (`bg-surface`, `text-muted`, …). No hex, no `rgb()`, no Tailwind palette colours (`bg-slate-800`, `text-blue-500`) anywhere outside `tokens.css`.
- Do not branch on theme in component code. If something needs a different value per theme, it is a token.
- Switching theme must not flash, must not animate every element (add a `data-theme-switching` attribute for one frame that sets `transition: none !important` on `*`), and must update `<meta name="theme-color">` to the current `--bg`. Update the manifest colours only if they differ from the dark `--bg`.
- `color-scheme` must follow the theme so native controls (scrollbars, date inputs, select popups) match.
- Images and icons that are not currentColor must work on both backgrounds. The logo tile is dark in both themes on purpose.
- Syntax of tokens: CSS custom properties on `:root[data-theme='dark']` and `:root[data-theme='light']` in `apps/web/src/lib/styles/tokens.css`. Add new tokens to both blocks in the same commit.
- Accent presets (optional, task `U10`) override only `--accent`, `--accent-hover`, `--accent-fg`, `--accent-soft`, `--focus-ring`. Nothing else may depend on the accent hue.

### 2.1 Colour tokens

Names that already exist keep their names so current classes keep working. New names are marked **new**. Contrast figures were computed against WCAG 2.x. The test in `apps/web/tests/tokens-contrast.test.ts` must be updated in `U01` to cover the pairs in §2.3.

| Token | Dark (default) | Light | Use |
|---|---|---|---|
| `--bg` | `#0d1015` | `#ffffff` | App canvas, message pane, editor page |
| `--surface` | `#13171d` | `#f5f6f8` | Sidebars, top bar, panels, bottom nav |
| `--surface-raised` | `#1a1f27` | `#ffffff` | Cards, popovers, dialogs, composer, inputs |
| `--surface-hover` **new** | `#20262f` | `#eceef2` | Hover for rows and ghost buttons |
| `--surface-active` **new** | `#272e39` | `#e2e5ea` | Selected row, pressed state |
| `--text` | `#e8ecf1` | `#14171c` | Primary text |
| `--text-muted` | `#9ba5b3` | `#505a69` | Secondary text, timestamps, icons |
| `--text-subtle` **new** | `#8791a0` | `#5f6978` | Placeholders, tertiary hints |
| `--text-inverse` | `#0d1015` | `#ffffff` | Text on filled danger or success |
| `--border` | `#64707f` | `#7d8796` | **Form control and outline-button boundaries only** (3:1 rule) |
| `--border-strong` | `#7a8696` | `#59636f` | Focused or hovered control boundary |
| `--line` **new** | `rgb(255 255 255 / 0.07)` | `rgb(0 0 0 / 0.08)` | Decorative dividers and panel edges |
| `--accent` | `#5b61f0` | `#4f46e5` | Solid fill (primary button, selected indicator) |
| `--accent-hover` | `#6a70f5` | `#4338ca` | Hover for solid accent |
| `--accent-text` | `#ffffff` | `#ffffff` | Text on solid accent |
| `--accent-fg` **new** | `#a3a9ff` | `#4338ca` | Accent-coloured text and icons (links, active nav icon) |
| `--accent-soft` **new** | `rgb(91 97 240 / 0.16)` | `rgb(79 70 229 / 0.10)` | Tinted background (selected channel, mention highlight) |
| `--danger` | `#ff7b7b` | `#c62828` | Destructive text and icons |
| `--danger-solid` **new** | `#d93f3f` | `#c62828` | Filled destructive button (`text-inverse`/white on it ≥ 4.5) |
| `--success` | `#4ade80` | `#1a7f37` | Online dot, success text |
| `--warning` | `#f0b429` | `#8a5a00` | Warning text and icons |
| `--info` | `#7aa7ff` | `#0b5cd5` | Informational text |
| `--focus-ring` | `#8f96ff` | `#4338ca` | Focus outline |
| `--overlay` | `rgb(0 0 0 / 0.6)` | `rgb(0 0 0 / 0.45)` | Dialog backdrop |
| `--mention-bg` **new** | `rgb(91 97 240 / 0.22)` | `rgb(79 70 229 / 0.12)` | Chip behind @mentions |
| `--priority-urgent` | `#ff7b7b` | `#c62828` | Priority icons (always with a text label) |
| `--priority-high` | `#f0b429` | `#8a5a00` | |
| `--priority-medium` | `#7aa7ff` | `#0b5cd5` | |
| `--priority-low` | `#9ba5b3` | `#505a69` | |
| `--progress-track` | `#262d38` | `#dde1e7` | |
| `--progress-fill` | `#7b82ff` | `#4f46e5` | |

Implementers: the semantic colours in the table (`danger-solid`, `info`, `warning`, `success`, `priority-*`) were chosen to match the old values where they already passed. Verify every row you touch with the updated contrast test. Where a value fails, darken or lighten it minimally and record the new value in the PR. Do not change the contrast rules to make a value pass.

### 2.2 Tailwind mapping

In `apps/web/src/app.css` extend `@theme inline` so each token has a utility: `bg-surface-hover`, `bg-surface-active`, `text-text-subtle`, `text-accent-fg`, `bg-accent-soft`, `border-line`, `bg-mention`, `bg-danger-solid`. Keep every existing mapping.

### 2.3 Contrast rules (updated)

These replace "UI boundaries 3:1" from `FRONTEND_DESIGN.md` §3.

| Pair | Minimum |
|---|---|
| `text` on `bg`, `surface`, `surface-raised`, `surface-hover`, `surface-active` | 4.5 |
| `text-muted` on `bg`, `surface`, `surface-raised`, `surface-hover` | 4.5 |
| `text-subtle` on `bg`, `surface`, `surface-raised` | 4.5 (it is used for placeholders) |
| `accent-text` on `accent` and `accent-hover` | 4.5 |
| `accent-fg` on `bg`, `surface`, `surface-raised` | 4.5 |
| `danger`, `success`, `warning`, `info` on `bg`, `surface`, `surface-raised` | 4.5 for text. 3 for icons that always have a text label |
| `text-inverse` on `danger-solid` | 4.5 |
| `border` on `bg`, `surface`, `surface-raised` | **3** |
| `focus-ring` on `bg`, `surface`, `surface-raised` | 3 |

`--line` is decorative and has **no** contrast requirement. A decorative divider must never be the only thing that identifies a control (WCAG 1.4.11). Anything the user clicks, types in or toggles has a visible `--border`, a filled background, an icon plus label, or all three.

Mapping of the rule to code:

- `border-border` is allowed on: text inputs, textareas, selects, checkboxes, radios, switches, the composer, outline buttons, search field.
- `border-line` is for: dividers between regions, the edge between sidebar and content, popover edges, message-day separators, table rows.
- Cards and panels get **no** border. They are a `surface` step against `bg`.

## 3. Typography

- Font: **Inter Variable**, self-hosted. Install `@fontsource-variable/inter`, import only the latin subset in `app.css`, `font-display: swap`. CSP already allows `font-src 'self'`. Fallback stack is the existing system stack. Set `font-feature-settings: 'cv11', 'ss01'` off by default. Enable `font-variant-numeric: tabular-nums` on timestamps, counters and tables.
- Monospace: existing system mono stack.
- Base size is **14px** for app chrome. Chat message text and note body text have their own sizes below.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `text-xs` | 12 / 16 | 400–500 | Timestamps, badges, helper text |
| `text-sm` | 14 / 20 | 400–500 | Default UI text, rows, buttons |
| `text-base` | 15 / 22 | 400 | **Chat messages** |
| `text-lg` | 18 / 26 | 600 | Section titles, dialog titles |
| `text-xl` | 20 / 28 | 600 | Page titles |
| `text-2xl` | 24 / 32 | 650 | Large page titles (projects, home greeting) |
| `note-title` | 32 / 40 (28 / 36 on mobile) | 700 | Note title only |
| `note-body` | 16 / 1.7 | 400 | Note editor and note reading view |

Rules: no more than three font sizes on one screen section. Titles use `font-semibold`, never `font-bold` except the note title. Letter-spacing stays default except section labels (`text-xs uppercase tracking-wide text-muted`).

## 4. Spacing, shape, elevation

- 4px grid. Prefer Tailwind steps `1 2 3 4 6 8`. Row padding `px-3 py-1.5` (compact) or `px-3 py-2` (comfortable). Panel padding `p-3`. Page padding `px-4 lg:px-8`.
- Radii: controls `rounded-md` (8px), cards and popovers `rounded-lg` (12px), dialogs and composer `rounded-xl` (16px), avatars `rounded-full`, mobile avatars in rows `rounded-full` too. Message rows `rounded-md`.
- Elevation: only popovers, menus, dialogs and toasts have a shadow. Use `shadow-md` token. Cards on the canvas have none.
- Content widths: reading and editing column `max-w-[46rem]` centred. Lists and boards use the full available width. Settings forms `max-w-2xl`.

### 4.1 Layout metrics

| Item | Value |
|---|---|
| Top bar height | 48px desktop, 52px mobile |
| Shell sidebar | 232px expanded, 56px collapsed (icons + tooltips) |
| Secondary sidebar (channel list, notes tree) | 260px, resizable 220–360px on desktop, persisted |
| Bottom nav (mobile) | 56px plus safe-area inset, 5 items |
| Composer min height | 44px, grows to 8 lines then scrolls |
| Message row avatar | 36px |

Breakpoints (Tailwind defaults): mobile `< 1024px` uses bottom nav and single-pane navigation. `lg` (≥1024) shows the shell sidebar, **collapsed by default between 1024 and 1279 and expanded from 1280 (`xl`)**. A toggle in the sidebar footer overrides this and the choice persists.

### 4.2 Touch and pointer targets

WCAG 2.2 AA requires 24×24 CSS px. The design target is:

- Icon-only buttons: 32px on desktop, **40px on coarse pointers**.
- Primary buttons and form fields: 36px desktop, **44px on coarse pointers**.
- Rows that are tappable: min height 44px on coarse pointers.
- Apply these with component size variants and a `coarse:` Tailwind variant (`@custom-variant coarse (@media (pointer: coarse))`). **Delete the global `button { min-height: 2.75rem !important }` rule** in `app.css`. Blanket `!important` sizing caused the oversized gaps in chat.

## 5. Iconography

Lucide (`lucide-svelte`), stroke 1.75. Sizes: 16px inline in text and rows, 18px in buttons, 20px in nav. Icon-only controls require `aria-label` and a tooltip. Icons inherit `currentColor`. Never use an emoji as a UI icon (emoji are content only: reactions, user messages).

## 6. Component recipes

These recipes are the visual contract. Implement them inside the existing components in `apps/web/src/lib/components/ui/` and **keep each component's props API** so the existing call sites and tests continue to work. Where a recipe needs a new prop, add it with a default that preserves current behaviour. Class lists below are the starting point. Tune only if a screenshot shows a problem.

### Button

| Variant | Classes (desktop size `md`) |
|---|---|
| `primary` | `bg-accent text-accent-text hover:bg-accent-hover rounded-md h-9 px-3.5 text-sm font-medium` |
| `secondary` | `border border-border text-text hover:bg-surface-hover rounded-md h-9 px-3.5 text-sm font-medium` |
| `ghost` | `text-text-muted hover:bg-surface-hover hover:text-text rounded-md h-9 px-3 text-sm` |
| `danger` | `bg-danger-solid text-text-inverse hover:opacity-90 rounded-md h-9 px-3.5 text-sm font-medium` |
| `icon` | `size-8 rounded-md text-text-muted hover:bg-surface-hover hover:text-text` (`coarse:size-10`) |

Sizes: `sm` h-8, `md` h-9, `lg` h-10. Coarse: md → `coarse:h-11`. Loading state shows a 16px spinner and keeps width. Disabled is `opacity-50` with `cursor-not-allowed`. One `primary` per view.

### Fields

`bg-surface-raised border border-border rounded-md h-9 px-3 text-sm placeholder:text-text-subtle` with `focus-visible:border-border-strong` plus the global focus ring. Textareas the same with `py-2`. Select uses the same field style with a chevron. Labels are `text-sm font-medium text-text` above the field, helper text `text-xs text-text-muted` below. Do not add helper text that restates the label.

### Panels and rows

- **Panel**: `bg-surface` with no border, or `border-r border-line` between sidebar and content.
- **Card** (use sparingly): `bg-surface-raised rounded-lg p-4`. No border. Never nest a card inside a card.
- **List row**: `flex items-center gap-3 px-3 py-2 rounded-md hover:bg-surface-hover aria-[current=true]:bg-surface-active`. Selected row also gets a 2px `bg-accent` indicator on the left edge (`before:` pseudo-element) so selection does not rely on background alone.
- **Section header**: `text-xs font-medium uppercase tracking-wide text-text-muted` with an optional trailing icon button ("+").

### Menus, popovers, dialogs, tooltips

`bg-surface-raised border border-line rounded-lg shadow-md p-1`. Menu items `rounded-md px-2.5 py-1.5 text-sm hover:bg-surface-hover` with a 16px leading icon and right-aligned shortcut in `text-xs text-text-muted`. Dialogs `rounded-xl max-w-md p-6`, title `text-lg`, actions right-aligned (`secondary` or `ghost` Cancel then `primary`). On mobile, dialogs that contain forms become bottom sheets (`Sheet`) with a drag handle and `rounded-t-2xl`. Tooltips `bg-surface-active text-text text-xs rounded-md px-2 py-1`, 400ms delay, hidden on coarse pointers.

### Badges and chips

`rounded-full px-2 py-0.5 text-xs`. Neutral: `bg-surface-active text-text-muted`. Visibility badge (private/public) uses an icon plus text. Count badges (unread) `bg-accent text-accent-text min-w-5 h-5 text-xs font-semibold`, mention counts `bg-danger-solid text-text-inverse`.

### Avatar

Sizes 20, 24, 28, 36, 40. Initials fallback uses `bg-surface-active text-text-muted` (not random colours). Presence dot: 10px circle at bottom-right with a 2px ring of the surrounding background colour. Online `bg-success`, away is a hollow ring with a clock-free shape (filled half-moon icon), offline hollow ring `border-text-subtle`. Always include a visually hidden text label.

### Tabs

Underline tabs: `h-10 px-3 text-sm text-text-muted aria-selected:text-text` with a 2px `bg-accent` underline on the selected tab, `border-b border-line` on the list. Horizontally scrollable on mobile with the selected tab scrolled into view and no visible scrollbar.

### Toasts, skeletons, empty states

Toasts bottom-centre on mobile (above the bottom nav) and bottom-right on desktop, `bg-surface-raised border border-line rounded-lg shadow-md`. Skeletons are `bg-surface-active rounded-md animate-pulse` (disabled under reduced motion). Empty states: 40px muted icon, one sentence title, one sentence helper (optional), one primary action. No empty state may contain a bordered dashed box.

### Keyboard hints

`<kbd>`: `rounded border border-line bg-surface px-1.5 text-xs font-mono text-text-muted`. Show shortcuts only in tooltips, menus and the first empty state. Never in permanent helper paragraphs.

## 7. Motion

- Hover and focus colour changes: 100–150ms ease-out.
- Menus and popovers: 120ms fade plus 4px translate. Sheets and drawers: 200ms ease-out slide.
- New message: no animation except scroll-to-bottom when the user is already at the bottom.
- `prefers-reduced-motion: reduce` removes all transforms and sets durations to 0.01ms. Skeleton pulse is also disabled.

## 8. Interaction patterns

| Situation | Pattern |
|---|---|
| Create anything in a list or section | "+" icon button in the section header, with tooltip "New …". A `…`/"+" menu when there are several kinds |
| Row actions | Hover toolbar of icons on desktop (floats, takes no layout space), long-press or "…" button on mobile |
| Destructive actions | Menu item in `text-danger` plus a confirm dialog that names the thing being deleted. No inline "Delete" text buttons next to normal actions |
| Navigation on mobile | List screen → detail screen as separate routes with a back arrow in the top bar. Never stack a list above a detail |
| Empty selection on desktop | Auto-open the last viewed item, else the first. Show an empty state only if nothing exists |
| Filters | Collapsed behind a "Filter" button with an active-count badge. Active filters show as removable chips |
| Saving | Autosave with a quiet status text in the header (`Saving…`, `Saved`) in `text-xs text-text-subtle`. Errors raise a toast and a persistent inline message |
| Help text | Prefer placeholders, tooltips and empty states over paragraphs. Shortcuts hints live in tooltips |
| Settings-like toggles | In Settings, not next to the content they affect (for example "Announce new messages" belongs in Settings → Chat) |

### Global shortcuts

| Keys | Action |
|---|---|
| `/` | Focus global search |
| `Ctrl/Cmd+O` (notes) | Quick switcher for notes in the current scope |
| `Ctrl/Cmd+K` in the editor | Insert link (kept as is, Tiptap convention) |
| `[` / `]` on desktop | Collapse / expand the secondary sidebar when focus is not in an input |
| `Esc` | Close the topmost popover, menu, dialog or drawer |

Do not add a global `Ctrl+K` palette: it conflicts with the editor's link shortcut.

## 9. Banned patterns

Reviewers reject changes containing any of these.

| Banned | Do this instead |
|---|---|
| A card or bordered box inside another card or panel | One surface step. Use spacing or a `line` divider to group |
| `border border-border` on a container, card, sidebar or list | `bg-surface` or `border-line` |
| Always-visible helper paragraphs under inputs, composers or lists | Placeholder, tooltip, or move to Settings |
| Three or more equal-weight buttons in a row | One primary, the rest as a "+" or "…" menu |
| Row action buttons with text ("Edit", "Delete", "Reply") visible on every row | Hover toolbar or "…" menu with icons |
| Layout space reserved for hidden controls (`opacity-0` toolbars) | Absolutely positioned or `hidden` until shown |
| Raw `<button class="inline-flex min-h-…">` | The `Button` component |
| A list stacked on top of its detail on mobile | Separate routes with a back arrow |
| `!important` for sizing | Component size variants and the `coarse:` variant |
| Hard-coded colours, Tailwind palette colours, or theme-specific branches in components | Tokens |
| Dashed empty-state boxes | Centred empty state per §6 |
| A visible form-style label that repeats the placeholder | One or the other |
| Giant touch targets on desktop | Size variants per §4.2 |
| More than one filled primary button on a screen | Make the others secondary or ghost |
| Emoji as icons | Lucide icons |

## 10. Accessibility floor (unchanged by redesign)

- WCAG 2.2 AA. All existing axe tests (`e2e/a11y/routes.spec.ts`) must keep passing in **both themes**.
- Visible focus ring on every interactive element. Never `outline: none` without a replacement.
- Full keyboard operation. Hover-only controls must also appear on `:focus-within`.
- Drag and drop keeps its non-drag alternative.
- Status is never colour-only. Priority, presence, unread, selection all have a text, icon or shape cue.
- Respect `prefers-reduced-motion` and `forced-colors`.
- Target sizes per §4.2.

## 11. UI task checklist

Every `U##` task PR must include, in the description:

- [ ] Screenshots from `pnpm ui:shots` for every screen touched: mobile (390×844) and desktop (1440×900), dark and light. The agent **looked at them** and states what it fixed after the first pass.
- [ ] No banned pattern from §9 remains in the touched files (`grep` results for `border-border` on containers, `opacity-0` toolbars and raw `inline-flex min-h-`)
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and the axe suite pass
- [ ] Both themes reviewed
- [ ] Keyboard path described for any new interaction
