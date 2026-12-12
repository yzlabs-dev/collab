# Accessibility audit (T071)

Date: 2026-12-13. Target: WCAG 2.2 AA (`docs/FRONTEND_DESIGN.md` §3, §10; `PWA-03`,
`PWA-04`).

## Automated coverage

`e2e/a11y/routes.spec.ts` (registered in Playwright through `testMatch`):

- axe (`@axe-core/playwright`) on every top-level route, dark and light themes:
  `/`, `/me`, `/me/tasks`, `/me/todos`, `/me/notes`, `/me/documents`,
  `/me/reminders`, `/projects`, `/chat`, `/calendar`, `/search`, `/notifications`,
  `/settings`, `/settings/profile`, `/settings/devices`,
  `/settings/notifications`, `/admin/members`, `/admin/invites`.
- Seeded deep routes: project overview, board, milestones, notes, documents,
  chat, calendar, activity, project note, project task, channel, personal note,
  personal task.
- Public routes: `/login`, `/invite/<invalid>`.
- Key overlays in both themes: New project dialog, task detail sheet; `Esc`
  closes each and restores focus to the trigger.
- Keyboard: skip link is the first Tab stop and moves focus to `main`; the board
  Move menu opens and closes with the keyboard.
- Reflow at 320 px (400% zoom equivalent): `/`, `/me`, `/settings`, `/projects`,
  project overview, `/me/reminders` have no horizontal overflow.
- Touch targets: buttons and `[role=button]` inside `main` are at least 44 px on
  a 390 px coarse-pointer viewport (`/me/reminders`, `/settings`, `/projects`,
  `/notifications`).
- Reduced motion: transitions collapse below 0.05 s with
  `prefers-reduced-motion: reduce`.
- Forced colors: `forced-colors: active` is honored and the focus indicator keeps
  a ≥2 px outline.
- Token contrast regression test: `apps/web/tests/tokens-contrast.test.ts`
  asserts text 4.5:1 and UI boundaries 3:1 for both themes.

CI fails on any serious or critical axe violation because the suite runs in the
`e2e` job.

## Fixes made

| Defect | Fix |
|---|---|
| `aria-prohibited-attr` (serious) on 27 loading containers: `aria-label` on a plain `<div>` | Added `role="status"` so the label is permitted and loading is announced |
| Border contrast: `--border` 1.44:1 dark / 1.36:1 light against surfaces; `--border-strong` 2.39:1 dark | Dark `--border #5a6b80`, `--border-strong #78899e`; light `--border #7d8792`, `--border-strong #59636e` — all ≥3:1 |
| Touch targets below 44 px on coarse pointers | `@media (pointer: coarse)` floor of 44×44 px for `button`/`[role=button]` |
| No explicit forced-colors focus treatment | `forced-colors: active` keeps a 2 px `Highlight` focus outline |
| Dialog audit only ran in one theme | Dialog/sheet axe and `Esc` checks now run in dark and light |

## Contrast results (final tokens)

| Pair | Dark | Light | Required |
|---|---:|---:|---:|
| text / surface | 15.37 | 14.84 | 4.5 |
| muted / surface | 7.40 | 5.74 | 4.5 |
| accent-text / accent | 6.69 | 5.19 | 4.5 |
| border / surface | 3.33 | 3.43 | 3 |
| border / raised surface | 3.01 | 3.65 | 3 |
| border-strong / surface | 5.08 | 5.74 | 3 |
| focus-ring / bg | 9.12 | 5.19 | 3 |

## Manual keyboard checklist

| Surface | Check | Result |
|---|---|---|
| App shell | Skip link first in tab order, Enter focuses `main` | Pass |
| Dialogs/sheets | Focus moves inside, `Esc` closes, focus returns to trigger | Pass (project dialog, task sheet) |
| Projects | Create/archive dialogs reachable; destructive confirmation buttons labelled | Pass |
| Board | Every card has a keyboard “Move to…” menu with all statuses/top/bottom | Pass |
| Task detail | Tabs, inputs, publish/delete controls focusable; `Esc` closes sheet | Pass |
| Chat | Command palette opens with `/`, Arrow keys move, Enter selects, `Esc` dismisses; composer popovers are buttons/menus | Pass (journey + component tests) |
| Polls | Native radio/checkbox groups; counts and voters reachable | Pass (component tests) |
| Calendar | Views, event chips and dialogs are native buttons/dialogs; `Esc` closes | Pass (journey tests) |
| Notes | Toolbar buttons are native buttons with labels; folder tree supports arrow keys | Pass |
| Notifications | Bell, list actions and settings controls are native buttons/links | Pass |
| Admin | Members/invites tables and dialogs use labelled controls | Pass |
| Search | Results links are focusable; group headings are semantic | Pass |

## Screen reader spot checks

**Status: not performed in this environment.** The CI/agent environment is Linux
without NVDA, JAWS was never available, and VoiceOver requires macOS/iOS. No
screen reader output was observed, so no claim is made.

Tracked exception — owner: release QA / product owner; severity: medium.
Required before launch: the six spots listed in T071 (kanban moves, chat
list/composer popovers, calendar views, notes toolbar, poll voting,
notifications). Automated equivalents are in place: axe semantics, `role="log"`
message list, labelled poll controls with `aria-live` totals, tab/roving-focus
component tests, and dialog focus restoration.

## Reduced motion, forced colors, zoom, touch

- Reduced motion: global rule disables animation/transition duration except
  position changes; verified by test.
- Forced colors: OS palette is respected; focus outline remains visible.
- 400% reflow: tested at 320 px on shell and dense pages; no overflow. The board
  is a two-dimensional collection and remains horizontally scrollable by design
  (WCAG 1.4.10 exception).
- Touch: 44 px floor applies only to coarse pointers so desktop toolbars stay
  compact; verified on a touch-enabled viewport.

## Drag alternatives

| Drag interaction | Non-pointer alternative | Result |
|---|---|---|
| Kanban card between columns | “Move to…” menu on every card | Pass |
| Document/folder move | Move menu in the documents workspace | Present |
| Notes/folders | No drag interaction; menus only | N/A |

## Bundle and performance sanity

- Web build (gzip): **538.5 KB JavaScript across all lazy chunks**, 9.2 KB CSS,
  1.2 KB HTML. Largest chunk is 193.3 KB and is the lazily loaded Tiptap editor;
  it is absent from non-note routes.
- Worker bundle (gzip): **309.4 KB** including assets and all bindings.
- Lighthouse was **not run**: the CLI is not installed in this environment and
  the task defines performance as a goal, not a gate. Follow-up: run Lighthouse
  against the deployed origin before launch (severity: low; owner: release QA).

## Follow-ups

| Item | Severity | Owner | Notes |
|---|---|---|---|
| Manual NVDA/VoiceOver spot checks | Medium | Release QA / product owner | Blocked by environment; required before launch |
| Lighthouse run on production origin | Low | Release QA | Goal, not gate |
| Screen reader check for forced-colors mode | Low | Release QA | Automated focus check passes |
