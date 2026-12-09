# T025 — Projects UI

**Phase:** 2 · **Depends on:** T015, T020 · **Requirements:** PRJ-02, PRJ-03

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §2, §4–6.2, `docs/API_SPEC.md` §5.

## Goal
Project list, creation, overview and member management, plus the project sub-navigation that later tasks plug into.

## Scope
- `/projects`: cards (name, progress bar with text percent, member avatars, archived chip). Admin: "New project" dialog (name, description, members), archive/unarchive.
- Project layout `/projects/[id]/+layout` with the tab nav (Overview, Board, Milestones, Notes, Documents, Chat, Calendar, Activity). Tabs for features not built yet render a "coming soon" placeholder route so later tasks only fill them in. Nav items are links with `aria-current`.
- Overview: progress, milestone preview, member progress bars (done/assigned with text), upcoming events placeholder, recent activity placeholder (filled by T065 and T067).
- Admin "Manage members" dialog: searchable member picker, add/remove with confirmation. Members see a read-only list.
- Left rail Projects section lists the user's projects (collapsible).
- Archived projects show a banner and disable write actions in the UI.

## Out of scope
Milestones, board, notes etc. tab content.

## Files you own
`apps/web/src/routes/(app)/projects/**` (layout, list, overview), `lib/features/projects/*`.

## Acceptance criteria
- Non-members navigating to a project URL see the generic "not found or no access" page.
- Admin-only controls are absent for members and API-enforced.
- Progress bars expose `role="progressbar"` with values and text.
- Fully keyboard operable, axe clean.

## Tests
Component tests for the list and dialogs. Playwright: E2E-02 partial (admin creates project, adds member, member sees it, non-member doesn't).
