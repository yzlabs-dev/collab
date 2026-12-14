# U00 — Visual capture harness

**Depends on:** none · **Docs:** `docs/UI_DESIGN_SYSTEM.md` §11, `docs/UI_SCREENS.md` (screen IDs), `docs/TESTING_AND_CI.md` §7

## Goal
Give every agent eyes. One command seeds realistic data, signs in, and writes screenshots of every key screen at mobile and desktop sizes in both themes. All later `U##` tasks depend on it.

## Scope
- Add `e2e/ui/screenshots.spec.ts` plus helpers in `e2e/ui/seed.ts`. Add root script `pnpm ui:shots` (runs the file with its own Playwright project; it must **not** run as part of `pnpm e2e` or CI). Add `.ui-shots/` to `.gitignore`.
- Reuse existing helpers: `e2e/utils/admin-session.ts` (`signInAsBootstrapAdmin`), `e2e/utils/user-session.ts`, `e2e/support/api.ts` (CSRF headers use `x-requested-with: collab`). Seed through the REST API so the data matches production shapes.
- Seed (idempotent per run, fresh DB expected): two users (admin + a second member with a name and avatar initials), one project "Collab" with both members, 2 milestones, ~14 tasks across all four statuses and all priorities (some overdue, some private, some assigned, one with a long title), notes in nested folders (at least 3 folders, 2 levels, 8 notes, one with headings/lists/checklist/table/code), documents in a folder, a DM and `#general` with ~40 messages including: a very short message, a long multi-paragraph message, consecutive messages from one author, messages separated by a day, a message with an `@mention`, reactions, an edited and a deleted message, an image attachment, a poll, a `/task` system message; a calendar event tomorrow and one today.
- Screens to capture (IDs match `UI_SCREENS.md`): `shell-home`, `chat-list` (mobile) / `chat-conversation`, `chat-composer-mention` (popover open), `notes-tree`, `notes-editor`, `notes-editor-slash` (slash menu open), `notes-editor-bubble` (text selected), `board`, `board-filter-open`, `project-overview`, `milestones`, `task-detail`, `documents`, `calendar-month`, `me-hub`, `settings-profile`, `notifications`, `login`.
- Viewports: mobile 390×844 (touch, `isMobile`, `hasTouch`) and desktop 1440×900. Themes: dark and light (set `localStorage.theme` before navigation). Use `reducedMotion: 'reduce'` and wait for fonts and network idle so images are stable.
- Output `.ui-shots/<screen>-<viewport>-<theme>.png`. Print the list of written files at the end.
- Filtering: `UI_SCREENS=chat-conversation,notes-editor pnpm ui:shots` captures only those screens; `UI_THEMES=dark`, `UI_VIEWPORTS=mobile` also work.
- Screens that do not exist yet in the redesigned form are still captured as they are today (this gives the "before" set). Commit nothing from `.ui-shots/`.
- Document usage in `tasks/UI_README.md` (already written) if any flag differs from what is described there.

## Out of scope
Visual diffing, CI integration, any app changes.

## Acceptance criteria
- `pnpm ui:shots` on a clean local setup (see README "Development") produces at least 18 screens × 2 viewports × 2 themes without manual steps.
- Every image shows realistic, populated content (no empty chat, no empty board).
- Re-running produces the same layout (no timestamps that change layout; format relative times consistently or freeze them by seeding with fixed dates where the API allows).
- The run takes under 5 minutes.

## Before screenshots
Run once before any other U task and keep the output folder as `.ui-shots-before/` locally (not committed) so agents can compare.
